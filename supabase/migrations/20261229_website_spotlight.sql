-- ============================================================================
-- Migration: Time-Bounded Website Spotlight Notices & Posters (stmarysyroclt.org)
-- Allows Vicar / Trustees to opt-in a Special Notice (text ticker and/or poster)
-- to appear automatically on the official parish website and auto-disappear
-- server-side the exact minute `website_expires_at` passes.
-- ============================================================================

ALTER TABLE public.special_notices
  ADD COLUMN IF NOT EXISTS show_on_website BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS website_display_mode TEXT NOT NULL DEFAULT 'banner_and_poster'
    CHECK (website_display_mode IN ('ticker_only', 'poster_spotlight', 'banner_and_poster')),
  ADD COLUMN IF NOT EXISTS website_ticker_text TEXT,
  ADD COLUMN IF NOT EXISTS website_starts_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS website_expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_special_notices_website_active
  ON public.special_notices (show_on_website, website_expires_at DESC)
  WHERE status = 'published' AND show_on_website = TRUE;

-- Least-privilege public read-only view consumed by https://stmarysyroclt.org/
-- Enforces server-side expiry using Postgres `now()` so expired posters/tickers
-- disappear immediately regardless of visitor device clock or browser cache.
CREATE OR REPLACE VIEW public.public_website_notices AS
SELECT
  id,
  title,
  category_badge,
  summary_preview,
  description,
  event_date_label,
  location_label,
  maps_url,
  web_url,
  web_link_label,
  flyer_url,
  flyer_mime_type,
  is_pinned,
  website_display_mode,
  COALESCE(NULLIF(BTRIM(website_ticker_text), ''), summary_preview, title) AS ticker_text,
  website_starts_at,
  website_expires_at,
  published_at
FROM public.special_notices
WHERE status = 'published'
  AND show_on_website = TRUE
  AND (scheduled_publish_at IS NULL OR scheduled_publish_at <= now())
  AND (website_starts_at IS NULL OR website_starts_at <= now())
  AND website_expires_at IS NOT NULL
  AND now() < website_expires_at
ORDER BY is_pinned DESC, website_expires_at ASC, published_at DESC;

GRANT SELECT ON public.public_website_notices TO anon, authenticated;
