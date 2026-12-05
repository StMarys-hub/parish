import { getPriorityWeight, SpecialAnnouncement, WeeklyBulletin } from '../types/parish';
import { sanitizeActionUrl, sanitizePlainText } from './sanitize';
import { stripFormattingMarkers } from './textFormat';

export const DEFAULT_PARISH_APP_URL = 'https://app.stmarysyroclt.org';
export const WHATSAPP_BASE_URL = 'https://wa.me/?text=';
export const DEFAULT_MAX_WA_URL_LENGTH = 2000;

// Control characters (excluding \n), Unicode BiDi overrides, and PUA placeholder chars
const CONTROL_AND_BIDI_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069\uE000-\uE003]/g;

const WA_BOLD_OPEN = '\uE000';
const WA_BOLD_CLOSE = '\uE001';
const PROTECTED_TOKEN_OPEN = '\uE002';
const PROTECTED_TOKEN_CLOSE = '\uE003';

/**
 * Resolves a safe HTTPS origin for deep links embedded in WhatsApp messages.
 */
export function resolveParishBaseUrl(overrideBaseUrl?: string): string {
  const candidate =
    overrideBaseUrl?.trim() ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '') ||
    DEFAULT_PARISH_APP_URL;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    // Fall back to default production URL
  }
  return DEFAULT_PARISH_APP_URL;
}

/**
 * Strips HTML tags, control/BiDi chars, parish rich markers, and neutralizes stray
 * WhatsApp inline syntax (*, _, ~, `) so dynamic titles/labels never break formatting.
 */
export function cleanWhatsAppInlineField(raw: string | null | undefined): string {
  if (!raw) return '';
  return stripFormattingMarkers(sanitizePlainText(raw))
    .replace(CONTROL_AND_BIDI_RE, '')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Converts parish rich-text body into clean, WhatsApp-native formatted text:
 * - Preserves intentional line breaks and bullet lines
 * - Converts parish `**bold**` into WhatsApp `*bold*`
 * - Strips HTML tags, control/BiDi chars, highlight/color tags (`==`, `{c:...}`, `{h:...}`),
 *   and any unbalanced stray `*`, `_`, `~`, `` ` `` markers
 */
export function toWhatsAppText(raw: string | null | undefined): string {
  if (!raw) return '';
  const noHtml = sanitizePlainText(raw)
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_AND_BIDI_RE, '');

  // Protect URLs and email addresses so underscores/tildes inside links are never stripped
  const protectedTokens: string[] = [];
  const withProtectedLinks = noHtml.replace(
    /(?:https?:\/\/[^\s<>()]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/gi,
    (match) => {
      const idx = protectedTokens.push(match) - 1;
      return `${PROTECTED_TOKEN_OPEN}${idx}${PROTECTED_TOKEN_CLOSE}`;
    }
  );

  // Convert leading Markdown "* " bullets to clean "• " bullets before stripping stray asterisks
  const withCleanBullets = withProtectedLinks.replace(/^[ \t]*\*[ \t]+/gm, '• ');

  // Preserve valid **bold** spans using private-use placeholders before stripping rich markers
  const withPlaceholders = withCleanBullets.replace(
    /\*\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*\*/g,
    (_, inner: string) => `${WA_BOLD_OPEN}${inner.trim()}${WA_BOLD_CLOSE}`
  );

  const stripped = stripFormattingMarkers(withPlaceholders)
    .replace(/[*_~`]/g, '')
    .replace(new RegExp(`${WA_BOLD_OPEN}([^${WA_BOLD_CLOSE}]+)${WA_BOLD_CLOSE}`, 'g'), '*$1*')
    .replace(
      new RegExp(`${PROTECTED_TOKEN_OPEN}(\\d+)${PROTECTED_TOKEN_CLOSE}`, 'g'),
      (_, idxStr: string) => protectedTokens[Number(idxStr)] ?? ''
    )
    .replace(CONTROL_AND_BIDI_RE, '');

  return stripped
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Safely truncates a string by Unicode code points (never splitting UTF-16 surrogate pairs
 * like emojis) and avoids cutting mid-word when possible.
 */
