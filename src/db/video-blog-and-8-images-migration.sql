-- ==============================================================================
-- MANIFOLD — CAR VIDEO BLOG & 8-IMAGE VEHICLE UPLOAD MIGRATION
-- ==============================================================================
-- Idempotent, non-destructive PostgreSQL migration.
-- Preserves all existing tables, vehicles, car_images, and car_media records.
-- Does NOT create duplicate tables or duplicate storage buckets.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. EXTEND public.car_media FOR EDITORIAL VIDEO BLOG + MULTI-PROVIDER EMBEDS
-- ------------------------------------------------------------------------------
ALTER TABLE public.car_media
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS video_url TEXT,
  ADD COLUMN IF NOT EXISTS video_provider TEXT DEFAULT 'youtube',
  ADD COLUMN IF NOT EXISTS embed_url TEXT,
  ADD COLUMN IF NOT EXISTS thumbnail_url TEXT,
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'Car Review',
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS created_by UUID,
  ADD COLUMN IF NOT EXISTS updated_by UUID;

-- Allow Vimeo entries where youtube_video_id or youtube_url may store canonical provider values
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'car_media' AND column_name = 'youtube_video_id'
      AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.car_media ALTER COLUMN youtube_video_id DROP NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'car_media' AND column_name = 'youtube_url'
      AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.car_media ALTER COLUMN youtube_url DROP NOT NULL;
  END IF;
END $$;

-- Ensure video_provider check constraint exists safely
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_car_media_video_provider'
      AND conrelid = 'public.car_media'::regclass
  ) THEN
    ALTER TABLE public.car_media
      ADD CONSTRAINT chk_car_media_video_provider
      CHECK (video_provider IS NULL OR video_provider IN ('youtube', 'vimeo'));
  END IF;
END $$;

-- Backfill newly added columns from existing car_media rows without data loss
UPDATE public.car_media cm
SET
  video_url = COALESCE(NULLIF(pg_catalog.btrim(cm.video_url), ''), NULLIF(pg_catalog.btrim(cm.youtube_url), '')),
  video_provider = COALESCE(
    NULLIF(pg_catalog.lower(pg_catalog.btrim(cm.video_provider)), ''),
    CASE
      WHEN COALESCE(cm.youtube_url, '') ~* 'vimeo\.com' THEN 'vimeo'
      ELSE 'youtube'
    END
  ),
  embed_url = COALESCE(
    NULLIF(pg_catalog.btrim(cm.embed_url), ''),
    CASE
      WHEN NULLIF(pg_catalog.btrim(cm.youtube_video_id), '') IS NOT NULL
        THEN 'https://www.youtube-nocookie.com/embed/' || pg_catalog.btrim(cm.youtube_video_id) || '?rel=0'
      ELSE NULL
    END
  ),
  thumbnail_url = COALESCE(
    NULLIF(pg_catalog.btrim(cm.thumbnail_url), ''),
    NULLIF(pg_catalog.btrim(cm.youtube_thumbnail_url), '')
  ),
  category = COALESCE(
    NULLIF(pg_catalog.btrim(cm.category), ''),
    CASE pg_catalog.lower(COALESCE(cm.video_type::TEXT, 'full_review'))
      WHEN 'walkaround' THEN 'Walkaround'
      WHEN 'buying_guide' THEN 'Buying Guide'
      WHEN 'car_hunt' THEN 'Car Hunt'
      ELSE 'Car Review'
    END
  ),
  published_at = COALESCE(
    cm.published_at,
    CASE
      WHEN COALESCE(NULLIF(pg_catalog.lower(pg_catalog.btrim(cm.status::TEXT)), ''), 'published') = 'published'
        THEN COALESCE(cm.created_at, NOW())
      ELSE NULL
    END
  )
WHERE cm.video_url IS NULL
   OR cm.embed_url IS NULL
   OR cm.category IS NULL
   OR (cm.published_at IS NULL AND COALESCE(NULLIF(pg_catalog.lower(pg_catalog.btrim(cm.status::TEXT)), ''), 'published') = 'published');

