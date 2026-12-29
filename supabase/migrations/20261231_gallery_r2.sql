-- ============================================================================
-- Migration: 20261231_gallery_r2.sql
-- Parish Website Photo Gallery Manager (Cloudflare R2 + Tiny Supabase Metadata)
--
-- Architecture (Purple Team Approved):
--   - Image bytes live in Cloudflare R2 ($0 unlimited egress; protects Supabase
--     5 GB/mo Free Tier egress shared with the Parish App API).
--   - Supabase stores only tiny metadata rows (max 40 active photos) + optional
--     hidden starter photo IDs so Vicar / Trustees can add, remove, or hide
--     photos from the Parish App without touching code or DB.
--   - All writes go through the `gallery-media` Edge Function (Vicar/Trustee
--     RBAC, magic-byte validation, 100% EXIF-stripped WebP <= 512 KB, mandatory
--     Safe Environment consent check, atomic R2 + DB cleanup).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.parish_gallery_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 140 AND title !~ '[<>]'),
  caption TEXT NOT NULL CHECK (char_length(trim(caption)) BETWEEN 2 AND 400 AND caption !~ '[<>]'),
  category TEXT NOT NULL CHECK (category IN ('Church & Sanctuary', 'Feasts & Liturgies', 'Parish Life & Youth')),
  date_label TEXT CHECK (date_label IS NULL OR (char_length(trim(date_label)) <= 60 AND date_label !~ '[<>]')),
  storage_key TEXT NOT NULL UNIQUE,
  public_url TEXT NOT NULL CHECK (public_url LIKE 'https://%'),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/webp', 'image/jpeg', 'image/png')),
  width INT CHECK (width IS NULL OR (width BETWEEN 100 AND 4000)),
  height INT CHECK (height IS NULL OR (height BETWEEN 100 AND 4000)),
  size_bytes INT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 524288),
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  safe_env_confirmed BOOLEAN NOT NULL CHECK (safe_env_confirmed = true),
  confirmed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_parish_gallery_active_order
  ON public.parish_gallery_photos (is_active, sort_order ASC, created_at DESC);

ALTER TABLE public.parish_gallery_photos ENABLE ROW LEVEL SECURITY;

-- Public read of active rows; direct client mutations blocked (must go through `gallery-media` Edge Function)
DROP POLICY IF EXISTS "Public read active gallery photos" ON public.parish_gallery_photos;
CREATE POLICY "Public read active gallery photos"
  ON public.parish_gallery_photos FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.is_vicar_or_trustee());

DROP TRIGGER IF EXISTS trg_audit_parish_gallery_photos ON public.parish_gallery_photos;
CREATE TRIGGER trg_audit_parish_gallery_photos
  AFTER INSERT OR UPDATE OR DELETE ON public.parish_gallery_photos
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_mutation();

-- Least-privilege public view consumed by stmarysyroclt.org (omits internal UUIDs & storage keys)
CREATE OR REPLACE VIEW public.public_website_gallery
WITH (security_invoker = true) AS
SELECT
  id,
  title,
  caption,
  category,
  date_label,
  public_url,
  width,
  height,
  sort_order,
  created_at
FROM public.parish_gallery_photos
WHERE is_active = true
ORDER BY sort_order ASC, created_at DESC;

GRANT SELECT ON public.public_website_gallery TO anon, authenticated;

-- Optional hide/restore list for the built-in static starter photos on the website
CREATE TABLE IF NOT EXISTS public.parish_gallery_hidden_static (
  photo_id TEXT PRIMARY KEY CHECK (photo_id ~ '^[a-z0-9-]{2,80}$'),
  hidden_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  hidden_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.parish_gallery_hidden_static ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read hidden static gallery ids" ON public.parish_gallery_hidden_static;
CREATE POLICY "Public read hidden static gallery ids"
  ON public.parish_gallery_hidden_static FOR SELECT
  TO anon, authenticated
  USING (true);

DROP TRIGGER IF EXISTS trg_audit_parish_gallery_hidden_static ON public.parish_gallery_hidden_static;
CREATE TRIGGER trg_audit_parish_gallery_hidden_static
  AFTER INSERT OR DELETE ON public.parish_gallery_hidden_static
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_mutation();