export function safeTruncateCodePoints(input: string, maxCodePoints: number): string {
  if (maxCodePoints <= 0) return '';
  const chars = Array.from(input);
  if (chars.length <= maxCodePoints) return input;
  if (maxCodePoints === 1) return '…';

  const sliced = chars.slice(0, maxCodePoints - 1).join('');
  const lastBreak = Math.max(sliced.lastIndexOf('\n'), sliced.lastIndexOf(' '));
  const cleanCut = lastBreak > Math.floor(sliced.length * 0.6) ? sliced.slice(0, lastBreak) : sliced;
  return `${cleanCut.trimEnd()}…`;
}

function formatWeekRangeLabel(weekStart?: string, weekEnd?: string): string {
  const fmt = (iso?: string) => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d) return iso;
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  };
  const startLabel = fmt(weekStart);
  const endLabel = fmt(weekEnd);
  if (startLabel && endLabel) return `${startLabel} – ${endLabel}`;
  return startLabel || endLabel || '';
}

/**
 * Builds a complete, properly formatted WhatsApp Weekly Bulletin containing all details:
 * header, greeting/intro, full weekly liturgical schedule, every announcement (body,
 * date/time, location, and validated links), collection summary, deep link, and sign-off.
 */
export function formatWeeklyBulletinForWhatsApp(
  bulletin: Pick<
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
  >,
  baseUrl?: string
): string {
  const origin = resolveParishBaseUrl(baseUrl);
  const deepLink = bulletin.week_start
    ? `${origin}/?week=${encodeURIComponent(bulletin.week_start)}`
    : origin;

  const title = cleanWhatsAppInlineField(bulletin.title) || 'Weekly Parish Bulletin';
  const range = formatWeekRangeLabel(bulletin.week_start, bulletin.week_end);

  const sections: string[] = [];

  // 1. Header
  const headerLines = [`*St. Mary's Syro-Malabar Parish — ${title}*`];
  if (range) {
    headerLines.push(`_${range}_`);
  }
  sections.push(headerLines.join('\n'));

  // 2. Greeting & Intro
  const greetingText = cleanWhatsAppInlineField(bulletin.greeting);
  const introText = toWhatsAppText(bulletin.intro_text);
  if (greetingText || introText) {
    const introLines: string[] = [];
    if (greetingText) introLines.push(greetingText);
    if (introText && introText !== greetingText) introLines.push(introText);
    sections.push(introLines.join('\n'));
  }

  // 3. All Parish Announcements (complete details) — placed before Weekly Schedule
  const cards = [...(bulletin.announcements ?? [])].sort((a, b) => {
    const pw = getPriorityWeight(b.priority) - getPriorityWeight(a.priority);
    if (pw !== 0) return pw;
    return (a.order ?? 0) - (b.order ?? 0);
  });

  if (cards.length > 0) {
    const annLines: string[] = ['*PARISH ANNOUNCEMENTS*'];
    cards.forEach((card, idx) => {
      const cardTitle = cleanWhatsAppInlineField(card.title);
      const body = toWhatsAppText(card.body);
      if (!cardTitle && !body) return;

      const priorityPrefix =
        card.priority === 'urgent'
          ? '[URGENT] '
          : card.priority === 'important'
            ? '[Important] '
            : '';

      const block: string[] = [];
      block.push(`*${idx + 1}. ${priorityPrefix}${cardTitle || 'Announcement'}*`);

      const when = cleanWhatsAppInlineField(card.dateTimeLabel);
      const where = cleanWhatsAppInlineField(card.locationLabel);
      if (when) block.push(`_When:_ ${when}`);
      if (where) block.push(`_Where:_ ${where}`);
      if (body) block.push(body);

      for (const act of card.actions ?? []) {
        const safeUrl = sanitizeActionUrl(act.url);
        if (!safeUrl) continue;
        const actLabel = cleanWhatsAppInlineField(act.label) || 'Link';
        block.push(`• ${actLabel}: ${safeUrl}`);
      }

      annLines.push(block.join('\n'));
    });

    if (annLines.length > 1) {
      sections.push(annLines.join('\n\n'));
    }
  }

  // 4. Weekly Liturgical Schedule (after weekly announcement items)
  const scheduleDays = (bulletin.daily_schedule ?? []).filter((d) => d.items && d.items.length > 0);
  if (scheduleDays.length > 0) {
    const schedLines: string[] = ['*WEEKLY SCHEDULE*'];
    for (const day of scheduleDays) {
      const dayLabel = cleanWhatsAppInlineField(day.dayLabel || day.date);
      const feastNote = cleanWhatsAppInlineField(day.feastNote);
      if (dayLabel) {
        schedLines.push(feastNote ? `\n*${dayLabel}* — _${feastNote}_` : `\n*${dayLabel}*`);
      }
      for (const item of day.items) {
        const time = cleanWhatsAppInlineField(item.time);
        const itemTitle = cleanWhatsAppInlineField(item.title);
        const celebrant = cleanWhatsAppInlineField(item.celebrant);
        if (!time && !itemTitle) continue;
        const base = time && itemTitle ? `${time} – ${itemTitle}` : time || itemTitle;
        schedLines.push(celebrant ? `• ${base} (${celebrant})` : `• ${base}`);
      }
    }
    sections.push(schedLines.join('\n'));
  }

  // 5. Sunday Collection Summary
  const collAmount = cleanWhatsAppInlineField(bulletin.collection_summary?.amountDisplay);
  if (collAmount) {
    const collLabel =
      cleanWhatsAppInlineField(bulletin.collection_summary?.label) || 'Sunday Collection';
    const collNotes = cleanWhatsAppInlineField(bulletin.collection_summary?.notes);
    const collLines = [`*${collLabel}:* ${collAmount}`];
    if (collNotes) collLines.push(`_${collNotes}_`);
    sections.push(collLines.join('\n'));
  }

  // 6. Deep Link & Pastoral Sign-Off
  const footerLines: string[] = [`View full interactive bulletin & flyers in the Parish App:\n${deepLink}`];
  const closing = cleanWhatsAppInlineField(bulletin.sign_off?.closing);
  const signOffName = cleanWhatsAppInlineField(bulletin.sign_off?.name);
  const signOffTitle = cleanWhatsAppInlineField(bulletin.sign_off?.title);
  const signOffWeb = bulletin.sign_off?.website ? sanitizeActionUrl(bulletin.sign_off.website) : null;

  if (closing || signOffName || signOffTitle) {
    const signLines: string[] = [];
    if (closing) signLines.push(closing);
    if (signOffName) signLines.push(`*${signOffName}*`);
    if (signOffTitle) signLines.push(`_${signOffTitle}_`);
    if (signOffWeb) signLines.push(signOffWeb);
    footerLines.push(signLines.join('\n'));
  } else {
    footerLines.push("— St. Mary's Syro-Malabar Parish, Charlotte NC");
  }
  sections.push(footerLines.join('\n\n'));

  return sections.join('\n\n');
}

