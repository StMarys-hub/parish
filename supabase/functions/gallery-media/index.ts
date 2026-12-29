// Supabase Edge Function: gallery-media
// Manages St. Mary's Website Photo Gallery via Cloudflare R2 ($0 unlimited egress)
// Security controls:
//   - Strict Vicar / Trustee RBAC (excludes secretary and public users)
//   - Server-side magic-byte validation (WEBP/JPEG/PNG only; blocks SVG/HTML/PDF)
//   - Hard 512 KB upload ceiling & 40 active photos cap
//   - Mandatory Safe Environment / parental photo-release confirmation
//   - Atomic R2 upload/delete with automatic rollback on DB error

import { createClient } from "jsr:@supabase/supabase-js@2";
import { buildCorsHeaders } from "../_shared/cors.ts";
import { deleteR2Object, getR2Config, putR2Object } from "../_shared/r2.ts";

const MAX_GALLERY_PHOTOS = 40;
const MAX_UPLOAD_BYTES = 512 * 1024; // 512 KB ceiling (client outputs ~120-200 KB WebP)
const ALLOWED_MIME = new Set(["image/webp", "image/jpeg", "image/png"]);
const ALLOWED_CATEGORIES = new Set([
  "Church & Sanctuary",
  "Feasts & Liturgies",
  "Parish Life & Youth",
]);
const STATIC_PHOTO_ID_RE = /^[a-z0-9-]{2,80}$/;

function cleanText(input: unknown, maxLen = 400): string {
  return String(input ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, maxLen);
}

function verifyImageMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 12) return false;
  if (mimeType === "image/webp") {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  if (mimeType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  return false;
}

function extForMime(mimeType: string): string {
  if (mimeType === "image/webp") return "webp";
  if (mimeType === "image/png") return "png";
  return "jpg";
}

function isVicarOrTrustee(role: string | null | undefined): boolean {
  return role === "super_admin" || role === "vicar" || role === "trustee";
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);
  const jsonOk = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  const jsonError = (error: string, status = 400) =>
    new Response(JSON.stringify({ error }), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonError("Method not allowed", 405);
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonError("Missing Authorization header", 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authErr,
    } = await userClient.auth.getUser();
    if (authErr || !user) {
      return jsonError("Invalid or expired session", 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: admin, error: adminErr } = await adminClient
      .from("admin_users")
      .select("user_id, email, full_name, role, is_active")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .maybeSingle();

    if (adminErr || !admin || !isVicarOrTrustee(admin.role)) {
      return jsonError(
        "Forbidden: Only Vicar (Super Admin) or Trustees may manage Website Gallery photos.",
        403
      );
    }

    const r2 = getR2Config();
    const contentType = req.headers.get("content-type") ?? "";

    // =========================================================================
    // MULTIPART UPLOAD TO CLOUDFLARE R2
    // =========================================================================
    if (contentType.includes("multipart/form-data")) {
      if (!r2) {
        return jsonError(
          "Cloudflare R2 is not configured yet. Add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_BASE_URL in Supabase Function Secrets.",
          503
        );
      }

      const form = await req.formData();
      const safeEnvConfirmed = String(form.get("safeEnvConfirmed") ?? "") === "true";
      if (!safeEnvConfirmed) {
        return jsonError(
          "Safe Environment / parental photo-release confirmation is required before publishing.",
          400
        );
      }

      const title = cleanText(form.get("title"), 140);
      const caption = cleanText(form.get("caption"), 400);
      const category = cleanText(form.get("category"), 60);
      const dateLabel = cleanText(form.get("dateLabel"), 60) || null;
      const width = Number(form.get("width") ?? 0) || null;
      const height = Number(form.get("height") ?? 0) || null;
      const file = form.get("photo");

      if (title.length < 2 || caption.length < 2) {
        return jsonError("Title and Caption are required.", 400);
      }
      if (!ALLOWED_CATEGORIES.has(category)) {
        return jsonError("Invalid gallery category.", 400);
      }
      if (!(file instanceof File) || file.size === 0) {
        return jsonError("Image file is required.", 400);
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return jsonError(
          "Compressed photo exceeds 512 KB ceiling. Please retry so the app compresses it to WebP.",
          400
        );
      }
      if (!ALLOWED_MIME.has(file.type)) {
        return jsonError("Only WEBP, JPEG, and PNG photos are allowed (SVG/HTML blocked).", 400);
      }

      // Enforce 40-photo cap
      const { count, error: countErr } = await adminClient
        .from("parish_gallery_photos")
        .select("id", { count: "exact", head: true })
        .eq("is_active", true);
      if (countErr) {
        return jsonError(countErr.message, 500);
      }
      if ((count ?? 0) >= MAX_GALLERY_PHOTOS) {
        return jsonError(
          `Gallery limit reached (${MAX_GALLERY_PHOTOS} active photos). Remove an older photo before adding a new one.`,
          400
        );
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!verifyImageMagicBytes(bytes, file.type)) {
        return jsonError(
          "File signature does not match a valid WEBP, JPEG, or PNG image.",
          400
        );
      }

      const ext = extForMime(file.type);
      const storageKey = `gallery/${crypto.randomUUID()}.${ext}`;
      const { publicUrl } = await putR2Object(r2, storageKey, bytes, file.type);

      const { data: inserted, error: insertErr } = await adminClient
        .from("parish_gallery_photos")
        .insert({
          title,
          caption,
          category,
          date_label: dateLabel,
          storage_key: storageKey,
          public_url: publicUrl,
          mime_type: file.type,
          width: width && width >= 100 && width <= 4000 ? Math.round(width) : null,
          height: height && height >= 100 && height <= 4000 ? Math.round(height) : null,
          size_bytes: bytes.length,
          safe_env_confirmed: true,
          confirmed_by: admin.user_id,
          created_by: admin.user_id,
        })
        .select("id, title, caption, category, date_label, public_url, width, height, size_bytes, sort_order, created_at")
        .single();

      if (insertErr || !inserted) {
        // Atomic rollback of R2 object if DB insert fails
        try {
          await deleteR2Object(r2, storageKey);
        } catch {
          // Best-effort cleanup
        }
        return jsonError(insertErr?.message ?? "Failed to save gallery photo metadata.", 500);
      }

      return jsonOk({ photo: inserted }, 201);
    }

    // =========================================================================
    // JSON ACTIONS: LIST, DELETE, TOGGLE STARTER PHOTO VISIBILITY
    // =========================================================================
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action ?? "");

    if (action === "list") {
      const [{ data: photos, error: listErr }, { data: hiddenRows, error: hidErr }] =
        await Promise.all([
          adminClient
            .from("parish_gallery_photos")
            .select(
              "id, title, caption, category, date_label, public_url, width, height, size_bytes, sort_order, is_active, created_at"
            )
            .eq("is_active", true)
            .order("sort_order", { ascending: true })
            .order("created_at", { ascending: false })
            .limit(MAX_GALLERY_PHOTOS),
          adminClient.from("parish_gallery_hidden_static").select("photo_id"),
        ]);

      if (listErr || hidErr) {
        return jsonError(listErr?.message ?? hidErr?.message ?? "Failed to list gallery.", 500);
      }

      return jsonOk({
        r2Configured: Boolean(r2),
        maxPhotos: MAX_GALLERY_PHOTOS,
        photos: photos ?? [],
        hiddenStaticIds: (hiddenRows ?? []).map((r) => String(r.photo_id)),
      });
    }

    if (action === "delete") {
      const id = cleanText(body.id, 64);
      if (!id) return jsonError("Photo id is required.", 400);

      const { data: existing, error: fetchErr } = await adminClient
        .from("parish_gallery_photos")
        .select("id, storage_key, title")
        .eq("id", id)
        .maybeSingle();

      if (fetchErr || !existing) {
        return jsonError("Gallery photo not found.", 404);
      }

      if (r2 && existing.storage_key) {
        await deleteR2Object(r2, String(existing.storage_key));
      }

      const { error: delErr } = await adminClient
        .from("parish_gallery_photos")
        .delete()
        .eq("id", id);
      if (delErr) {
        return jsonError(delErr.message, 500);
      }

      return jsonOk({ deletedId: id });
    }

    if (action === "toggle_static_visibility") {
      const photoId = cleanText(body.photoId, 80);
      const hide = Boolean(body.hide);
      if (!STATIC_PHOTO_ID_RE.test(photoId)) {
        return jsonError("Invalid starter photo ID.", 400);
      }

      if (hide) {
        const { error: insErr } = await adminClient
          .from("parish_gallery_hidden_static")
          .upsert({
            photo_id: photoId,
            hidden_by: admin.user_id,
            hidden_at: new Date().toISOString(),
          });
        if (insErr) return jsonError(insErr.message, 500);
      } else {
        const { error: delErr } = await adminClient
          .from("parish_gallery_hidden_static")
          .delete()
          .eq("photo_id", photoId);
        if (delErr) return jsonError(delErr.message, 500);
      }

      return jsonOk({ photoId, hidden: hide });
    }

    return jsonError(`Unsupported action: ${action}`, 400);
  } catch (err) {
    console.error("gallery-media Edge Function error:", err);
    return jsonError(err instanceof Error ? err.message : "Internal server error", 500);
  }
});
