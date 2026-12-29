import { sanitizeActionUrl } from './sanitize';
import {
  SpecialAnnouncement,
  WebsiteDisplayMode,
  WebsiteSpotlightConfig,
} from '../types/parish';

export type WebsiteSpotlightStatus = 'off' | 'scheduled' | 'live' | 'expired';

export type WebsiteExpiryPreset = '24h' | 'weekend' | '7d';

/**
 * Extracts normalized website spotlight configuration from either dedicated DB columns
 * or the backwards-compatible structured_blocks.websiteSpotlight mirror.
 */
export function extractWebsiteSpotlight(
  notice: Pick<
    SpecialAnnouncement,
    | 'show_on_website'
    | 'website_display_mode'
    | 'website_ticker_text'
    | 'website_starts_at'
    | 'website_expires_at'
    | 'structured_blocks'
  >
): WebsiteSpotlightConfig {
  const blockCfg = notice.structured_blocks?.websiteSpotlight;
  const enabled = Boolean(notice.show_on_website ?? blockCfg?.enabled ?? false);
  const displayMode: WebsiteDisplayMode =
    notice.website_display_mode ?? blockCfg?.displayMode ?? 'banner_and_poster';
  const tickerText = (notice.website_ticker_text ?? blockCfg?.tickerText ?? '').trim() || null;
  const startsAt = notice.website_starts_at ?? blockCfg?.startsAt ?? null;
  const expiresAt = notice.website_expires_at ?? blockCfg?.expiresAt ?? null;

  return {
    enabled,
    displayMode,
    tickerText,
    startsAt,
    expiresAt,
  };
}

/**
 * Evaluates whether a Special Notice is off, scheduled, currently live, or expired
 * on the official stmarysyroclt.org website at reference time `nowMs`.
 */
export function getWebsiteSpotlightStatus(
  notice: Pick<
    SpecialAnnouncement,
    | 'status'
    | 'show_on_website'
    | 'website_display_mode'
    | 'website_ticker_text'
    | 'website_starts_at'
    | 'website_expires_at'
    | 'structured_blocks'
  >,
  nowMs: number = Date.now()
): WebsiteSpotlightStatus {
  const cfg = extractWebsiteSpotlight(notice);
  if (!cfg.enabled || notice.status !== 'published') return 'off';

  const startMs = cfg.startsAt ? Date.parse(cfg.startsAt) : Number.NEGATIVE_INFINITY;
  const endMs = cfg.expiresAt ? Date.parse(cfg.expiresAt) : Number.NaN;

  if (!Number.isFinite(endMs)) return 'off';
  if (nowMs >= endMs) return 'expired';
  if (Number.isFinite(startMs) && nowMs < startMs) return 'scheduled';
  return 'live';
}

/**
 * Strict guard: true ONLY when the notice is published, opted-in for website display,
 * and within its active [startsAt, expiresAt) window.
 */
export function isNoticeActiveOnWebsite(
  notice: Pick<
    SpecialAnnouncement,
    | 'status'
    | 'show_on_website'
    | 'website_display_mode'
    | 'website_ticker_text'
    | 'website_starts_at'
    | 'website_expires_at'
    | 'structured_blocks'
  >,
  nowMs: number = Date.now()
): boolean {
  return getWebsiteSpotlightStatus(notice, nowMs) === 'live';
}

/**
 * Validates that a Website Spotlight configuration has a strict future expiry
 * after its start timestamp. Returns an error message or null if valid.
 */
export function validateWebsiteSpotlightWindow(
  enabled: boolean,
  startsAtIso: string | null,
  expiresAtIso: string | null
): string | null {
  if (!enabled) return null;
  if (!expiresAtIso) {
    return 'Please choose an "Auto-Remove From Website" date & time so the website notice expires automatically.';
  }
  const endMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(endMs)) {
    return 'Invalid website expiry date & time.';
  }
  if (startsAtIso) {
    const startMs = Date.parse(startsAtIso);
    if (Number.isFinite(startMs) && endMs <= startMs) {
      return 'Website auto-remove time must be later than the website start time.';
    }
  }
  return null;
}

/**
 * Computes a local `datetime-local` input string (`YYYY-MM-DDTHH:mm`) for quick expiry presets.
 */
export function formatDateToLocalInput(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

export function buildWebsiteExpiryPreset(
  preset: WebsiteExpiryPreset,
  now: Date = new Date()
): string {
  const target = new Date(now.getTime());
  if (preset === '24h') {
    target.setHours(target.getHours() + 24);
    return formatDateToLocalInput(target);
  }
  if (preset === '7d') {
    target.setDate(target.getDate() + 7);
    target.setHours(23, 59, 0, 0);
    return formatDateToLocalInput(target);
  }
  // 'weekend' -> upcoming Sunday at 11:59 PM
  const day = target.getDay(); // 0=Sun .. 6=Sat
  const daysUntilSunday = day === 0 ? 0 : 7 - day;
  target.setDate(target.getDate() + daysUntilSunday);
  target.setHours(23, 59, 0, 0);
  return formatDateToLocalInput(target);
}

/**
 * Validates that a website poster image URL is safe HTTPS and an image (not PDF/javascript).
 */
export function getSafeWebsitePosterUrl(
  flyerUrl?: string | null,
  flyerMimeType?: string | null
): string | null {
  if (!flyerUrl) return null;
  const safe = sanitizeActionUrl(flyerUrl);
  if (!safe) return null;
  if (flyerMimeType && !flyerMimeType.toLowerCase().startsWith('image/')) {
    return null;
  }
  return safe;
}