/**
 * Builds a complete, WhatsApp-native message for a Special Announcement / Vicar Notice
 * with full details, timeline rows, validated links, and a direct deep link back to the Parish App.
 */
export function formatSpecialNoticeForWhatsApp(
  notice: Pick<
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
  >,
  baseUrl?: string
): string {
  const origin = resolveParishBaseUrl(baseUrl);
  const deepLink = notice.id
    ? `${origin}/?notice=${encodeURIComponent(notice.id)}`
    : origin;

  const badge = cleanWhatsAppInlineField(notice.category_badge) || 'Parish Notice';
  const title = cleanWhatsAppInlineField(notice.title) || 'Special Announcement';
  const dateLabel = cleanWhatsAppInlineField(
    notice.event_date_label || notice.structured_blocks?.eventDateLabel
  );
  const locLabel = cleanWhatsAppInlineField(
    notice.location_label || notice.structured_blocks?.locationLabel
  );

  const lines: string[] = [];
  lines.push(`*[${badge}] ${title}*`);

  if (dateLabel) {
    lines.push(`_Date/Time:_ ${dateLabel}`);
  }
  if (locLabel) {
    lines.push(`_Location:_ ${locLabel}`);
  }

  const bodySource =
    notice.description?.trim() ||
    notice.structured_blocks?.paragraphs?.join('\n\n') ||
    notice.summary_preview?.trim() ||
    '';
  const cleanBody = toWhatsAppText(bodySource);
  if (cleanBody) {
    lines.push('');
    lines.push(cleanBody);
  }

  const timeline = notice.structured_blocks?.timeline ?? [];
  if (timeline.length > 0) {
    lines.push('');
    lines.push('*Schedule:*');
    for (const row of timeline) {
      const t = cleanWhatsAppInlineField(row.time);
      const act = cleanWhatsAppInlineField(row.activity);
      const note = cleanWhatsAppInlineField(row.note);
      if (!t && !act) continue;
      const base = t && act ? `${t} – ${act}` : t || act;
      lines.push(note ? `• ${base} (${note})` : `• ${base}`);
    }
  }

  const emittedUrls = new Set<string>();
  const linkLines: string[] = [];
  const pushLink = (label: string, rawUrl?: string | null) => {
    if (!rawUrl) return;
    const safeUrl = sanitizeActionUrl(rawUrl);
    if (!safeUrl || emittedUrls.has(safeUrl)) return;
    emittedUrls.add(safeUrl);
    linkLines.push(`• ${cleanWhatsAppInlineField(label) || 'Link'}: ${safeUrl}`);
  };

  pushLink(notice.web_link_label || 'Link', notice.web_url);
  pushLink('Directions', notice.maps_url);
  for (const item of notice.structured_blocks?.externalLinks ?? []) {
    pushLink(item.label, item.url);
  }
  for (const item of notice.structured_blocks?.mediaLinks ?? []) {
    pushLink(item.label, item.url);
  }
  for (const loc of notice.structured_blocks?.locations ?? []) {
    pushLink(loc.label ? `Directions (${loc.label})` : 'Directions', loc.mapsUrl);
  }

  if (linkLines.length > 0) {
    lines.push('');
    lines.push(...linkLines);
  }

  lines.push('');
  lines.push(`View in Parish App:\n${deepLink}`);

  const signOff = cleanWhatsAppInlineField(notice.sign_off);
  lines.push(
    signOff
      ? `— *${signOff}*, St. Mary's Parish`
      : "— St. Mary's Syro-Malabar Parish, Charlotte NC"
  );

  return lines.join('\n');
}

