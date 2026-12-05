import { describe, expect, it } from 'vitest';
import {
  buildWhatsAppDeepLinkUrl,
  cleanWhatsAppInlineField,
  DEFAULT_PARISH_APP_URL,
  formatSpecialNoticeForWhatsApp,
  formatWeeklyBulletinForWhatsApp,
  resolveParishBaseUrl,
  safeTruncateCodePoints,
  toWhatsAppText,
  WHATSAPP_BASE_URL,
} from '../whatsappFormat';
import { SpecialAnnouncement, WeeklyBulletin } from '../../types/parish';

describe('whatsappFormat — Security & Text Cleansing', () => {
  it('strips HTML tags, null bytes, control chars, and Unicode BiDi overrides', () => {
    const dirty = '<b>Holy\u0000 Qurbana</b> \u202E<script>alert(1)</script>Sunday\u0007 10 AM';
    expect(cleanWhatsAppInlineField(dirty)).toBe('Holy Qurbana Sunday 10 AM');
    expect(toWhatsAppText(dirty)).toBe('Holy Qurbana Sunday 10 AM');
  });

  it('neutralizes stray WhatsApp markers in titles and converts **bold** to WhatsApp *bold* in body text', () => {
    const raw = '**Important** _Meeting_ ~old~ `code` *unbalanced';
    expect(cleanWhatsAppInlineField(raw)).toBe('Important Meeting old code unbalanced');
    expect(toWhatsAppText('Join **Holy Qurbana** at _7 PM_ ~old~ `x`')).toBe(
      'Join *Holy Qurbana* at 7 PM old x'
    );
  });

  it('preserves underscores inside pasted URLs/emails, converts * bullets, and strips PUA placeholder chars', () => {
    const raw =
      '* Sign up: https://docs.google.com/forms/d/e/1FAIpQLSe_abc_123/viewform?usp=pp_url\nContact st_mary@parish.org \uE000spoof\uE001';
    const out = toWhatsAppText(raw);
    expect(out).toContain(
      '• Sign up: https://docs.google.com/forms/d/e/1FAIpQLSe_abc_123/viewform?usp=pp_url'
    );
    expect(out).toContain('st_mary@parish.org');
    expect(out).not.toContain('\uE000');
    expect(out).not.toContain('\uE001');
    expect(out).not.toContain('*spoof*');
    expect(cleanWhatsAppInlineField('Title \uE000spoof\uE001')).toBe('Title spoof');
  });

  it('rejects unsafe javascript: and data: baseUrl overrides', () => {
    expect(resolveParishBaseUrl('javascript:alert(1)')).toBe(DEFAULT_PARISH_APP_URL);
    expect(resolveParishBaseUrl('data:text/html,<h1>x</h1>')).toBe(DEFAULT_PARISH_APP_URL);
    expect(resolveParishBaseUrl('https://app.stmarysyroclt.org/foo')).toBe(
      'https://app.stmarysyroclt.org'
    );
  });

  it('safely truncates Unicode code points without splitting emoji surrogate pairs', () => {
    const input = '🙏🎉⛪ Parish Feast Celebration';
    const truncated = safeTruncateCodePoints(input, 4);
    expect(truncated).toBe('🙏🎉⛪…');
    expect(/[\uD800-\uDFFF]/.test(truncated.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ''))).toBe(
      false
    );
  });
});

