-- ==============================================================================
-- MANIFOLD — CAR VIDEO BLOG & 8-IMAGE VEHICLE UPLOAD MIGRATION
-- ==============================================================================
-- Reviewed against the existing MANIFOLD schema and records supplied for review.
-- Safe intent:
--   * Reuses public.car_media and public.car_images.
--   * Preserves existing vehicle/image/video records.
--   * Preserves existing timestamp triggers and existing indexes.
--   * Replaces only the six known car_media policies inspected for this migration.
--   * Expands car_images positions from 1-2 to 1-8.
--   * Does not delete image rows or add a race-prone image-count trigger.
--
-- IMPORTANT:
--   * Run in Supabase SQL Editor during a quiet period.
--   * Take a database backup first.
--   * This SQL does not deploy or verify the application code.
--   * Vimeo records must use media_type = 'external_video' because the existing
--     car_media_check constraint requires youtube_url for media_type='youtube_video'.
--   * The vehicle-images bucket remains PUBLIC. Public object URLs bypass Storage
--     SELECT RLS; do not store sensitive/draft images there expecting RLS privacy.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. EXTEND public.car_media FOR EDITORIAL VIDEO BLOG + MULTI-PROVIDER EMBEDS
-- ------------------------------------------------------------------------------

-- Add columns without defaults on fields that need legacy-data inference.
-- This prevents defaults such as 'youtube' or 'Car Review' from masking Vimeo
-- and existing video_type values during the backfill.
ALTER TABLE public.car_media
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS video_url TEXT,
  ADD COLUMN IF NOT EXISTS video_provider TEXT,
  ADD COLUMN IF NOT EXISTS embed_url TEXT,
  ADD COLUMN IF NOT EXISTS thumbnail_url TEXT,
  ADD COLUMN IF NOT EXISTS category TEXT,
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_by UUID;

-- Editorial videos are not attached to a vehicle.
ALTER TABLE public.car_media
  ALTER COLUMN car_id DROP NOT NULL;

-- The existing youtube_video_id and youtube_url columns are nullable in the
-- inspected schema. These guarded statements also support a schema where either
-- column is still NOT NULL.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'car_media'
      AND column_name = 'youtube_video_id'
      AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.car_media
      ALTER COLUMN youtube_video_id DROP NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'car_media'
      AND column_name = 'youtube_url'
      AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.car_media
      ALTER COLUMN youtube_url DROP NOT NULL;
  END IF;
END
$$;

-- Restrict provider values to the two supported providers.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_car_media_video_provider'
      AND conrelid = 'public.car_media'::regclass
  ) THEN
    ALTER TABLE public.car_media
      ADD CONSTRAINT chk_car_media_video_provider
      CHECK (
        video_provider IS NULL
        OR video_provider IN ('youtube', 'vimeo')
      );
  END IF;
END
$$;

-- Backfill new fields while correctly detecting legacy Vimeo URLs.
-- Explicitly stored provider values are retained unless the URL proves Vimeo.
UPDATE public.car_media AS cm
SET
  video_url = COALESCE(
    NULLIF(pg_catalog.btrim(cm.video_url), ''),
    NULLIF(pg_catalog.btrim(cm.youtube_url), '')
  ),
  video_provider = CASE
    WHEN COALESCE(cm.video_url, '') ~* 'vimeo\.com'
      OR COALESCE(cm.youtube_url, '') ~* 'vimeo\.com'
      THEN 'vimeo'
    WHEN pg_catalog.lower(pg_catalog.btrim(COALESCE(cm.video_provider, '')))
         IN ('youtube', 'vimeo')
      THEN pg_catalog.lower(pg_catalog.btrim(cm.video_provider))
    ELSE 'youtube'
  END,
  embed_url = COALESCE(
    NULLIF(pg_catalog.btrim(cm.embed_url), ''),
    CASE
      WHEN NULLIF(pg_catalog.btrim(cm.youtube_video_id), '') IS NOT NULL
        THEN 'https://www.youtube-nocookie.com/embed/'
             || pg_catalog.btrim(cm.youtube_video_id)
             || '?rel=0'
      ELSE NULL
    END
  ),
  thumbnail_url = COALESCE(
    NULLIF(pg_catalog.btrim(cm.thumbnail_url), ''),
    NULLIF(pg_catalog.btrim(cm.youtube_thumbnail_url), '')
  ),
  category = COALESCE(
    NULLIF(pg_catalog.btrim(cm.category), ''),
    CASE pg_catalog.lower(COALESCE(cm.video_type::TEXT, ''))
      WHEN 'car_walkaround' THEN 'Walkaround'
      WHEN 'buying_guide' THEN 'Buying Guide'
      WHEN 'car_hunt' THEN 'Car Hunt'
      WHEN 'market_insight' THEN 'Market Insight'
      WHEN 'car_review' THEN 'Car Review'
      WHEN 'other' THEN 'Other'
      ELSE 'Car Review'
    END
  ),
  published_at = COALESCE(
    cm.published_at,
    CASE
      WHEN pg_catalog.lower(pg_catalog.btrim(cm.status::TEXT)) = 'published'
        THEN COALESCE(cm.created_at, NOW())
      ELSE NULL
    END
  )
