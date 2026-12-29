// Lightweight reader for the Parish Website's verified Syro-Malabar Panchangam JSON feed.
// Zero extra Supabase queries — loads only the active year once and caches locally for 24h.

export interface ParishLiturgyReading {
  type: 'old_testament' | 'epistle' | 'gospel' | 'prophets' | 'acts';
  label: string;
  reference: string;
}

export interface ParishLiturgyDay {
  date: string;
  season_id: string;
  season_name_en: string;
  season_name_ml?: string;
  day_title_en: string;
  day_title_ml?: string;
  rank?: string;
  is_obligation?: boolean;
  is_fast_day?: boolean;
  fast_note?: string | null;
  feasts?: Array<{ name_en: string; name_ml?: string }>;
  readings: ParishLiturgyReading[];
}

interface ParishLiturgyYearFile {
  year: number;
  days: ParishLiturgyDay[];
}

const DEFAULT_LITURGY_BASE =
  (import.meta.env.VITE_LITURGY_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  'https://stmarys-hub.github.io/syro-malabar-clt/data/liturgy';

const EPHPHATHA_BASE = 'https://stmarys-hub.github.io/Ephphatha';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export function getCharlotteTodayIso(now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback below
  }
  return now.toISOString().slice(0, 10);
}

export function buildEphphathaDeepLink(reference: string, label?: string): string {
  const params = new URLSearchParams();
  params.set('ref', reference.replace(/[–—]/g, '-').trim());
  if (label) params.set('label', label.trim());
  params.set('from', 'parish-app');
  if (typeof window !== 'undefined' && window.location?.origin) {
    params.set('returnTo', window.location.origin);
  }
  return `${EPHPHATHA_BASE}/?${params.toString()}`;
}

export async function fetchTodaysSyroMalabarDay(): Promise<ParishLiturgyDay | null> {
  const todayIso = getCharlotteTodayIso();
  const year = Number(todayIso.slice(0, 4));
  const cacheKey = `parish_liturgy_day_v1_${todayIso}`;

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { savedAt: number; day: ParishLiturgyDay };
        if (parsed?.day && Date.now() - parsed.savedAt < CACHE_TTL_MS) {
          return parsed.day;
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${DEFAULT_LITURGY_BASE}/${year}.json`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    window.clearTimeout(timer);
    if (!res.ok) return null;

    const payload = (await res.json()) as ParishLiturgyYearFile;
    const found = payload?.days?.find((d) => d.date === todayIso) ?? null;
    if (found && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          cacheKey,
          JSON.stringify({ savedAt: Date.now(), day: found })
        );
      } catch {
        // Ignore quota errors
      }
    }
    return found;
  } catch {
    return null;
  }
}