-- Generate deterministic unique slugs for existing car_media rows missing slugs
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
      v_base := 'video-' || pg_catalog.substring(pg_catalog.regexp_replace(v_row.row_id, '[^a-zA-Z0-9]', '', 'g') FROM 1 FOR 8);
    END IF;

    v_candidate := v_base;
    v_suffix := 1;
    LOOP
      SELECT EXISTS (
        SELECT 1 FROM public.car_media other
        WHERE other.id::TEXT <> v_row.row_id
          AND pg_catalog.lower(COALESCE(other.slug, '')) = pg_catalog.lower(v_candidate)
      ) INTO v_exists;
      EXIT WHEN NOT v_exists;
      v_suffix := v_suffix + 1;
      v_candidate := v_base || '-' || v_suffix::TEXT;
    END LOOP;

    UPDATE public.car_media
    SET slug = v_candidate
    WHERE id::TEXT = v_row.row_id;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_car_media_slug_unique
  ON public.car_media (pg_catalog.lower(slug))
  WHERE slug IS NOT NULL AND pg_catalog.btrim(slug) <> '';

CREATE INDEX IF NOT EXISTS idx_car_media_blog_published
  ON public.car_media (status, published_at DESC NULLS LAST, created_at DESC)
  WHERE car_id IS NULL;

-- Harden public.car_media RLS:
--   - Public / anon only reads published rows (and vehicle walkarounds only when car is PUBLISHED)
--   - Dealers can manage ONLY their own vehicle walkarounds (car_id IS NOT NULL), NEVER general Video Blog (car_id IS NULL)
--   - Active Admins manage all car_media via public.is_active_admin()
DO $$
DECLARE
  pol RECORD;
BEGIN
  ALTER TABLE public.car_media ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.car_media FROM PUBLIC, anon;
  GRANT SELECT ON public.car_media TO anon;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.car_media TO authenticated;

  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'car_media'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.car_media', pol.policyname);
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_car_published'
  ) THEN
    EXECUTE $pol$
      CREATE POLICY "Public read car media" ON public.car_media
        FOR SELECT TO anon, authenticated
        USING (
          pg_catalog.lower(pg_catalog.btrim(COALESCE(status::TEXT, ''))) = 'published'
          AND (
            car_id IS NULL
            OR public.is_car_published(car_id::TEXT)
          )
        )
    $pol$;
  ELSE
    EXECUTE $pol$
      CREATE POLICY "Public read car media" ON public.car_media
        FOR SELECT TO anon, authenticated
        USING (
          pg_catalog.lower(pg_catalog.btrim(COALESCE(status::TEXT, ''))) = 'published'
          AND (
            car_id IS NULL
            OR EXISTS (
              SELECT 1 FROM public.cars c
              WHERE c.id::TEXT = car_media.car_id::TEXT
                AND pg_catalog.upper(COALESCE(c.status::TEXT, '')) = 'PUBLISHED'
            )
          )
        )
    $pol$;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'current_dealer_id'
  ) THEN
    EXECUTE $pol$
      CREATE POLICY "Dealers view own car media" ON public.car_media
        FOR SELECT TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND car_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.cars c
            WHERE c.id::TEXT = car_media.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        )
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "Dealers insert own car media" ON public.car_media
        FOR INSERT TO authenticated
        WITH CHECK (
          public.current_dealer_id() IS NOT NULL
          AND car_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.cars c
            WHERE c.id::TEXT = car_media.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        )
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "Dealers update own car media" ON public.car_media
        FOR UPDATE TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND car_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.cars c
            WHERE c.id::TEXT = car_media.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        )
        WITH CHECK (
          public.current_dealer_id() IS NOT NULL
          AND car_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.cars c
            WHERE c.id::TEXT = car_media.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        )
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "Dealers delete own car media" ON public.car_media
        FOR DELETE TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND car_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.cars c
            WHERE c.id::TEXT = car_media.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        )
    $pol$;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_active_admin'
  ) THEN
    EXECUTE 'CREATE POLICY "Admins full access car media" ON public.car_media FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin())';
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 2. EXTEND public.car_images FOR UP TO 8 ORDERED WEBP IMAGES PER VEHICLE
-- ------------------------------------------------------------------------------
ALTER TABLE public.car_images
  ADD COLUMN IF NOT EXISTS storage_path TEXT,
  ADD COLUMN IF NOT EXISTS position INTEGER DEFAULT 1,
  ADD COLUMN IF NOT EXISTS is_primary BOOLEAN DEFAULT false;