WHERE cm.video_url IS NULL
   OR cm.embed_url IS NULL
   OR cm.category IS NULL
   OR cm.published_at IS NULL
   OR cm.video_provider IS NULL;

-- Set defaults only after legacy rows have been inferred.
ALTER TABLE public.car_media
  ALTER COLUMN video_provider SET DEFAULT 'youtube',
  ALTER COLUMN category SET DEFAULT 'Car Review',
  ALTER COLUMN is_featured SET DEFAULT false;

-- Generate unique slugs for existing rows that do not yet have one.
DO $$
DECLARE
  v_row RECORD;
  v_base TEXT;
  v_candidate TEXT;
  v_suffix INTEGER;
  v_exists BOOLEAN;
BEGIN
  FOR v_row IN
    SELECT id::TEXT AS row_id, title
    FROM public.car_media
    WHERE slug IS NULL OR pg_catalog.btrim(slug) = ''
    ORDER BY created_at ASC NULLS LAST, id::TEXT ASC
  LOOP
    v_base := pg_catalog.btrim(
      pg_catalog.regexp_replace(
        pg_catalog.lower(COALESCE(v_row.title, 'video')),
        '[^a-z0-9]+',
        '-',
        'g'
      ),
      '-'
    );

    IF v_base = '' THEN
      v_base := 'video-' || pg_catalog.left(
        pg_catalog.regexp_replace(v_row.row_id, '[^a-zA-Z0-9]', '', 'g'),
        8
      );
    END IF;

    v_candidate := v_base;
    v_suffix := 1;

    LOOP
      SELECT EXISTS (
        SELECT 1
        FROM public.car_media AS other
        WHERE other.id::TEXT <> v_row.row_id
          AND pg_catalog.lower(COALESCE(other.slug, ''))
              = pg_catalog.lower(v_candidate)
      )
      INTO v_exists;

      EXIT WHEN NOT v_exists;

      v_suffix := v_suffix + 1;
      v_candidate := v_base || '-' || v_suffix::TEXT;
    END LOOP;

    UPDATE public.car_media
    SET slug = v_candidate
    WHERE id::TEXT = v_row.row_id;
  END LOOP;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_car_media_slug_unique
  ON public.car_media (pg_catalog.lower(slug))
  WHERE slug IS NOT NULL
    AND pg_catalog.btrim(slug) <> '';

CREATE INDEX IF NOT EXISTS idx_car_media_blog_published
  ON public.car_media (status, published_at DESC NULLS LAST, created_at DESC)
  WHERE car_id IS NULL;

-- Reconcile only the six existing policy names that were inspected.
-- Do not drop unrelated policies on this table.
ALTER TABLE public.car_media ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read car media" ON public.car_media;
DROP POLICY IF EXISTS "Dealers view own car media" ON public.car_media;
DROP POLICY IF EXISTS "Dealers insert own car media" ON public.car_media;
DROP POLICY IF EXISTS "Dealers update own car media" ON public.car_media;
DROP POLICY IF EXISTS "Dealers delete own car media" ON public.car_media;
DROP POLICY IF EXISTS "Admins full access car media" ON public.car_media;

CREATE POLICY "Public read car media"
  ON public.car_media
  FOR SELECT
  TO anon, authenticated
  USING (
    pg_catalog.lower(pg_catalog.btrim(status::TEXT)) = 'published'
    AND (
      car_id IS NULL
      OR public.is_car_published(car_id::TEXT)
    )
  );

