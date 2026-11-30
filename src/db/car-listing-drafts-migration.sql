-- ==============================================================================
-- MANIFOLD — Persistent Car Listing Drafts & Autosave Migration (Idempotent)
-- ==============================================================================
-- Purpose:
--   Eliminates dealer car-listing data loss across browser tab switches, page
--   reloads, and browser close/reopen by persisting form drafts per authenticated
--   user & stable draft_id UUID in PostgreSQL with strict owner-only RLS.
--
-- Security Model:
--   - RLS ENABLED + FORCED on public.car_listing_drafts
--   - REVOKE ALL FROM PUBLIC, anon
--   - Authenticated dealers can ONLY read/insert/update/delete rows where
--     user_id = auth.uid() (and, if dealer_id is set, dealer_id = current_dealer_id())
--   - Active admins have read-only oversight via public.is_active_admin()
--   - Never stores raw File objects, blobs, or base64 image payloads; only URLs
--     and sanitized form JSONB state.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.car_listing_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dealer_id TEXT NULL,
  source_car_id TEXT NULL,
  current_step INTEGER NOT NULL DEFAULT 1 CHECK (current_step BETWEEN 1 AND 6),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'published')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT car_listing_drafts_user_draft_unique UNIQUE (user_id, draft_id)
);

ALTER TABLE public.car_listing_drafts
  ADD COLUMN IF NOT EXISTS draft_id UUID,
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS dealer_id TEXT,
  ADD COLUMN IF NOT EXISTS source_car_id TEXT,
  ADD COLUMN IF NOT EXISTS current_step INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'car_listing_drafts'
      AND c.conname = 'car_listing_drafts_user_draft_unique'
  ) THEN
    ALTER TABLE public.car_listing_drafts
      ADD CONSTRAINT car_listing_drafts_user_draft_unique UNIQUE (user_id, draft_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_car_listing_drafts_lookup
  ON public.car_listing_drafts (user_id, source_car_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_car_listing_drafts_dealer_id
  ON public.car_listing_drafts (dealer_id);

-- Automatic updated_at maintenance trigger (safe fixed search_path)
CREATE OR REPLACE FUNCTION public.touch_car_listing_drafts_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_car_listing_drafts_updated_at ON public.car_listing_drafts;
CREATE TRIGGER trg_touch_car_listing_drafts_updated_at
  BEFORE UPDATE ON public.car_listing_drafts
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_car_listing_drafts_updated_at();

-- Strict least-privilege RLS
ALTER TABLE public.car_listing_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.car_listing_drafts FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.car_listing_drafts FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.car_listing_drafts TO authenticated;
GRANT ALL ON public.car_listing_drafts TO service_role;

DO $$
DECLARE
  v_pol RECORD;
BEGIN
  FOR v_pol IN
    SELECT p.policyname
    FROM pg_policies p
    WHERE p.schemaname = 'public'
      AND p.tablename = 'car_listing_drafts'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.car_listing_drafts', v_pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "Dealers read own listing drafts" ON public.car_listing_drafts
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    AND (
      dealer_id IS NULL
      OR (
        pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL
        AND public.current_dealer_id() IS NOT NULL
        AND dealer_id::TEXT = public.current_dealer_id()::TEXT
      )
    )
  );

CREATE POLICY "Dealers insert own listing drafts" ON public.car_listing_drafts
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (
      dealer_id IS NULL
      OR (
        pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL
        AND public.current_dealer_id() IS NOT NULL
        AND dealer_id::TEXT = public.current_dealer_id()::TEXT
      )
    )
  );

CREATE POLICY "Dealers update own listing drafts" ON public.car_listing_drafts
  FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND (
      dealer_id IS NULL
      OR (
        pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL
        AND public.current_dealer_id() IS NOT NULL
        AND dealer_id::TEXT = public.current_dealer_id()::TEXT
      )
    )
  )
  WITH CHECK (
    user_id = auth.uid()
    AND (
      dealer_id IS NULL
      OR (
        pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL
        AND public.current_dealer_id() IS NOT NULL
        AND dealer_id::TEXT = public.current_dealer_id()::TEXT
      )
    )
  );

CREATE POLICY "Dealers delete own listing drafts" ON public.car_listing_drafts
  FOR DELETE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND (
      dealer_id IS NULL
      OR (
        pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL
        AND public.current_dealer_id() IS NOT NULL
        AND dealer_id::TEXT = public.current_dealer_id()::TEXT
      )
    )
  );

DO $$
BEGIN
  IF pg_catalog.to_regproc('public.is_active_admin()') IS NOT NULL THEN
    CREATE POLICY "Admins read listing drafts" ON public.car_listing_drafts
      FOR SELECT
      TO authenticated
      USING (public.is_active_admin());
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
