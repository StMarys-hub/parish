import { sanitizeActionUrl } from '../lib/sanitize';

export type ParishAppCategory =
  | 'devotional'
  | 'seasonal'
  | 'ministry'
  | 'community'
  | 'education';

export type ParishAppIconKey = 'ephphatha' | 'carol' | 'book' | 'music' | 'users' | 'sparkles';

export interface ParishAppEntry {
  /** Unique stable identifier for keys, analytics, and future remote overrides. */
  id: string;
  /** Full display title shown on the app card. */
  name: string;
  /** Short name for compact chips and share text. */
  shortName: string;
  /** Optional Malayalam or bilingual subtitle. */
  bilingualSubtitle?: string;
  /** One-line value proposition. */
  tagline: string;
  /** Concise description (respects A- / A+ reading scale). */
  description: string;
  /** Canonical HTTPS launch URL for the companion PWA/web app. */
  url: string;
  /** Logical category used for auto-scaling filter pills as more apps are added. */
  category: ParishAppCategory;
  /** Visual icon/emblem identifier (bundled inline SVG for 100% offline reliability). */
  iconKey: ParishAppIconKey;
  /** Brand surface hex for the app emblem tile. */
  emblemBg: string;
  /** Brand accent hex for subtle borders/highlights. */
  accentHex: string;
  /** Up to 3 scannable feature highlights. */
  highlights: string[];
  /** Whether the companion app supports offline PWA usage. */
  supportsOffline: boolean;
  /** Whether a quick sandboxed in-app preview is permitted alongside full PWA launch. */
  allowInAppPreview: boolean;
  /** Optional 1-indexed months (1=Jan .. 12=Dec) when a seasonal app is highlighted "In Season". */
  seasonMonths?: number[];
  /** Lifecycle status so upcoming apps can be staged cleanly. */
  status: 'active' | 'coming_soon';
  /** Base display priority (lower sorts first; in-season apps automatically float up). */
  sortOrder: number;
}

export const PARISH_APP_CATEGORY_LABELS: Record<ParishAppCategory, string> = {
  devotional: 'Faith & Bible',
  seasonal: 'Seasonal',
  ministry: 'Ministries',
  community: 'Community',
  education: 'Catechism',
};

/**
 * Official St. Mary's Syro-Malabar Parish Companion Apps Registry.
 *
 * Extensibility: To add a future St. Mary's app to the Hub, append a single
 * ParishAppEntry object below. Category filters, seasonal prioritization,
 * sharing, and safe URL validation adapt automatically.
 */
export const ST_MARYS_APPS: readonly ParishAppEntry[] = [
  {
    id: 'ephphatha-bible',
    name: 'Ephphatha — Bible in a Year',
    shortName: 'Ephphatha',
    bilingualSubtitle: 'എഫ്ഫാത്താ ("Be Opened" — Mark 7:34)',
    tagline: 'Daily Scripture Sanctuary & Fellowship Groups (EN / Malayalam)',
    description:
      'A 365-day guided Catholic Bible reading companion with side-by-side English and Malayalam multi-translation Scripture, daily reflections, reading streaks, Fellowship / Group reading for families & wards, and offline sanctuary access.',
    url: 'https://stmarys-hub.github.io/Ephphatha/',
    category: 'devotional',
    iconKey: 'ephphatha',
    emblemBg: '#181B20',
    accentHex: '#F59E0B',
    highlights: ['EN & Malayalam Multi-Translation', 'Fellowship / Group Reading', '365-Day Plan & Offline'],
    supportsOffline: true,
    allowInAppPreview: true,
    status: 'active',
    sortOrder: 10,
  },
  {
    id: 'christmas-carol',
    name: "St. Mary's Christmas Carol",
    shortName: "St. Mary's Carol",
    tagline: 'Live Carol Schedule, Ward Routes & Songbook',
    description:
      'Track live house-to-house Christmas caroling across Wards W1–W5 with route navigation, live ETA updates, and the parish Christmas songbook in one companion app.',
    url: 'https://stmarys-hub.github.io/carol/',
    category: 'seasonal',
    iconKey: 'carol',
    emblemBg: '#071A14',
    accentHex: '#F5C542',
    highlights: ['Live Ward W1–W5 ETA', 'House-to-House Routes', 'Christmas Songbook'],
    supportsOffline: true,
    allowInAppPreview: true,
    seasonMonths: [11, 12, 1],
    status: 'active',
    sortOrder: 20,
  },
] as const;

/**
 * Returns true if a seasonal app is currently within its active liturgical/calendar months.
 */
export function isAppInSeason(app: ParishAppEntry, referenceDate: Date = new Date()): boolean {
  if (!app.seasonMonths || app.seasonMonths.length === 0) return false;
  const month = referenceDate.getMonth() + 1; // 1–12
  return app.seasonMonths.includes(month);
}

/**
 * Returns validated, active companion apps sorted so currently in-season apps
 * float naturally to the top while preserving deterministic sortOrder.
 */
export function getOrderedParishApps(
  apps: readonly ParishAppEntry[] = ST_MARYS_APPS,
  referenceDate: Date = new Date()
): ParishAppEntry[] {
  return apps
    .filter((app) => app.status === 'active' && Boolean(sanitizeActionUrl(app.url)))
    .slice()
    .sort((a, b) => {
      const aSeasonal = isAppInSeason(a, referenceDate) ? 0 : 1;
      const bSeasonal = isAppInSeason(b, referenceDate) ? 0 : 1;
      if (aSeasonal !== bSeasonal) return aSeasonal - bSeasonal;
      return a.sortOrder - b.sortOrder;
    });
}

/**
 * Returns distinct categories present in the active registry for auto-scaling filter pills.
 */
export function getAvailableAppCategories(apps: readonly ParishAppEntry[]): ParishAppCategory[] {
  const seen = new Set<ParishAppCategory>();
  for (const app of apps) {
    seen.add(app.category);
  }
  return Array.from(seen);
}

/**
 * Filters apps by selected category ('all' returns all).
 */
export function filterParishAppsByCategory(
  apps: readonly ParishAppEntry[],
  category: 'all' | ParishAppCategory
): ParishAppEntry[] {
  if (category === 'all') return apps.slice();
  return apps.filter((app) => app.category === category);
}
