import { describe, expect, it } from 'vitest';
import {
  filterParishAppsByCategory,
  getAvailableAppCategories,
  getOrderedParishApps,
  isAppInSeason,
  ParishAppEntry,
  ST_MARYS_APPS,
} from '../../config/parishApps';

describe('St. Mary’s Apps Hub Registry', () => {
  it('registers both official companion apps with valid HTTPS URLs', () => {
    const ids = ST_MARYS_APPS.map((a) => a.id);
    expect(ids).toContain('ephphatha-bible');
    expect(ids).toContain('christmas-carol');

    const ephphatha = ST_MARYS_APPS.find((a) => a.id === 'ephphatha-bible');
    const carol = ST_MARYS_APPS.find((a) => a.id === 'christmas-carol');
    expect(ephphatha?.url).toBe('https://stmarys-hub.github.io/Ephphatha/');
    expect(carol?.url).toBe('https://stmarys-hub.github.io/carol/');
  });

  it('detects seasonal status accurately for Christmas Carol', () => {
    const carol = ST_MARYS_APPS.find((a) => a.id === 'christmas-carol')!;
    const ephphatha = ST_MARYS_APPS.find((a) => a.id === 'ephphatha-bible')!;

    expect(isAppInSeason(carol, new Date('2026-12-10T12:00:00Z'))).toBe(true);
    expect(isAppInSeason(carol, new Date('2026-11-20T12:00:00Z'))).toBe(true);
    expect(isAppInSeason(carol, new Date('2026-01-05T12:00:00Z'))).toBe(true);
    expect(isAppInSeason(carol, new Date('2026-06-15T12:00:00Z'))).toBe(false);
    expect(isAppInSeason(ephphatha, new Date('2026-12-10T12:00:00Z'))).toBe(false);
  });

  it('floats in-season apps to the top during Christmas season and restores default order off-season', () => {
    const decemberOrder = getOrderedParishApps(ST_MARYS_APPS, new Date('2026-12-15T12:00:00Z'));
    expect(decemberOrder[0]?.id).toBe('christmas-carol');
    expect(decemberOrder[1]?.id).toBe('ephphatha-bible');

    const juneOrder = getOrderedParishApps(ST_MARYS_APPS, new Date('2026-06-15T12:00:00Z'));
    expect(juneOrder[0]?.id).toBe('ephphatha-bible');
    expect(juneOrder[1]?.id).toBe('christmas-carol');
  });

  it('excludes non-active or unsafe URLs from the rendered registry', () => {
    const mockApps: ParishAppEntry[] = [
      ...ST_MARYS_APPS,
      {
        ...ST_MARYS_APPS[0],
        id: 'unsafe-app',
        url: 'javascript:alert(1)',
        status: 'active',
      },
      {
        ...ST_MARYS_APPS[0],
        id: 'coming-soon-app',
        url: 'https://stmarys-hub.github.io/future/',
        status: 'coming_soon',
      },
    ];

    const active = getOrderedParishApps(mockApps, new Date('2026-06-15T12:00:00Z'));
    expect(active.map((a) => a.id)).toEqual(['ephphatha-bible', 'christmas-carol']);
  });

  it('extracts distinct categories and filters cleanly for future scale', () => {
    const cats = getAvailableAppCategories(ST_MARYS_APPS);
    expect(cats).toEqual(['devotional', 'seasonal']);

    expect(filterParishAppsByCategory(ST_MARYS_APPS, 'all')).toHaveLength(2);
    expect(filterParishAppsByCategory(ST_MARYS_APPS, 'devotional').map((a) => a.id)).toEqual([
      'ephphatha-bible',
    ]);
    expect(filterParishAppsByCategory(ST_MARYS_APPS, 'seasonal').map((a) => a.id)).toEqual([
      'christmas-carol',
    ]);
  });
});
