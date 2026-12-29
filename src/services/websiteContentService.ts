import { sanitizePlainText } from '../lib/sanitize';
import { supabase } from '../lib/supabase';

export type WebsiteSlotKey =
  | 'hero.welcome_line'
  | 'hero.sunday_note'
  | 'hero.weekday_note'
  | 'contact.office_hours'
  | 'contact.pastoral_note'
  | 'about.vicar_message'
  | 'worship.visiting_priest_note';

export interface WebsiteSlotDefinition {
  key: WebsiteSlotKey;
  label: string;
  locationHint: string;
  defaultPreview: string;
  maxLength: number;
}

export interface SiteContentOverrideRow {
  slot_key: WebsiteSlotKey;
  value_text: string;
  previous_value: string | null;
  version: number;
  updated_at: string;
}

/**
 * Whitelisted plain-text slots editable by Vicar / Trustees without touching code or DB.
 * Giving / payment destinations are intentionally excluded (Git-pinned for fraud protection).
 */
export const WEBSITE_CONTENT_SLOTS: readonly WebsiteSlotDefinition[] = [
  {
    key: 'hero.welcome_line',
    label: 'Homepage Welcome Subtitle',
    locationHint: 'Homepage hero section',
    defaultPreview:
      'A welcoming East Syriac Catholic parish family in Charlotte rooted in the apostolic heritage of St. Thomas.',
    maxLength: 260,
  },
  {
    key: 'hero.sunday_note',
    label: 'Sunday Qurbana Quick Note',
    locationHint: 'Homepage & Worship schedule note',
    defaultPreview: 'Malayalam at 8:00 AM; 10:30 AM Malayalam (English on 1st & 3rd Sundays).',
    maxLength: 240,
  },
  {
    key: 'hero.weekday_note',
    label: 'Weekday & Saturday Liturgy Note',
    locationHint: 'Homepage & Worship schedule note',
    defaultPreview: 'Tue–Fri 7:00 PM Qurbana & Devotions; Saturday 10:00 AM Qurbana & Mother Mary Novena.',
    maxLength: 240,
  },
  {
    key: 'contact.office_hours',
    label: 'Parish Office & Pastoral Hours',
    locationHint: 'Contact & Visit pages',
    defaultPreview: 'Tuesday – Friday before and after 7:00 PM Holy Qurbana, or by appointment.',
    maxLength: 300,
  },
  {
    key: 'contact.pastoral_note',
    label: 'Confession & Sick-Call Guidance',
    locationHint: 'Contact & Worship pages',
    defaultPreview:
      'Confession is available before Holy Qurbana or by appointment. For urgent hospital or sick visits, please contact the Parish Vicar.',
    maxLength: 400,
  },
  {
    key: 'about.vicar_message',
    label: 'Vicar Welcome Message',
    locationHint: 'About page (Vicar section)',
    defaultPreview:
      'Welcome to St. Mary’s Syro-Malabar Catholic Church in Charlotte. We pray that you and your family feel truly at home in our liturgical life and parish fellowship.',
    maxLength: 550,
  },
  {
    key: 'worship.visiting_priest_note',
    label: 'Visiting & Local Guest Priest Note',
    locationHint: 'Visiting Priests & Worship page',
    defaultPreview:
      'Visiting Syro-Malabar priests and local English-speaking Catholic priests assisting with Qurbana or confessions are warmly welcomed. Please reach out to the Vicar ahead of time.',
    maxLength: 450,
  },
] as const;

export function sanitizeWebsiteOverrideText(raw: string, maxLength = 600): string {
  return sanitizePlainText(raw).replace(/[<>]/g, '').trim().slice(0, maxLength);
}

export async function fetchSiteContentOverrides(): Promise<
  Partial<Record<WebsiteSlotKey, SiteContentOverrideRow>>
> {
  if (!supabase) return {};
  const { data, error } = await supabase
    .from('site_content_overrides')
    .select('slot_key, value_text, previous_value, version, updated_at');

  if (error) {
    throw new Error(error.message);
  }

  const map: Partial<Record<WebsiteSlotKey, SiteContentOverrideRow>> = {};
  for (const row of (data ?? []) as SiteContentOverrideRow[]) {
    map[row.slot_key] = row;
  }
  return map;
}

export async function saveSiteContentOverride(
  slotKey: WebsiteSlotKey,
  rawText: string,
  maxLength = 600
): Promise<SiteContentOverrideRow> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const clean = sanitizeWebsiteOverrideText(rawText, maxLength);
  if (!clean) {
    throw new Error('Text cannot be empty. Use Reset / Undo to restore the default text.');
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data, error } = await supabase
    .from('site_content_overrides')
    .upsert(
      {
        slot_key: slotKey,
        value_text: clean,
        updated_by: user?.id ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'slot_key' }
    )
    .select('slot_key, value_text, previous_value, version, updated_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Unable to save website correction.');
  }
  return data as SiteContentOverrideRow;
}

export async function revertSiteContentOverride(slotKey: WebsiteSlotKey): Promise<string | null> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('revert_site_content_override', {
    p_slot_key: slotKey,
  });
  if (error) {
    throw new Error(error.message);
  }
  return typeof data === 'string' ? data : null;
}