/**
 * Builds a strictly hardcoded `https://wa.me/?text=...` URL, truncating the body cleanly
 * if needed so the encoded URL never exceeds `maxUrlLength` while preserving any trailing URL.
 */
export function buildWhatsAppDeepLinkUrl(
  rawText: string,
  maxUrlLength = DEFAULT_MAX_WA_URL_LENGTH
): { url: string; truncated: boolean } {
  const sanitized = rawText.replace(CONTROL_AND_BIDI_RE, '').trim();
  const fullUrl = `${WHATSAPP_BASE_URL}${encodeURIComponent(sanitized)}`;
  if (fullUrl.length <= maxUrlLength) {
    return { url: fullUrl, truncated: false };
  }

  // Preserve the Parish App deep-link footer starting from the "View..." marker line (or last URL)
  const lines = sanitized.split('\n');
  const footerMarkerIdx = lines.findIndex((l) =>
    /^View (?:full interactive bulletin|in Parish App)/i.test(l.trim())
  );
  const lastUrlIdx = [...lines]
    .map((l, idx) => ({ l, idx }))
    .reverse()
    .find(({ l }) => /https?:\/\/\S+/i.test(l))?.idx;

  const splitIdx =
    footerMarkerIdx > 0 ? footerMarkerIdx : lastUrlIdx !== undefined && lastUrlIdx > 0 ? lastUrlIdx : -1;

  const suffix = splitIdx > 0 ? `\n\n${lines.slice(splitIdx).join('\n')}` : '';
  const bodyPortion = splitIdx > 0 ? lines.slice(0, splitIdx).join('\n') : sanitized;

  const encodedSuffix = encodeURIComponent(suffix);
  const budget = Math.max(40, maxUrlLength - WHATSAPP_BASE_URL.length - encodedSuffix.length);

  // Binary search by Unicode code points so we never split surrogate pairs or exceed budget
  const chars = Array.from(bodyPortion);
  let low = 0;
  let high = chars.length;
  let best = '';

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = safeTruncateCodePoints(bodyPortion, mid);
    if (encodeURIComponent(candidate).length <= budget) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  const finalText = `${best}${suffix}`.trim();
  const finalUrl = `${WHATSAPP_BASE_URL}${encodeURIComponent(finalText)}`;
  if (finalUrl.length <= maxUrlLength) {
    return { url: finalUrl, truncated: true };
  }

  // Extreme fallback when suffix itself is huge
  const fallbackChars = Array.from(sanitized);
  let lo = 0;
  let hi = fallbackChars.length;
  let fallbackBest = '';
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const cand = safeTruncateCodePoints(sanitized, mid);
    if (`${WHATSAPP_BASE_URL}${encodeURIComponent(cand)}`.length <= maxUrlLength) {
      fallbackBest = cand;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return {
    url: `${WHATSAPP_BASE_URL}${encodeURIComponent(fallbackBest)}`,
    truncated: true,
  };
}