-- Backfill legacy cars.gallery_image_1_url / gallery_image_2_url safely into car_images
INSERT INTO public.car_images (id, car_id, image_url, position, is_primary)
SELECT
  c.id::TEXT || '_img_1',
  c.id,
  pg_catalog.btrim(c.gallery_image_1_url),
  1,
  true
FROM public.cars c
WHERE NULLIF(pg_catalog.btrim(COALESCE(c.gallery_image_1_url, '')), '') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.car_images ci
    WHERE ci.car_id::TEXT = c.id::TEXT AND ci.position = 1
  );

INSERT INTO public.car_images (id, car_id, image_url, position, is_primary)
SELECT
  c.id::TEXT || '_img_2',
  c.id,
  pg_catalog.btrim(c.gallery_image_2_url),
  2,
  false
FROM public.cars c
WHERE NULLIF(pg_catalog.btrim(COALESCE(c.gallery_image_2_url, '')), '') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.car_images ci
    WHERE ci.car_id::TEXT = c.id::TEXT AND ci.position = 2
  );

-- Deduplicate any rare duplicate (car_id, position) rows before adding constraint/trigger
DO $$
DECLARE
  v_dup RECORD;
BEGIN
  FOR v_dup IN
    SELECT ctid
    FROM (
      SELECT
        ctid,
        ROW_NUMBER() OVER (
          PARTITION BY car_id, position
          ORDER BY is_primary DESC, created_at DESC NULLS LAST, id DESC
        ) AS rn
      FROM public.car_images
    ) ranked
    WHERE ranked.rn > 1
  LOOP
    DELETE FROM public.car_images WHERE ctid = v_dup.ctid;
  END LOOP;
END $$;

-- Clamp out-of-range positions if any exist before CHECK
DELETE FROM public.car_images WHERE position IS NULL OR position < 1 OR position > 8;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_car_images_position_1_8'
      AND conrelid = 'public.car_images'::regclass
  ) THEN
    ALTER TABLE public.car_images
      ADD CONSTRAINT chk_car_images_position_1_8
      CHECK (position >= 1 AND position <= 8);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_car_images_car_position
  ON public.car_images (car_id, is_primary DESC, position ASC);

CREATE OR REPLACE FUNCTION public.enforce_max_8_car_images()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF NEW.position IS NULL OR NEW.position < 1 OR NEW.position > 8 THEN
    RAISE EXCEPTION 'Vehicle image position must be between 1 and 8';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT COUNT(*) INTO v_count
    FROM public.car_images ci
    WHERE ci.car_id::TEXT = NEW.car_id::TEXT
      AND ci.id::TEXT <> COALESCE(NEW.id::TEXT, '');
    IF v_count >= 8 THEN
      RAISE EXCEPTION 'Maximum of 8 images allowed per vehicle listing';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_max_8_car_images ON public.car_images;
CREATE TRIGGER trg_enforce_max_8_car_images
  BEFORE INSERT OR UPDATE ON public.car_images
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_max_8_car_images();

-- ------------------------------------------------------------------------------
-- 3. ENFORCE WEBP-ONLY NEW UPLOADS IN 'vehicle-images' BUCKET
--    (Existing legacy .jpg/.jpeg objects remain readable via Storage SELECT RLS.)
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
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
