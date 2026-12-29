import { supabase } from '../lib/supabase';

export type GalleryCategory =
  | 'Church & Sanctuary'
  | 'Feasts & Liturgies'
  | 'Parish Life & Youth';

export const GALLERY_CATEGORIES: readonly GalleryCategory[] = [
  'Church & Sanctuary',
  'Feasts & Liturgies',
  'Parish Life & Youth',
] as const;

export interface GalleryPhotoRecord {
  id: string;
  title: string;
  caption: string;
  category: GalleryCategory;
  date_label: string | null;
  public_url: string;
  width: number | null;
  height: number | null;
  size_bytes: number;
  sort_order: number;
  created_at: string;
}

export interface GalleryAdminState {
  r2Configured: boolean;
  maxPhotos: number;
  photos: GalleryPhotoRecord[];
  hiddenStaticIds: string[];
}

export const STARTER_WEBSITE_PHOTOS: ReadonlyArray<{ id: string; title: string; category: GalleryCategory }> = [
  { id: 'madbaha-sanctuary', title: 'The Madbaha (Main Sanctuary & Altar)', category: 'Church & Sanctuary' },
  { id: 'marian-grotto', title: "Our Lady's Marian Grotto", category: 'Church & Sanctuary' },
  { id: 'church-campus-exterior', title: "St. Mary's Church Campus & Sacred Heart Shrine", category: 'Church & Sanctuary' },
  { id: 'feast-procession', title: 'Parish Feast (Thirunnal) Procession', category: 'Feasts & Liturgies' },
  { id: 'grotto-benediction', title: 'Solemn Eucharistic Benediction at the Grotto', category: 'Feasts & Liturgies' },
  { id: 'pesaha-washing-feet', title: 'Pesaha Thursday — Washing of the Feet', category: 'Feasts & Liturgies' },
  { id: 'way-of-the-cross', title: 'Outdoor Passion Friday Way of the Cross', category: 'Feasts & Liturgies' },
  { id: 'parish-children-ccd', title: 'Parish Children, Youth & CCD Family', category: 'Parish Life & Youth' },
  { id: 'campus-service-day', title: 'Parish Campus Stewardship & Service Day', category: 'Parish Life & Youth' },
  { id: 'pontifical-qurbana', title: 'Solemn Pontifical Holy Qurbana', category: 'Feasts & Liturgies' },
  { id: 'parish-feast-thirunnal', title: 'Annual Parish Feast (Thirunnal) Celebration', category: 'Feasts & Liturgies' },
];

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, '') ?? '';
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '';

async function getBearerHeader(): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error('Please sign in again to manage gallery photos.');
  }
  return `Bearer ${session.access_token}`;
}

export async function listAdminGalleryState(): Promise<GalleryAdminState> {
  const auth = await getBearerHeader();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/gallery-media`, {
    method: 'POST',
    headers: {
      Authorization: auth,
      apikey: SUPABASE_ANON_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action: 'list' }),
  });

  const payload = (await res.json()) as GalleryAdminState & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `Gallery request failed (HTTP ${res.status})`);
  }
  return payload;
}

export async function uploadGalleryPhoto(input: {
  file: File;
  width: number;
  height: number;
  title: string;
  caption: string;
  category: GalleryCategory;
  dateLabel?: string;
  safeEnvConfirmed: boolean;
}): Promise<GalleryPhotoRecord> {
  const auth = await getBearerHeader();
  const form = new FormData();
  form.append('photo', input.file);
  form.append('width', String(input.width));
  form.append('height', String(input.height));
  form.append('title', input.title.trim());
  form.append('caption', input.caption.trim());
  form.append('category', input.category);
  if (input.dateLabel?.trim()) {
    form.append('dateLabel', input.dateLabel.trim());
  }
  form.append('safeEnvConfirmed', String(Boolean(input.safeEnvConfirmed)));

  const res = await fetch(`${SUPABASE_URL}/functions/v1/gallery-media`, {
    method: 'POST',
    headers: {
      Authorization: auth,
      apikey: SUPABASE_ANON_KEY,
    },
    body: form,
  });

  const payload = (await res.json()) as { photo?: GalleryPhotoRecord; error?: string };
  if (!res.ok || !payload.photo) {
    throw new Error(payload.error || `Upload failed (HTTP ${res.status})`);
  }
  return payload.photo;
}

export async function deleteGalleryPhoto(id: string): Promise<void> {
  const auth = await getBearerHeader();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/gallery-media`, {
    method: 'POST',
    headers: {
      Authorization: auth,
      apikey: SUPABASE_ANON_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action: 'delete', id }),
  });
  const payload = (await res.json()) as { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `Delete failed (HTTP ${res.status})`);
  }
}

export async function toggleStarterGalleryPhotoVisibility(
  photoId: string,
  hide: boolean
): Promise<void> {
  const auth = await getBearerHeader();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/gallery-media`, {
    method: 'POST',
    headers: {
      Authorization: auth,
      apikey: SUPABASE_ANON_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action: 'toggle_static_visibility', photoId, hide }),
  });
  const payload = (await res.json()) as { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `Update failed (HTTP ${res.status})`);
  }
}