describe('whatsappFormat — Full Weekly Bulletin', () => {
  const sampleBulletin: Pick<
    WeeklyBulletin,
    | 'title'
    | 'week_start'
    | 'week_end'
    | 'greeting'
    | 'intro_text'
    | 'daily_schedule'
    | 'announcements'
    | 'collection_summary'
    | 'sign_off'
  > = {
    title: 'Week of Dec 6',
    week_start: '2026-12-06',
    week_end: '2026-12-12',
    greeting: 'Dear Parish Family,',
    intro_text: 'Join us for **Advent prayers** this week.',
    daily_schedule: [
      {
        date: '2026-12-06',
        dayLabel: 'Sunday, Dec 6',
        feastNote: 'Second Sunday of Subara',
        items: [
          { time: '9:30 AM', title: 'Holy Qurbana (English)', celebrant: 'Fr. Rajeev' },
          { time: '11:00 AM', title: 'Solemn Qurbana (Malayalam)' },
        ],
      },
    ],
    announcements: [
      {
        id: 'a1',
        order: 2,
        title: 'Choir Practice',
        category: 'Youth & Ministries',
        priority: 'normal',
        dateTimeLabel: 'Wed 7 PM',
        locationLabel: 'Parish Hall',
        body: 'All choir members please attend **Christmas rehearsal**.',
        actions: [{ label: 'Sign Up', kind: 'form', url: 'https://forms.gle/choir123' }],
      },
      {
        id: 'a2',
        order: 3,
        title: 'Christmas Eve Qurbana',
        category: 'Liturgy & Sacraments',
        priority: 'urgent',
        dateTimeLabel: 'Dec 24, 6:30 PM',
        body: 'Solemn Nativity Qurbana with carols.',
        actions: [{ label: 'Bad Link', kind: 'external_url', url: 'javascript:alert(1)' }],
      },
      {
        id: 'a3',
        order: 1,
        title: 'CCD Registration',
        category: 'Faith & CCD',
        priority: 'important',
        body: 'Please register students before Friday.',
        actions: [],
      },
    ],
    collection_summary: {
      label: 'Sunday Collection',
      amountDisplay: '$2,450.00',
      notes: 'Thank you for your generosity!',
    },
    sign_off: {
      closing: 'In Christ,',
      name: 'Fr. Rajeev',
      title: 'Vicar',
      email: 'vicar@stmarysyroclt.org',
      website: 'https://stmarysyroclt.org',
    },
  };

  it('includes full schedule, all announcements with full bodies/links, collection, deep link, and sign-off', () => {
    const out = formatWeeklyBulletinForWhatsApp(sampleBulletin, 'https://app.stmarysyroclt.org');

    // Header & Greeting/Intro with WhatsApp *bold*
    expect(out).toContain("*St. Mary's Syro-Malabar Parish — Week of Dec 6*");
    expect(out).toContain('_Dec 6 – Dec 12_');
    expect(out).toContain('Dear Parish Family,');
    expect(out).toContain('Join us for *Advent prayers* this week.');

    // Announcements appear BEFORE Weekly Schedule
    const announcementsIdx = out.indexOf('*PARISH ANNOUNCEMENTS*');
    const scheduleIdx = out.indexOf('*WEEKLY SCHEDULE*');
    expect(announcementsIdx).toBeGreaterThan(-1);
    expect(scheduleIdx).toBeGreaterThan(announcementsIdx);

    // Full Weekly Schedule
    expect(out).toContain('*Sunday, Dec 6* — _Second Sunday of Subara_');
    expect(out).toContain('• 9:30 AM – Holy Qurbana (English) (Fr. Rajeev)');
    expect(out).toContain('• 11:00 AM – Solemn Qurbana (Malayalam)');

    // All Announcements with full body, metadata, priority ordering, and sanitized links
    const urgentIdx = out.indexOf('*1. [URGENT] Christmas Eve Qurbana*');
    const importantIdx = out.indexOf('*2. [Important] CCD Registration*');
    const normalIdx = out.indexOf('*3. Choir Practice*');
    expect(urgentIdx).toBeGreaterThan(-1);
    expect(importantIdx).toBeGreaterThan(urgentIdx);
    expect(normalIdx).toBeGreaterThan(importantIdx);

    expect(out).toContain('Solemn Nativity Qurbana with carols.');
    expect(out).toContain('_Where:_ Parish Hall');
    expect(out).toContain('All choir members please attend *Christmas rehearsal*.');
    expect(out).toContain('• Sign Up: https://forms.gle/choir123');
    expect(out).not.toContain('javascript:');

    // Collection, Deep Link, Sign-Off
    expect(out).toContain('*Sunday Collection:* $2,450.00');
    expect(out).toContain('_Thank you for your generosity!_');
    expect(out).toContain('https://app.stmarysyroclt.org/?week=2026-12-06');
    expect(out).toContain('In Christ,');
    expect(out).toContain('*Fr. Rajeev*');
  });
});