CREATE POLICY "Dealers view own car media"
  ON public.car_media
  FOR SELECT
  TO authenticated
  USING (
    public.current_dealer_id() IS NOT NULL
    AND car_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.cars AS c
      WHERE c.id::TEXT = car_media.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );

CREATE POLICY "Dealers insert own car media"
  ON public.car_media
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_dealer_id() IS NOT NULL
    AND car_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.cars AS c
      WHERE c.id::TEXT = car_media.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );

CREATE POLICY "Dealers update own car media"
  ON public.car_media
  FOR UPDATE
  TO authenticated
  USING (
    public.current_dealer_id() IS NOT NULL
    AND car_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.cars AS c
      WHERE c.id::TEXT = car_media.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  )
  WITH CHECK (
    public.current_dealer_id() IS NOT NULL
    AND car_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.cars AS c
      WHERE c.id::TEXT = car_media.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );

CREATE POLICY "Dealers delete own car media"
  ON public.car_media
  FOR DELETE
  TO authenticated
  USING (
    public.current_dealer_id() IS NOT NULL
    AND car_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.cars AS c
      WHERE c.id::TEXT = car_media.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );

CREATE POLICY "Admins full access car media"
  ON public.car_media
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- ------------------------------------------------------------------------------
-- 2. EXTEND public.car_images FOR UP TO 8 ORDERED IMAGES PER VEHICLE
-- ------------------------------------------------------------------------------

ALTER TABLE public.car_images
  ADD COLUMN IF NOT EXISTS storage_path TEXT;

-- The existing table already has position and is_primary. Do not redefine them.

-- Backfill legacy gallery columns only where that slot is not already present.
-- The existing car_images.id is UUID, so use gen_random_uuid().
INSERT INTO public.car_images
  (id, car_id, image_url, position, is_primary)
SELECT
  gen_random_uuid(),
  c.id,
  pg_catalog.btrim(c.gallery_image_1_url),
  1,
  true
FROM public.cars AS c
WHERE NULLIF(pg_catalog.btrim(COALESCE(c.gallery_image_1_url, '')), '') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.car_images AS ci
    WHERE ci.car_id = c.id
      AND ci.position = 1
  );

INSERT INTO public.car_images
  (id, car_id, image_url, position, is_primary)
SELECT
  gen_random_uuid(),
  c.id,
  pg_catalog.btrim(c.gallery_image_2_url),
  2,
  false
FROM public.cars AS c
WHERE NULLIF(pg_catalog.btrim(COALESCE(c.gallery_image_2_url, '')), '') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.car_images AS ci
    WHERE ci.car_id = c.id
      AND ci.position = 2
  );

-- The inspected table already has UNIQUE (car_id, position), so retain it.
-- Replace the old CHECK that allowed only positions 1 and 2 with positions 1-8.
-- Drop the earlier draft constraint name too, if a partial prior attempt created it.
ALTER TABLE public.car_images
  DROP CONSTRAINT IF EXISTS car_images_position_check;

ALTER TABLE public.car_images
  DROP CONSTRAINT IF EXISTS chk_car_images_position_1_8;

ALTER TABLE public.car_images
  ADD CONSTRAINT car_images_position_check
  CHECK (position BETWEEN 1 AND 8);

-- Do not delete image rows and do not add a COUNT(*) trigger.
-- UNIQUE (car_id, position) plus CHECK (position BETWEEN 1 AND 8) ensures
-- that no vehicle can have more than eight distinct image positions.
-- Preserve existing indexes and trg_car_images_updated_at.

-- ------------------------------------------------------------------------------
-- 3. ENFORCE WEBP-ONLY NEW UPLOADS IN 'vehicle-images' BUCKET
-- ------------------------------------------------------------------------------

-- Existing bucket was verified as public with a 100 KB limit.
-- Existing Storage policies are intentionally left unchanged.
-- This changes the bucket's accepted MIME type for NEW uploads to WebP only.
INSERT INTO storage.buckets
  (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'vehicle-images',
    'vehicle-images',
    true,
    102400,
    ARRAY['image/webp']
  )
ON CONFLICT (id) DO UPDATE
SET
  public = true,
  file_size_limit = 102400,
  allowed_mime_types = ARRAY['image/webp'];

NOTIFY pgrst, 'reload schema';

COMMIT;
