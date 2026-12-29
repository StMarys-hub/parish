// Supabase Edge Function: publish-and-notify
// Runtime: Deno (Supabase Edge Functions Free Tier)
// Uses pure Web Crypto W3C Web Push (VAPID) via jsr:@negrel/webpush — $0/month, no credit card.

import { createClient } from "jsr:@supabase/supabase-js@2";
import * as webpush from "jsr:@negrel/webpush";
import { buildCorsHeaders } from "../_shared/cors.ts";

const ALLOWED_PUSH_HOST_RE =
  /^https:\/\/(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)(:[0-9]+)?\//i;
const MAX_PUSH_SUBSCRIBERS = 1500;

interface NotifyRequest {
  bulletinId?: string;
  specialNoticeId?: string;
  sendPush: boolean;
  pushTitle?: string;
  pushBody?: string;
  pushUrl?: string;
}

function normalizeVapidSubject(rawInput?: string): string {
  const fallback = "mailto:vicar@stmarysyroclt.org";
  if (!rawInput) return fallback;

  let cleaned = rawInput.trim().replace(/^['"]+|['"]+$/g, "").trim();
  if (!cleaned) return fallback;

  // Recover accidental double prefix such as mailto:"mailto:..."
  if (/^mailto:['"]?mailto:/i.test(cleaned)) {
    cleaned = cleaned.replace(/^mailto:['"]?/i, "").replace(/['"]+$/g, "").trim();
  }

  if (cleaned.startsWith("mailto:") && cleaned.includes("@")) {
    return cleaned;
  }
  if (cleaned.startsWith("https://") && cleaned.includes(".")) {
    return cleaned;
  }
  if (cleaned.includes("@") && !cleaned.includes(":")) {
    return `mailto:${cleaned}`;
  }
  return fallback;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);
  const jsonOk = (data: unknown) =>
    new Response(JSON.stringify(data), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  const jsonError = (error: string, status: number) =>
    new Response(JSON.stringify({ error }), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonError("Missing Authorization header", 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // 1. Verify caller identity via user-scoped JWT
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return jsonError("Invalid or expired session", 401);
    }

    // 2. Verify active admin membership using service role
    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: adminRecord, error: adminErr } = await adminClient
      .from("admin_users")
      .select("user_id, email, role, is_active")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .maybeSingle();

    if (adminErr || !adminRecord) {
      return jsonError("Forbidden: not an active parish admin", 403);
    }

    const body = (await req.json()) as NotifyRequest;

    // Special Notices & standalone push notifications require super_admin (Vicar) or trustee role
    if (
      body.sendPush &&
      !["super_admin", "vicar", "trustee"].includes(String(adminRecord.role))
    ) {
      return jsonError(
        "Forbidden: Only Vicar (super_admin) or Trustee roles may dispatch push notifications.",
        403
      );
    }

    // 3. Publish bulletin if bulletinId is supplied
    let targetWeekStart: string | null = null;
    if (body.bulletinId) {
      const { data: updated, error: pubErr } = await userClient
        .from("weekly_bulletins")
        .update({
          status: "published",
          published_at: new Date().toISOString(),
          updated_by: user.id,
          updated_at: new Date().toISOString(),
        })
        .eq("id", body.bulletinId)
        .select("id, title, week_start")
        .single();

      if (pubErr || !updated) {
        return jsonError(pubErr?.message ?? "Failed to publish bulletin", 400);
      }
      targetWeekStart = updated.week_start;
    }

    if (!body.sendPush) {
      return jsonOk({ published: true, sent: 0, deactivated: 0 });
    }

    // 4. Configure VAPID Application Server Keys from Supabase Secrets
    const rawVapidKeysJson = Deno.env.get("VAPID_KEYS_JSON")?.trim();
    const vapidSubject = normalizeVapidSubject(Deno.env.get("VAPID_SUBJECT"));

    if (!rawVapidKeysJson) {
      return jsonError("VAPID_KEYS_JSON secret is not configured on Supabase", 500);
    }

    let exportedKeys: webpush.ExportedVapidKeys;
    try {
      exportedKeys = parseVapidKeysJson(rawVapidKeysJson);
    } catch (parseErr) {
      const detail = parseErr instanceof Error ? parseErr.message : String(parseErr);
      console.error("Invalid VAPID_KEYS_JSON format:", detail);
      return jsonError(`VAPID_KEYS_JSON is not valid JSON: ${detail}`, 500);
    }

    if (!exportedKeys || typeof exportedKeys !== "object" || !exportedKeys.publicKey || !exportedKeys.privateKey) {
      console.error("VAPID_KEYS_JSON missing publicKey or privateKey fields");
      return jsonError("VAPID_KEYS_JSON must contain publicKey and privateKey JWK objects", 500);
    }

    const vapidKeys = await webpush.importVapidKeys(exportedKeys);
    const appServer = await webpush.ApplicationServer.new({
      contactInformation: vapidSubject,
      vapidKeys,
    });

    // 5. Fetch active push subscriptions (bounded + allowlisted Web Push hosts only)
    const { data: rawSubs, error: subsErr } = await adminClient
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth, platform")
      .eq("is_active", true)
      .limit(MAX_PUSH_SUBSCRIBERS);

    if (subsErr) {
      return jsonError("Failed to query subscriptions", 500);
    }

    const subs = (rawSubs ?? []).filter(
      (s) => typeof s.endpoint === "string" && ALLOWED_PUSH_HOST_RE.test(s.endpoint)
    );

    const payload = JSON.stringify({
      title: (body.pushTitle ?? "St. Mary's Parish Update").slice(0, 100),
      body: (body.pushBody ?? "A new weekly schedule and parish bulletin is available.").slice(0, 220),
      url: body.pushUrl ?? (targetWeekStart ? `/?week=${targetWeekStart}` : "/"),
      tag: body.specialNoticeId
        ? `special-${body.specialNoticeId}`
        : targetWeekStart
          ? `bulletin-${targetWeekStart}`
          : "parish-alert",
    });

    let sentCount = 0;
    const sentIds: string[] = [];
    const expiredIds: string[] = [];
    const sentByPlatform: Record<string, number> = {};
    const deliveryErrors: Array<{ platform: string; status: number | null; detail: string }> = [];
    const batchSize = 25;

    for (let i = 0; i < (subs?.length ?? 0); i += batchSize) {
      const batch = subs!.slice(i, i + batchSize);
      const results = await Promise.allSettled(
        batch.map(async (sub) => {
          const subscriber = appServer.subscribe({
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          });
          // Urgency "high" ensures sleeping iOS / iPadOS devices receive APNs Web Push promptly
          await subscriber.pushTextMessage(payload, {
            urgency: webpush.Urgency.High,
            ttl: 86400,
          });
          return sub;
        })
      );

      for (let j = 0; j < results.length; j++) {
        const res = results[j];
        const sub = batch[j];
        const platform = sub.platform ?? "other";

        if (res.status === "fulfilled") {
          sentCount++;
          sentIds.push(sub.id);
          sentByPlatform[platform] = (sentByPlatform[platform] ?? 0) + 1;
        } else {
          const reason = res.reason as { response?: Response; message?: string } | undefined;
          const status = reason?.response?.status ?? null;
          let detail = reason?.message ?? String(res.reason ?? "Push failed");
          if (reason?.response) {
            try {
              const errBody = (await reason.response.text()).trim();
              if (errBody) detail = errBody.slice(0, 200);
            } catch {
              // Keep status-based message
            }
          }

          console.error(`Push failed [${platform}] status=${status}: ${detail}`);
          if (status === 404 || status === 410) {
            expiredIds.push(sub.id);
          } else if (deliveryErrors.length < 10) {
            deliveryErrors.push({ platform, status, detail });
          }
        }
      }
    }

    if (sentIds.length > 0) {
      await adminClient
        .from("push_subscriptions")
        .update({ last_notified_at: new Date().toISOString() })
        .in("id", sentIds);
    }

    if (expiredIds.length > 0) {
      await adminClient
        .from("push_subscriptions")
        .update({ is_active: false })
        .in("id", expiredIds);
    }

    if (body.bulletinId) {
      await adminClient
        .from("weekly_bulletins")
        .update({ push_sent_at: new Date().toISOString() })
        .eq("id", body.bulletinId);
    }

    // 6. Record immutable PUSH_DISPATCH audit entry with platform breakdown & any errors
    await adminClient.from("audit_logs").insert({
      actor_user_id: user.id,
      actor_email: adminRecord.email,
      actor_role: adminRecord.role,
      action: "PUSH_DISPATCH",
      table_name: "push_subscriptions",
      record_id: body.bulletinId ?? body.specialNoticeId ?? "urgent-alert",
      change_summary: `Sent push notification to ${sentCount} active devices (${expiredIds.length} expired deactivated${
        deliveryErrors.length > 0 ? `, ${deliveryErrors.length} failed` : ""
      })`,
      new_data: {
        title: body.pushTitle,
        sentCount,
        deactivatedCount: expiredIds.length,
        sentByPlatform,
        failedCount: deliveryErrors.length,
        deliveryErrors,
      },
    });

    return jsonOk({
      published: true,
      sent: sentCount,
      deactivated: expiredIds.length,
      sentByPlatform,
      failedCount: deliveryErrors.length,
      deliveryErrors,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected server error";
    console.error("publish-and-notify error:", err);
    return jsonError(message, 500);
  }
});

function parseVapidKeysJson(rawInput: string): webpush.ExportedVapidKeys {
  let raw = rawInput.trim();
  if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
    raw = raw.slice(1, -1).trim();
  }

  try {
    let parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "string") {
      parsed = JSON.parse(parsed);
    }
    if (parsed && typeof parsed === "object") {
      return parsed as webpush.ExportedVapidKeys;
    }
  } catch {
    // Recover JWK JSON whose inner double quotes were stripped by Windows PowerShell/CMD
  }

  const normalized = raw
    .replace(/([{\[,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":')
    .replace(/(:\s*|,\s*|\[\s*)([A-Za-z0-9_-]+)(?=\s*[,\]}])/g, (match, prefix, token) => {
      if (token === "true" || token === "false" || token === "null") {
        return match;
      }
      return `${prefix}"${token}"`;
    });

  return JSON.parse(normalized) as webpush.ExportedVapidKeys;
}