describe('whatsappFormat — Special Notice & Link Validation', () => {
  const baseNotice: Pick<
    SpecialAnnouncement,
    | 'id'
    | 'title'
    | 'category_badge'
    | 'summary_preview'
    | 'description'
    | 'event_date_label'
    | 'location_label'
    | 'maps_url'
    | 'web_url'
    | 'web_link_label'
    | 'sign_off'
    | 'structured_blocks'
  > = {
    id: 'notice-123',
    title: 'Feast of Immaculate Conception',
    category_badge: 'Liturgy',
    summary_preview: 'Solemn Qurbana at 7 PM',
    description: 'Join us for **Solemn Holy Qurbana** followed by fellowship.',
    event_date_label: 'Tue, Dec 8 at 7:00 PM',
    location_label: "St. Mary's Church, Charlotte",
    web_url: 'https://forms.gle/example123',
    web_link_label: 'RSVP Form',
    maps_url: 'https://maps.google.com/?q=Charlotte',
    sign_off: 'Rajeev Achan',
    structured_blocks: {
      timeline: [{ time: '7:00 PM', activity: 'Holy Qurbana', note: 'Main Church' }],
    },
  };

  it('retains validated https links, timeline, WhatsApp bold, and ?notice= deep link', () => {
    const out = formatSpecialNoticeForWhatsApp(baseNotice, 'https://app.stmarysyroclt.org');
    expect(out).toContain('*[Liturgy] Feast of Immaculate Conception*');
    expect(out).toContain('_Date/Time:_ Tue, Dec 8 at 7:00 PM');
    expect(out).toContain('Join us for *Solemn Holy Qurbana* followed by fellowship.');
    expect(out).toContain('*Schedule:*');
    expect(out).toContain('• 7:00 PM – Holy Qurbana (Main Church)');
    expect(out).toContain('• RSVP Form: https://forms.gle/example123');
    expect(out).toContain('• Directions: https://maps.google.com/?q=Charlotte');
    expect(out).toContain('https://app.stmarysyroclt.org/?notice=notice-123');
  });

  it('silently drops unsafe javascript:, data:, and http: URLs', () => {
    const unsafe = {
      ...baseNotice,
      web_url: 'javascript:alert(1)',
      maps_url: 'data:text/html,<script>alert(1)</script>',
      structured_blocks: {
        externalLinks: [{ label: 'Insecure', url: 'http://insecure.example.com/map' }],
      },
    };
    const out = formatSpecialNoticeForWhatsApp(unsafe, 'https://app.stmarysyroclt.org');
    expect(out).not.toContain('javascript:');
    expect(out).not.toContain('data:text/html');
    expect(out).not.toContain('http://insecure.example.com');
    expect(out).toContain('https://app.stmarysyroclt.org/?notice=notice-123');
  });
});

describe('buildWhatsAppDeepLinkUrl', () => {
  it('always uses hardcoded https://wa.me/?text= base with proper URL encoding', () => {
    const { url, truncated } = buildWhatsAppDeepLinkUrl(
      'Hello Parish!\nhttps://app.stmarysyroclt.org/?week=2026-12-06'
    );
    expect(truncated).toBe(false);
    expect(url.startsWith(WHATSAPP_BASE_URL)).toBe(true);
    expect(url).toContain(encodeURIComponent('https://app.stmarysyroclt.org/?week=2026-12-06'));
  });

  it('truncates very long messages safely within maxUrlLength while preserving the trailing Parish App link', () => {
    const hugeBody = `${'🙏 Parish update with details. '.repeat(120)}\n\nView in Parish App:\nhttps://app.stmarysyroclt.org/?notice=abc-999`;
    const { url, truncated } = buildWhatsAppDeepLinkUrl(hugeBody, 600);
    expect(truncated).toBe(true);
    expect(url.length).toBeLessThanOrEqual(600);
    expect(url.startsWith(WHATSAPP_BASE_URL)).toBe(true);

    const decoded = decodeURIComponent(url.slice(WHATSAPP_BASE_URL.length));
    expect(decoded).toContain('https://app.stmarysyroclt.org/?notice=abc-999');
    expect(/[\uD800-\uDFFF]/.test(decoded.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ''))).toBe(
      false
    );
  });

  it('preserves the Parish App ?week= deep link even when a sign_off website URL follows it', () => {
    const hugeBulletin = `${'Parish announcement details. '.repeat(80)}\n\nView full interactive bulletin & flyers in the Parish App:\nhttps://app.stmarysyroclt.org/?week=2026-12-06\n\nIn Christ,\n*Fr. Rajeev*\nhttps://stmarysyroclt.org`;
    const { url, truncated } = buildWhatsAppDeepLinkUrl(hugeBulletin, 600);
    expect(truncated).toBe(true);
    expect(url.length).toBeLessThanOrEqual(600);
    const decoded = decodeURIComponent(url.slice(WHATSAPP_BASE_URL.length));
    expect(decoded).toContain('https://app.stmarysyroclt.org/?week=2026-12-06');
  });
});
