import { describe, expect, it } from 'vitest';
import {
  buildWebsiteExpiryPreset,
  extractWebsiteSpotlight,
  getSafeWebsitePosterUrl,
  getWebsiteSpotlightStatus,
  isNoticeActiveOnWebsite,
  validateWebsiteSpotlightWindow,
} from '../websiteSpotlight';
import { SpecialAnnouncement } from '../../types/parish';

function makeNotice(overrides: Partial<SpecialAnnouncement> = {}): SpecialAnnouncement {
  return {
    id: 'n-1',
    title: "New Year's Eve Vigil",
    description: 'Join us for Adoration and Midnight Holy Qurbana.',
    is_pinned: false,
    status: 'published',
    published_at: '2026-12-28T15:00:00Z',
    updated_at: '2026-12-28T15:00:00Z',
    show_on_website: true,
    website_display_mode: 'banner_and_poster',
    website_ticker_text: "New Year's Eve Vigil — Dec 31 Adoration & Midnight Holy Qurbana",
    website_starts_at: '2026-12-29T00:00:00Z',
    website_expires_at: '2027-01-01T07:00:00Z',
    ...overrides,
  };
}

describe('Website Spotlight time-bounded notice logic', () => {
  it('returns scheduled before startsAt, live during [startsAt, expiresAt), and expired at/after expiresAt', () => {
    const notice = makeNotice();

    const beforeStart = Date.parse('2026-12-28T23:59:59Z');
    const exactStart = Date.parse('2026-12-29T00:00:00Z');
    const duringEvent = Date.parse('2026-12-31T22:00:00Z');
    const exactExpiry = Date.parse('2027-01-01T07:00:00Z');
    const afterExpiry = Date.parse('2027-01-02T12:00:00Z');

    expect(getWebsiteSpotlightStatus(notice, beforeStart)).toBe('scheduled');
    expect(isNoticeActiveOnWebsite(notice, beforeStart)).toBe(false);

    expect(getWebsiteSpotlightStatus(notice, exactStart)).toBe('live');
    expect(isNoticeActiveOnWebsite(notice, exactStart)).toBe(true);

    expect(getWebsiteSpotlightStatus(notice, duringEvent)).toBe('live');
    expect(isNoticeActiveOnWebsite(notice, duringEvent)).toBe(true);

    expect(getWebsiteSpotlightStatus(notice, exactExpiry)).toBe('expired');
    expect(isNoticeActiveOnWebsite(notice, exactExpiry)).toBe(false);

    expect(getWebsiteSpotlightStatus(notice, afterExpiry)).toBe('expired');
    expect(isNoticeActiveOnWebsite(notice, afterExpiry)).toBe(false);
  });

  it('suppresses archived or opted-out notices from appearing on the website', () => {
    const duringEvent = Date.parse('2026-12-31T22:00:00Z');
    expect(isNoticeActiveOnWebsite(makeNotice({ status: 'archived' }), duringEvent)).toBe(false);
    expect(isNoticeActiveOnWebsite(makeNotice({ show_on_website: false }), duringEvent)).toBe(false);
    expect(isNoticeActiveOnWebsite(makeNotice({ website_expires_at: null }), duringEvent)).toBe(false);
  });

  it('extracts fallback config from structured_blocks.websiteSpotlight seamlessly', () => {
    const notice = makeNotice({
      show_on_website: undefined,
      website_display_mode: undefined,
      website_ticker_text: undefined,
      website_starts_at: undefined,
      website_expires_at: undefined,
      structured_blocks: {
        websiteSpotlight: {
          enabled: true,
          displayMode: 'ticker_only',
          tickerText: 'Christmas Eve Qurbana @ 7:30 PM',
          startsAt: '2026-12-24T00:00:00Z',
          expiresAt: '2026-12-26T00:00:00Z',
        },
      },
    });
    const cfg = extractWebsiteSpotlight(notice);
    expect(cfg.enabled).toBe(true);
    expect(cfg.displayMode).toBe('ticker_only');
    expect(cfg.tickerText).toBe('Christmas Eve Qurbana @ 7:30 PM');
  });

  it('validates that enabled website notices require an expiry after start time', () => {
    expect(validateWebsiteSpotlightWindow(false, null, null)).toBeNull();
    expect(validateWebsiteSpotlightWindow(true, '2026-12-29T00:00:00Z', null)).toContain('Auto-Remove');
    expect(
      validateWebsiteSpotlightWindow(true, '2026-12-31T10:00:00Z', '2026-12-31T09:00:00Z')
    ).toContain('later than');
    expect(
      validateWebsiteSpotlightWindow(true, '2026-12-29T00:00:00Z', '2027-01-01T07:00:00Z')
    ).toBeNull();
  });

  it('builds valid local datetime presets and sanitizes poster URLs', () => {
    const preset24 = buildWebsiteExpiryPreset('24h', new Date('2026-12-28T10:00:00'));
    expect(preset24).toBe('2026-12-29T10:00');

    expect(
      getSafeWebsitePosterUrl('https://example.supabase.co/storage/v1/object/public/flyers/vigil.jpg', 'image/jpeg')
    ).toBe('https://example.supabase.co/storage/v1/object/public/flyers/vigil.jpg');
    expect(getSafeWebsitePosterUrl('javascript:alert(1)', 'image/png')).toBeNull();
    expect(getSafeWebsitePosterUrl('https://example.com/bulletin.pdf', 'application/pdf')).toBeNull();
  });
});
