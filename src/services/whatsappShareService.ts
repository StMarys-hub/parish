import { sanitizeActionUrl } from '../lib/sanitize';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { buildWhatsAppDeepLinkUrl } from '../lib/whatsappFormat';

export type WhatsAppShareTargetType = 'weekly_bulletin' | 'special_notice';

const LOCAL_SHARED_KEY = 'parish_whatsapp_shared_map_v1';

function readLocalSharedMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LOCAL_SHARED_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeLocalSharedEntry(targetType: WhatsAppShareTargetType, recordId: string, iso: string): void {
  try {
    const map = readLocalSharedMap();
    map[`${targetType}:${recordId}`] = iso;
    localStorage.setItem(LOCAL_SHARED_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getLocalWhatsAppSharedAt(
  targetType: WhatsAppShareTargetType,
  recordId: string
): string | null {
  const map = readLocalSharedMap();
  return map[`${targetType}:${recordId}`] ?? null;
}

function isMissingMigrationError(err: { message?: string; code?: string } | null): boolean {
  if (!err) return false;
  const text = `${err.code ?? ''} ${err.message ?? ''}`.toLowerCase();
  return (
    text.includes('pgrst202') ||
    text.includes('42883') ||
    text.includes('42703') ||
    (text.includes('mark_whatsapp_shared') && text.includes('does not exist')) ||
    text.includes('whatsapp_shared_at')
  );
}

/**
 * Persists `whatsapp_shared_at` and writes a `WHATSAPP_SHARED` audit log entry via RPC.
 * Falls back gracefully to local browser tracking if SQL migration 010 has not been applied yet.
 */
export async function markWhatsAppShared(
  targetType: WhatsAppShareTargetType,
  recordId: string,
  channelLabel = 'WhatsApp Community'
): Promise<{ sharedAt: string; persisted: boolean }> {
  const fallbackNow = new Date().toISOString();

  if (!supabase || !isSupabaseConfigured) {
    writeLocalSharedEntry(targetType, recordId, fallbackNow);
    return { sharedAt: fallbackNow, persisted: false };
  }

  const { data, error } = await supabase.rpc('mark_whatsapp_shared', {
    p_target_type: targetType,
    p_record_id: recordId,
    p_channel_label: channelLabel,
  });

  if (error) {
    if (isMissingMigrationError(error)) {
      console.warn('Migration 010 (mark_whatsapp_shared) not yet applied; using local share badge fallback.');
      writeLocalSharedEntry(targetType, recordId, fallbackNow);
      return { sharedAt: fallbackNow, persisted: false };
    }
    throw new Error(error.message || 'Unable to record WhatsApp share status.');
  }

  const sharedAt = typeof data === 'string' && data ? data : fallbackNow;
  writeLocalSharedEntry(targetType, recordId, sharedAt);
  return { sharedAt, persisted: true };
}

/**
 * Opens WhatsApp with the formatted message pre-filled using a strictly hardcoded `wa.me` base.
 */
export function launchWhatsAppShare(text: string): { url: string; truncated: boolean } {
  const built = buildWhatsAppDeepLinkUrl(text);
  if (typeof window !== 'undefined') {
    window.open(built.url, '_blank', 'noopener,noreferrer');
  }
  return built;
}

/**
 * Copies the WhatsApp-formatted message to the clipboard.
 */
export async function copyWhatsAppMessage(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export interface WhatsAppFlyerAttachment {
  label: string;
  url: string;
}

/**
 * Strictly validates that a flyer URL uses https: (excludes mailto:, http:, javascript:, data:).
 */
export function sanitizeHttpsFlyerUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const safe = sanitizeActionUrl(rawUrl);
  if (!safe) return null;
  try {
    return new URL(safe).protocol === 'https:' ? safe : null;
  } catch {
    return null;
  }
}

function guessFlyerExtension(mimeType: string, url: string): string {
  if (mimeType.includes('png')) return 'png';
  if (mimeType.includes('webp')) return 'webp';
  if (mimeType.includes('pdf')) return 'pdf';
  if (/\.png(\?|$)/i.test(url)) return 'png';
  if (/\.pdf(\?|$)/i.test(url)) return 'pdf';
  if (/\.webp(\?|$)/i.test(url)) return 'webp';
  return 'jpg';
}

function buildSafeFileSlug(label: string, idx: number): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return slug || `parish-flyer-${idx + 1}`;
}

/**
 * Uses the native Web Share API to attach one or more flyer image/PDF files alongside
 * the WhatsApp message text on supported devices (iOS/Android), falling back cleanly
 * to text-only Web Share if file fetching or file sharing is unsupported.
 */
export async function shareWhatsAppFlyer(
  title: string,
  text: string,
  flyers?: string | WhatsAppFlyerAttachment[] | null
): Promise<'shared_with_files' | 'shared' | 'cancelled' | 'unsupported'> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported';
  }

  const normalizedList: WhatsAppFlyerAttachment[] =
    typeof flyers === 'string'
      ? [{ label: 'parish-flyer', url: flyers }]
      : Array.isArray(flyers)
        ? flyers
        : [];

  const validFlyers = normalizedList
    .map((f) => ({ label: f.label, url: sanitizeHttpsFlyerUrl(f.url) }))
    .filter((f): f is { label: string; url: string } => Boolean(f.url));

  if (validFlyers.length > 0 && typeof navigator.canShare === 'function') {
    const files: File[] = [];
    for (let i = 0; i < validFlyers.length; i++) {
      const item = validFlyers[i];
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 8000);
      try {
        const resp = await fetch(item.url, { signal: controller.signal });
        if (!resp.ok) continue;
        const blob = await resp.blob();
        const ext = guessFlyerExtension(blob.type, item.url);
        files.push(
          new File([blob], `${buildSafeFileSlug(item.label, i)}.${ext}`, {
            type: blob.type || (ext === 'pdf' ? 'application/pdf' : 'image/jpeg'),
          })
        );
      } catch {
        // Skip unreachable/CORS-blocked flyer without aborting valid Supabase flyers
      } finally {
        window.clearTimeout(timeoutId);
      }
    }

    if (files.length > 0 && navigator.canShare({ files })) {
      try {
        await navigator.share({ title, text, files });
        return 'shared_with_files';
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return 'cancelled';
        // Fall through to text-only Web Share
      }
    }
  }

  try {
    await navigator.share({ title, text });
    return 'shared';
  } catch (err) {
    if ((err as DOMException)?.name === 'AbortError') return 'cancelled';
    return 'unsupported';
  }
}

/**
 * Downloads a validated flyer file so desktop WhatsApp Web / Desktop users
 * can attach it directly when pasting the announcement message.
 */
export async function downloadFlyerForWhatsApp(
  rawUrl: string,
  label = 'parish-flyer'
): Promise<boolean> {
  const safeUrl = sanitizeHttpsFlyerUrl(rawUrl);
  if (!safeUrl || typeof document === 'undefined') return false;

  try {
    const resp = await fetch(safeUrl);
    if (!resp.ok) throw new Error('Fetch failed');
    const blob = await resp.blob();
    const ext = guessFlyerExtension(blob.type, safeUrl);
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `${buildSafeFileSlug(label, 0)}.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    return true;
  } catch {
    // Fallback: open validated URL in new tab so user can save it
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
    return true;
  }
}
