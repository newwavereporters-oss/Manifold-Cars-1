-- ==============================================================================
-- MANIFOLD — Phase 2A Database Security Hardening Migration (Idempotent)
-- ==============================================================================
-- Scope (Database Security Only):
--   1. Reconcile & harden public.is_active_admin(), public.is_admin(), & admin_users
--      - Links unlinked admin_users.user_id from auth.users by email during
--        migration and logs a WARNING for any remaining unlinked rows so they
--        can be manually reconciled.
--      - Enforces STRICT UUID-only authorization (au.user_id = auth.uid()) with
--        ZERO email-based authorization fallback.
--      - Enforces active status AND explicit role IN
--        ('admin', 'super_admin', 'superadmin', 'administrator')
--        (denies 'editor' and 'inspector' admin escalation).
--      - Fixed search_path = '' and REVOKE ALL FROM PUBLIC, anon.
--   2. Lock down dealer PII (phone, email, address, contact_name, CAC) on
--      public.dealers while preserving public marketplace directories via a
--      read-only non-PII public.public_dealers view.
--   3. Enable RLS (+ FORCE RLS on internal/private tables) and enforce
--      least-privilege policies + table grants on unprotected tables:
--      profiles, vehicle_verifications, vehicle_inspections, viewings,
--      favorites, saved_searches, audit_logs (immutable via trigger).
--   4. Dynamically drop ALL legacy policies on public.cars, reconcile strict
--      least-privilege policies, and prevent dealers from modifying admin-
--      controlled vehicle fields (is_verified, is_featured, inspection_score,
--      verified_by, verified_date, views_count, dealer_id) via trigger + RLS.
--   5. Dynamically drop ALL legacy policies on public.car_media, public.car_images,
--      and vehicle-images Storage policies; establish full dealer-owned CRUD
--      policies and restrict public reads to PUBLISHED vehicles.
--
-- Non-destructive & Idempotent:
--   - Does NOT drop tables or delete existing business/inventory/user data.
--   - Uses pg_catalog.to_regclass(...) guards for schema resilience.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. RECONCILE & HARDEN public.is_active_admin(), public.is_admin(), & admin_users
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_has_email_col BOOLEAN := false;
  v_unlinked_rec RECORD;
  v_unlinked_count INTEGER := 0;
BEGIN
  IF pg_catalog.to_regclass('public.admin_users') IS NULL THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'admin_users'
      AND c.column_name = 'email'
  ) INTO v_has_email_col;

  IF v_has_email_col THEN
    -- Ensure matching public.profiles rows exist when admin_users.user_id references public.profiles(id)
    IF pg_catalog.to_regclass('public.profiles') IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns c
        WHERE c.table_schema = 'public' AND c.table_name = 'profiles' AND c.column_name = 'email'
      ) THEN
        INSERT INTO public.profiles (id, email)
        SELECT DISTINCT ON (u.id)
          u.id,
          COALESCE(u.email, '')
        FROM auth.users u
        JOIN public.admin_users au
          ON au.user_id IS NULL
         AND au.email IS NOT NULL
         AND u.email IS NOT NULL
         AND pg_catalog.lower(au.email) = pg_catalog.lower(u.email)
        ON CONFLICT (id) DO NOTHING;
      ELSE
        INSERT INTO public.profiles (id)
        SELECT DISTINCT ON (u.id)
          u.id
        FROM auth.users u
        JOIN public.admin_users au
          ON au.user_id IS NULL
         AND au.email IS NOT NULL
         AND u.email IS NOT NULL
         AND pg_catalog.lower(au.email) = pg_catalog.lower(u.email)
        ON CONFLICT (id) DO NOTHING;
      END IF;
    END IF;

    -- Link unlinked admin_users rows to their matching auth.users UUID safely
    IF EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'admin_users' AND c.column_name = 'updated_at'
    ) THEN
      UPDATE public.admin_users au
      SET user_id = u.id,
          updated_at = pg_catalog.now()
      FROM auth.users u
      WHERE au.user_id IS NULL
        AND au.email IS NOT NULL
        AND u.email IS NOT NULL
        AND pg_catalog.lower(au.email) = pg_catalog.lower(u.email);
    ELSE
      UPDATE public.admin_users au
      SET user_id = u.id
      FROM auth.users u
      WHERE au.user_id IS NULL
        AND au.email IS NOT NULL
        AND u.email IS NOT NULL
        AND pg_catalog.lower(au.email) = pg_catalog.lower(u.email);
    END IF;

    -- Report any remaining unlinked rows for manual reconciliation (no email fallback kept)
    FOR v_unlinked_rec IN
      SELECT au.id::TEXT AS admin_row_id, au.email, au.role::TEXT AS role, au.status::TEXT AS status
      FROM public.admin_users au
      WHERE au.user_id IS NULL
    LOOP
      v_unlinked_count := v_unlinked_count + 1;
      RAISE WARNING 'Phase 2A Reconciliation Required: admin_users row % (email=%, role=%, status=%) has user_id IS NULL and no matching auth.users record; UUID-only authorization will deny access until reconciled.',
        v_unlinked_rec.admin_row_id,
        COALESCE(v_unlinked_rec.email, '<null>'),
        COALESCE(v_unlinked_rec.role, '<null>'),
        COALESCE(v_unlinked_rec.status, '<null>');
    END LOOP;
  ELSE
    SELECT COUNT(*) INTO v_unlinked_count
    FROM public.admin_users au
    WHERE au.user_id IS NULL;

    IF v_unlinked_count > 0 THEN
      RAISE WARNING 'Phase 2A Reconciliation Required: % admin_users row(s) have user_id IS NULL and will be denied by UUID-only authorization.', v_unlinked_count;
    END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_matched BOOLEAN := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  IF pg_catalog.to_regclass('public.admin_users') IS NULL THEN
    RETURN false;
  END IF;

  -- Strict UUID-only authorization: active status + explicit admin role allowlist
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users au
    WHERE au.user_id = v_uid
      AND pg_catalog.lower(au.status::TEXT) = 'active'
      AND pg_catalog.lower(au.role::TEXT) IN ('admin', 'super_admin', 'superadmin', 'administrator')
  ) INTO v_matched;

  RETURN COALESCE(v_matched, false);
END;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_active_admin();
$$;

REVOKE ALL ON FUNCTION public.is_active_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

-- Ensure dealer helper functions exist with hardened search_path & least-privilege execute grants
-- (guards against partial prerequisite execution where helper creation was skipped).
-- CRITICAL: Preserve existing return type (UUID vs TEXT) of public.current_dealer_id() so
-- all existing RLS policies depending on current_dealer_id() remain intact without DROP FUNCTION.
DO $$
DECLARE
  v_existing_ret TEXT;
  v_col_type TEXT;
BEGIN
  SELECT pg_catalog.format_type(p.prorettype, NULL)
  INTO v_existing_ret
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'current_dealer_id'
    AND p.pronargs = 0
  LIMIT 1;

  IF v_existing_ret IS NULL AND pg_catalog.to_regclass('public.dealer_accounts') IS NOT NULL THEN
    SELECT c.data_type
    INTO v_col_type
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'dealer_accounts'
      AND c.column_name = 'dealer_id'
    LIMIT 1;
    v_existing_ret := CASE WHEN v_col_type = 'uuid' THEN 'uuid' ELSE 'text' END;
  END IF;

  IF v_existing_ret = 'uuid' THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.current_dealer_id()
      RETURNS uuid
      LANGUAGE plpgsql
      STABLE
      SECURITY DEFINER
      SET search_path = ''
      AS $body$
      BEGIN
        IF pg_catalog.to_regclass('public.dealer_accounts') IS NULL THEN
          RETURN NULL;
        END IF;
        RETURN (
          SELECT da.dealer_id::UUID
          FROM public.dealer_accounts da
          WHERE da.user_id = auth.uid()
            AND COALESCE(pg_catalog.lower(pg_catalog.to_jsonb(da)->>'account_status'), 'active') <> 'suspended'
          LIMIT 1
        );
      END;
      $body$;
    $fn$;
  ELSE
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.current_dealer_id()
      RETURNS text
      LANGUAGE plpgsql
      STABLE
      SECURITY DEFINER
      SET search_path = ''
      AS $body$
      BEGIN
        IF pg_catalog.to_regclass('public.dealer_accounts') IS NULL THEN
          RETURN NULL;
        END IF;
        RETURN (
          SELECT da.dealer_id::TEXT
          FROM public.dealer_accounts da
          WHERE da.user_id = auth.uid()
            AND COALESCE(pg_catalog.lower(pg_catalog.to_jsonb(da)->>'account_status'), 'active') <> 'suspended'
          LIMIT 1
        );
      END;
      $body$;
    $fn$;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.is_active_dealer()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF pg_catalog.to_regclass('public.dealer_accounts') IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.dealer_accounts da
    WHERE da.user_id = auth.uid()
      AND COALESCE(pg_catalog.lower(pg_catalog.to_jsonb(da)->>'account_status'), 'active') <> 'suspended'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.is_approved_dealer()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF pg_catalog.to_regclass('public.dealer_accounts') IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.dealer_accounts da
    LEFT JOIN public.dealers d ON d.id::TEXT = da.dealer_id::TEXT
    WHERE da.user_id = auth.uid()
      AND COALESCE(pg_catalog.lower(pg_catalog.to_jsonb(da)->>'account_status'), 'active') = 'active'
      AND COALESCE(
        (pg_catalog.to_jsonb(d)->>'is_verified')::BOOLEAN,
        (pg_catalog.to_jsonb(d)->>'verified_partner')::BOOLEAN,
        true
      ) = true
      AND COALESCE(
        NULLIF(pg_catalog.lower(pg_catalog.btrim(pg_catalog.to_jsonb(d)->>'dealer_status')), ''),
        NULLIF(pg_catalog.lower(pg_catalog.btrim(pg_catalog.to_jsonb(d)->>'status')), ''),
        'approved'
      ) = 'approved'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.current_dealer_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_dealer_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_active_dealer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_dealer() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_approved_dealer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_approved_dealer() TO authenticated, service_role;

DO $$
DECLARE
  v_pol RECORD;
BEGIN
  IF pg_catalog.to_regclass('public.admin_users') IS NULL THEN
    RETURN;
  END IF;

  -- Note: ENABLE (not FORCE) so SECURITY DEFINER public.is_active_admin() can evaluate safely
  -- across all table-owner privilege configurations while direct anon access is revoked.
  ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

  FOR v_pol IN
    SELECT p.policyname
    FROM pg_policies p
    WHERE p.schemaname = 'public'
      AND p.tablename = 'admin_users'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.admin_users', v_pol.policyname);
  END LOOP;

  REVOKE ALL ON public.admin_users FROM PUBLIC, anon;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_users TO authenticated;

  -- Strict UUID-only self-read authorization (no email fallback)
  CREATE POLICY "Self read admin authorization" ON public.admin_users
    FOR SELECT
    TO authenticated
    USING (user_id = auth.uid());

  CREATE POLICY "Admins manage admin users" ON public.admin_users
    FOR ALL
    TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin());
END $$;

-- ------------------------------------------------------------------------------
-- 2. LOCK DOWN DEALER PII ON public.dealers & EXPOSE SAFE public.public_dealers VIEW
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  IF pg_catalog.to_regclass('public.dealers') IS NULL THEN
    RETURN;
  END IF;

  -- Note: ENABLE (not FORCE) preserves owner-privileged SELECT through public.public_dealers view
  -- while direct anon access to public.dealers is completely revoked below.
  ALTER TABLE public.dealers ENABLE ROW LEVEL SECURITY;

  FOR v_pol IN
    SELECT p.policyname
    FROM pg_policies p
    WHERE p.schemaname = 'public'
      AND p.tablename = 'dealers'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.dealers', v_pol.policyname);
  END LOOP;

  -- Revoke ALL direct table privileges from anon/public (blocks PostgREST PII scraping)
  REVOKE ALL ON public.dealers FROM PUBLIC, anon;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.dealers TO authenticated;

  CREATE POLICY "Admins full access dealers" ON public.dealers
    FOR ALL
    TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin());

  IF pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL THEN
    CREATE POLICY "Dealers view own dealer row" ON public.dealers
      FOR SELECT
      TO authenticated
      USING (
        public.current_dealer_id() IS NOT NULL
        AND id::TEXT = public.current_dealer_id()::TEXT
      );
  END IF;
END $$;

-- Non-PII public directory view (runs with owner privileges, NEVER exposes
-- phone, email, address, contact_name, or cac_registration_number).
DO $$
BEGIN
  IF pg_catalog.to_regclass('public.dealers') IS NULL THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_views v
    WHERE v.schemaname = 'public'
      AND v.viewname = 'public_dealers'
  ) THEN
    DROP VIEW public.public_dealers;
  END IF;

  EXECUTE $view$
    CREATE VIEW public.public_dealers AS
    SELECT
      dealers.id,
      COALESCE(
        NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(dealers)->>'business_name'), ''),
        NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(dealers)->>'name'), ''),
        'MANIFOLD Partner Dealership'
      ) AS name,
      COALESCE(
        NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(dealers)->>'business_name'), ''),
        NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(dealers)->>'name'), ''),
        'MANIFOLD Partner Dealership'
      ) AS business_name,
      NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(dealers)->>'slug'), '') AS slug,
      COALESCE(NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(dealers)->>'city'), ''), 'Lagos') AS city,
      COALESCE(NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(dealers)->>'state'), ''), 'Lagos') AS state,
      COALESCE(
        (pg_catalog.to_jsonb(dealers)->>'is_verified')::BOOLEAN,
        (pg_catalog.to_jsonb(dealers)->>'verified_partner')::BOOLEAN,
        false
      ) AS is_verified,
      COALESCE(
        NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(dealers)->>'dealer_status'), ''),
        NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(dealers)->>'status'), ''),
        'approved'
      ) AS dealer_status,
      COALESCE((pg_catalog.to_jsonb(dealers)->>'joined_year')::INTEGER, 2024) AS joined_year,
      (pg_catalog.to_jsonb(dealers)->>'created_at')::TIMESTAMPTZ AS created_at
    FROM public.dealers
    WHERE COALESCE(
      NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(dealers)->>'dealer_status'), ''),
      NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(dealers)->>'status'), ''),
      'approved'
    ) NOT IN ('disapproved', 'suspended')
  $view$;

  REVOKE ALL ON public.public_dealers FROM PUBLIC;
  GRANT SELECT ON public.public_dealers TO anon, authenticated, service_role;
END $$;

-- ------------------------------------------------------------------------------
-- 3. ENABLE & FORCE RLS + LEAST-PRIVILEGE POLICIES ON UNPROTECTED TABLES
-- ------------------------------------------------------------------------------

-- 3A. public.profiles (strict user ownership + admin read/update/delete)
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  IF pg_catalog.to_regclass('public.profiles') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

  FOR v_pol IN
    SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles', v_pol.policyname);
  END LOOP;

  REVOKE ALL ON public.profiles FROM PUBLIC, anon;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;

  CREATE POLICY "Users read own profile" ON public.profiles
    FOR SELECT
    TO authenticated
    USING (id = auth.uid() OR public.is_active_admin());

  CREATE POLICY "Users insert own profile" ON public.profiles
    FOR INSERT
    TO authenticated
    WITH CHECK (id = auth.uid());

  CREATE POLICY "Users update own profile" ON public.profiles
    FOR UPDATE
    TO authenticated
    USING (id = auth.uid() OR public.is_active_admin())
    WITH CHECK (id = auth.uid() OR public.is_active_admin());

  CREATE POLICY "Admins delete profiles" ON public.profiles
    FOR DELETE
    TO authenticated
    USING (public.is_active_admin());
END $$;

-- 3B. public.vehicle_verifications (admin full access, dealers read own cars only)
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  IF pg_catalog.to_regclass('public.vehicle_verifications') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public.vehicle_verifications ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.vehicle_verifications FORCE ROW LEVEL SECURITY;

  FOR v_pol IN
    SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vehicle_verifications'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.vehicle_verifications', v_pol.policyname);
  END LOOP;

  REVOKE ALL ON public.vehicle_verifications FROM PUBLIC, anon;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.vehicle_verifications TO authenticated;

  CREATE POLICY "Admins full access vehicle verifications" ON public.vehicle_verifications
    FOR ALL
    TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin());

  IF pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns c
       WHERE c.table_schema = 'public' AND c.table_name = 'vehicle_verifications' AND c.column_name = 'car_id'
     ) THEN
    CREATE POLICY "Dealers read own vehicle verifications" ON public.vehicle_verifications
      FOR SELECT
      TO authenticated
      USING (
        public.current_dealer_id() IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.cars c
          WHERE c.id::TEXT = vehicle_verifications.car_id::TEXT
            AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
        )
      );
  END IF;
END $$;

-- 3C. public.vehicle_inspections (admin full access, dealers read own cars only)
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  IF pg_catalog.to_regclass('public.vehicle_inspections') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public.vehicle_inspections ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.vehicle_inspections FORCE ROW LEVEL SECURITY;

  FOR v_pol IN
    SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vehicle_inspections'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.vehicle_inspections', v_pol.policyname);
  END LOOP;

  REVOKE ALL ON public.vehicle_inspections FROM PUBLIC, anon;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.vehicle_inspections TO authenticated;

  CREATE POLICY "Admins full access vehicle inspections" ON public.vehicle_inspections
    FOR ALL
    TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin());

  IF pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns c
       WHERE c.table_schema = 'public' AND c.table_name = 'vehicle_inspections' AND c.column_name = 'car_id'
     ) THEN
    CREATE POLICY "Dealers read own vehicle inspections" ON public.vehicle_inspections
      FOR SELECT
      TO authenticated
      USING (
        public.current_dealer_id() IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.cars c
          WHERE c.id::TEXT = vehicle_inspections.car_id::TEXT
            AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
        )
      );
  END IF;
END $$;

-- 3D. public.viewings (admin full access, dealers read own car viewings)
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  IF pg_catalog.to_regclass('public.viewings') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public.viewings ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.viewings FORCE ROW LEVEL SECURITY;

  FOR v_pol IN
    SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'viewings'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.viewings', v_pol.policyname);
  END LOOP;

  REVOKE ALL ON public.viewings FROM PUBLIC, anon;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.viewings TO authenticated;

  CREATE POLICY "Admins full access viewings" ON public.viewings
    FOR ALL
    TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin());

  IF pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns c
       WHERE c.table_schema = 'public' AND c.table_name = 'viewings' AND c.column_name = 'car_id'
     ) THEN
    CREATE POLICY "Dealers view own car viewings" ON public.viewings
      FOR SELECT
      TO authenticated
      USING (
        public.current_dealer_id() IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.cars c
          WHERE c.id::TEXT = viewings.car_id::TEXT
            AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
        )
      );
  END IF;
END $$;

-- 3E. public.favorites (strict user ownership + admin read)
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  IF pg_catalog.to_regclass('public.favorites') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.favorites FORCE ROW LEVEL SECURITY;

  FOR v_pol IN
    SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'favorites'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.favorites', v_pol.policyname);
  END LOOP;

  REVOKE ALL ON public.favorites FROM PUBLIC, anon;
  GRANT SELECT, INSERT, DELETE ON public.favorites TO authenticated;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'favorites' AND c.column_name = 'user_id'
  ) THEN
    CREATE POLICY "Users manage own favorites" ON public.favorites
      FOR ALL
      TO authenticated
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;

  CREATE POLICY "Admins read favorites" ON public.favorites
    FOR SELECT
    TO authenticated
    USING (public.is_active_admin());
END $$;

-- 3F. public.saved_searches (strict user ownership + admin read)
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  IF pg_catalog.to_regclass('public.saved_searches') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public.saved_searches ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.saved_searches FORCE ROW LEVEL SECURITY;

  FOR v_pol IN
    SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'saved_searches'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.saved_searches', v_pol.policyname);
  END LOOP;

  REVOKE ALL ON public.saved_searches FROM PUBLIC, anon;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_searches TO authenticated;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'saved_searches' AND c.column_name = 'user_id'
  ) THEN
    CREATE POLICY "Users manage own saved searches" ON public.saved_searches
      FOR ALL
      TO authenticated
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;

  CREATE POLICY "Admins read saved searches" ON public.saved_searches
    FOR SELECT
    TO authenticated
    USING (public.is_active_admin());
END $$;

-- 3G. public.audit_logs (admin read-only, append-only via SECURITY DEFINER / service_role)
CREATE OR REPLACE FUNCTION public.prevent_audit_logs_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs records are immutable and cannot be modified or deleted'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_audit_logs_mutation() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_pol RECORD;
BEGIN
  IF pg_catalog.to_regclass('public.audit_logs') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

  FOR v_pol IN
    SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'audit_logs'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.audit_logs', v_pol.policyname);
  END LOOP;

  REVOKE ALL ON public.audit_logs FROM PUBLIC, anon, authenticated;
  GRANT SELECT ON public.audit_logs TO authenticated;
  GRANT ALL ON public.audit_logs TO service_role;

  CREATE POLICY "Admins read audit logs" ON public.audit_logs
    FOR SELECT
    TO authenticated
    USING (public.is_active_admin());

  DROP TRIGGER IF EXISTS trg_prevent_audit_logs_mutation ON public.audit_logs;
  CREATE TRIGGER trg_prevent_audit_logs_mutation
    BEFORE UPDATE OR DELETE ON public.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_audit_logs_mutation();
END $$;

-- 3H. Reconcile helper-calling internal & lead policies cleanly TO authenticated / anon
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  IF pg_catalog.to_regclass('public.commission_agreements') IS NOT NULL
     AND pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL THEN
    ALTER TABLE public.commission_agreements ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.commission_agreements FROM PUBLIC, anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.commission_agreements TO authenticated;
    FOR v_pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'commission_agreements'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.commission_agreements', v_pol.policyname);
    END LOOP;
    CREATE POLICY "Admins manage commission agreements" ON public.commission_agreements
      FOR ALL TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());
    IF EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'commission_agreements' AND c.column_name = 'dealer_id'
    ) THEN
      CREATE POLICY "Dealers read own agreement" ON public.commission_agreements
        FOR SELECT TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND dealer_id::TEXT = public.current_dealer_id()::TEXT
        );
    END IF;
  END IF;

  IF pg_catalog.to_regclass('public.dealer_business_profiles') IS NOT NULL
     AND pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL THEN
    ALTER TABLE public.dealer_business_profiles ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.dealer_business_profiles FROM PUBLIC, anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.dealer_business_profiles TO authenticated;
    FOR v_pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'dealer_business_profiles'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.dealer_business_profiles', v_pol.policyname);
    END LOOP;
    CREATE POLICY "Admins manage dealer business profiles" ON public.dealer_business_profiles
      FOR ALL TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());
    IF EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'dealer_business_profiles' AND c.column_name = 'dealer_id'
    ) THEN
      CREATE POLICY "Dealers manage own business profile" ON public.dealer_business_profiles
        FOR ALL TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND dealer_id::TEXT = public.current_dealer_id()::TEXT
        )
        WITH CHECK (
          public.current_dealer_id() IS NOT NULL
          AND dealer_id::TEXT = public.current_dealer_id()::TEXT
        );
    END IF;
  END IF;

  IF pg_catalog.to_regclass('public.dealer_addresses') IS NOT NULL
     AND pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL THEN
    ALTER TABLE public.dealer_addresses ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.dealer_addresses FROM PUBLIC, anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.dealer_addresses TO authenticated;
    FOR v_pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'dealer_addresses'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.dealer_addresses', v_pol.policyname);
    END LOOP;
    CREATE POLICY "Admins manage dealer addresses" ON public.dealer_addresses
      FOR ALL TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());
    IF EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'dealer_addresses' AND c.column_name = 'dealer_id'
    ) THEN
      CREATE POLICY "Dealers manage own address" ON public.dealer_addresses
        FOR ALL TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND dealer_id::TEXT = public.current_dealer_id()::TEXT
        )
        WITH CHECK (
          public.current_dealer_id() IS NOT NULL
          AND dealer_id::TEXT = public.current_dealer_id()::TEXT
        );
    END IF;
  END IF;

  IF pg_catalog.to_regclass('public.dealer_accounts') IS NOT NULL THEN
    ALTER TABLE public.dealer_accounts ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.dealer_accounts FROM PUBLIC, anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.dealer_accounts TO authenticated;
    FOR v_pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'dealer_accounts'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.dealer_accounts', v_pol.policyname);
    END LOOP;
    CREATE POLICY "Admins manage dealer accounts" ON public.dealer_accounts
      FOR ALL TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());
    CREATE POLICY "Dealers view own account" ON public.dealer_accounts
      FOR SELECT TO authenticated
      USING (
        user_id = auth.uid()
        OR (
          pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL
          AND public.current_dealer_id() IS NOT NULL
          AND dealer_id::TEXT = public.current_dealer_id()::TEXT
        )
        OR public.is_active_admin()
      );
  END IF;

  IF pg_catalog.to_regclass('public.notifications') IS NOT NULL THEN
    ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.notifications FROM PUBLIC, anon;
    GRANT SELECT, UPDATE ON public.notifications TO authenticated;
    FOR v_pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notifications'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.notifications', v_pol.policyname);
    END LOOP;
    IF EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'notifications' AND c.column_name = 'user_id'
    ) THEN
      CREATE POLICY "Users read own notifications" ON public.notifications
        FOR SELECT TO authenticated
        USING (user_id = auth.uid());
      CREATE POLICY "Users update own notifications" ON public.notifications
        FOR UPDATE TO authenticated
        USING (user_id = auth.uid())
        WITH CHECK (user_id = auth.uid());
    END IF;
  END IF;

  IF pg_catalog.to_regclass('public.buyer_inquiries') IS NOT NULL THEN
    ALTER TABLE public.buyer_inquiries ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.buyer_inquiries FROM PUBLIC, anon;
    GRANT INSERT ON public.buyer_inquiries TO anon, authenticated;
    GRANT SELECT, UPDATE, DELETE ON public.buyer_inquiries TO authenticated;
    FOR v_pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'buyer_inquiries'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.buyer_inquiries', v_pol.policyname);
    END LOOP;

    CREATE POLICY "Public insert inquiries" ON public.buyer_inquiries
      FOR INSERT TO anon, authenticated
      WITH CHECK (true);

    CREATE POLICY "Admins full access inquiries" ON public.buyer_inquiries
      FOR ALL TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());

    IF pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM information_schema.columns c
         WHERE c.table_schema = 'public' AND c.table_name = 'buyer_inquiries' AND c.column_name = 'car_id'
       ) THEN
      CREATE POLICY "Dealers view inquiries for own cars" ON public.buyer_inquiries
        FOR SELECT TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.cars c
            WHERE c.id::TEXT = buyer_inquiries.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        );

      CREATE POLICY "Dealers update status on own inquiries" ON public.buyer_inquiries
        FOR UPDATE TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.cars c
            WHERE c.id::TEXT = buyer_inquiries.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        )
        WITH CHECK (
          public.current_dealer_id() IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.cars c
            WHERE c.id::TEXT = buyer_inquiries.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        );
    END IF;
  END IF;

  IF pg_catalog.to_regclass('public.car_hunt_requests') IS NOT NULL THEN
    ALTER TABLE public.car_hunt_requests ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.car_hunt_requests FROM PUBLIC, anon;
    GRANT INSERT ON public.car_hunt_requests TO anon, authenticated;
    GRANT SELECT, UPDATE, DELETE ON public.car_hunt_requests TO authenticated;
    FOR v_pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'car_hunt_requests'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.car_hunt_requests', v_pol.policyname);
    END LOOP;
    CREATE POLICY "Public can submit car hunt requests" ON public.car_hunt_requests
      FOR INSERT TO anon, authenticated
      WITH CHECK (true);
    CREATE POLICY "Admins full access car hunt requests" ON public.car_hunt_requests
      FOR ALL TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());
  END IF;

  -- Reconcile sales, commissions, commission_rules, and market intelligence / knowledge_base
  IF pg_catalog.to_regclass('public.sales') IS NOT NULL THEN
    ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.sales FROM PUBLIC, anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.sales TO authenticated;
    FOR v_pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.sales', v_pol.policyname);
    END LOOP;
    CREATE POLICY "Admins full access sales" ON public.sales
      FOR ALL TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());
  END IF;

  IF pg_catalog.to_regclass('public.commissions') IS NOT NULL THEN
    ALTER TABLE public.commissions ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.commissions FROM PUBLIC, anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.commissions TO authenticated;
    FOR v_pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'commissions'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.commissions', v_pol.policyname);
    END LOOP;
    CREATE POLICY "Admins full access commissions" ON public.commissions
      FOR ALL TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());
  END IF;

  IF pg_catalog.to_regclass('public.commission_rules') IS NOT NULL THEN
    ALTER TABLE public.commission_rules ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.commission_rules FROM PUBLIC, anon;
    GRANT SELECT ON public.commission_rules TO anon, authenticated;
    GRANT INSERT, UPDATE, DELETE ON public.commission_rules TO authenticated;
    FOR v_pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'commission_rules'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.commission_rules', v_pol.policyname);
    END LOOP;
    CREATE POLICY "Admins manage commission rules" ON public.commission_rules
      FOR ALL TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());

    -- Live production schema uses commission_rules.active; fresh installs may use is_active.
    IF EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'commission_rules' AND c.column_name = 'active'
    ) THEN
      EXECUTE 'CREATE POLICY "Public read active commission rules" ON public.commission_rules FOR SELECT TO anon, authenticated USING (active = true)';
    ELSIF EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'commission_rules' AND c.column_name = 'is_active'
    ) THEN
      EXECUTE 'CREATE POLICY "Public read active commission rules" ON public.commission_rules FOR SELECT TO anon, authenticated USING (is_active = true)';
    ELSE
      RAISE WARNING 'Skipped public read policy on public.commission_rules: neither active nor is_active column was found.';
    END IF;
  END IF;

  IF pg_catalog.to_regclass('public.knowledge_base') IS NOT NULL THEN
    ALTER TABLE public.knowledge_base ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved';
    ALTER TABLE public.knowledge_base ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.knowledge_base FROM PUBLIC, anon;
    GRANT SELECT ON public.knowledge_base TO anon, authenticated;
    GRANT INSERT, UPDATE, DELETE ON public.knowledge_base TO authenticated;
    FOR v_pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'knowledge_base'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.knowledge_base', v_pol.policyname);
    END LOOP;
    CREATE POLICY "Admins manage knowledge base" ON public.knowledge_base
      FOR ALL TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());
    CREATE POLICY "Public and dealers query knowledge base" ON public.knowledge_base
      FOR SELECT TO anon, authenticated
      USING (status = 'approved');
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 4. RECONCILE ALL public.cars POLICIES & PREVENT ADMIN-FIELD TAMPERING
-- ------------------------------------------------------------------------------
ALTER TABLE public.cars
  ADD COLUMN IF NOT EXISTS inspection_score INTEGER,
  ADD COLUMN IF NOT EXISTS verified_by TEXT,
  ADD COLUMN IF NOT EXISTS verified_date TEXT,
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS views_count INTEGER DEFAULT 0;

ALTER TABLE public.cars
  ALTER COLUMN is_verified SET DEFAULT false,
  ALTER COLUMN is_featured SET DEFAULT false,
  ALTER COLUMN views_count SET DEFAULT 0;

CREATE OR REPLACE FUNCTION public.enforce_cars_column_governance()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_jwt_role TEXT := pg_catalog.lower(
    COALESCE(
      NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
      (NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
      ''
    )
  );
  v_new_json JSONB;
  v_old_json JSONB;
BEGIN
  -- Trusted database owner / server service_role / SQL migrations bypass safely
  IF current_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin', 'service_role')
     OR v_jwt_role = 'service_role' THEN
    RETURN NEW;
  END IF;

  -- Authenticated MANIFOLD Admins bypass governance checks
  IF auth.uid() IS NOT NULL AND public.is_active_admin() THEN
    RETURN NEW;
  END IF;

  v_new_json := pg_catalog.to_jsonb(NEW);

  IF TG_OP = 'INSERT' THEN
    IF COALESCE((v_new_json->>'is_verified')::BOOLEAN, false) = true
       OR COALESCE((v_new_json->>'is_featured')::BOOLEAN, false) = true THEN
      RAISE EXCEPTION 'Permission denied: only MANIFOLD administrators may set is_verified or is_featured.'
        USING ERRCODE = '42501';
    END IF;

    IF COALESCE((v_new_json->>'views_count')::INTEGER, 0) <> 0 THEN
      RAISE EXCEPTION 'Permission denied: views_count cannot be preset on vehicle creation.'
        USING ERRCODE = '42501';
    END IF;

    IF (v_new_json->>'inspection_score') IS NOT NULL
       OR NULLIF(pg_catalog.btrim(COALESCE(v_new_json->>'verified_by', '')), '') IS NOT NULL
       OR NULLIF(pg_catalog.btrim(COALESCE(v_new_json->>'verified_date', '')), '') IS NOT NULL THEN
      RAISE EXCEPTION 'Permission denied: only MANIFOLD administrators may set inspection_score or verification metadata.'
        USING ERRCODE = '42501';
    END IF;

    NEW.is_verified := false;
    NEW.is_featured := false;
    NEW.views_count := 0;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_old_json := pg_catalog.to_jsonb(OLD);

    IF (v_new_json->>'is_verified') IS DISTINCT FROM (v_old_json->>'is_verified')
       OR (v_new_json->>'is_featured') IS DISTINCT FROM (v_old_json->>'is_featured')
       OR (v_new_json->>'inspection_score') IS DISTINCT FROM (v_old_json->>'inspection_score')
       OR (v_new_json->>'verified_by') IS DISTINCT FROM (v_old_json->>'verified_by')
       OR (v_new_json->>'verified_date') IS DISTINCT FROM (v_old_json->>'verified_date')
       OR (v_new_json->>'views_count') IS DISTINCT FROM (v_old_json->>'views_count')
       OR (v_new_json->>'dealer_id') IS DISTINCT FROM (v_old_json->>'dealer_id') THEN
      RAISE EXCEPTION 'Permission denied: dealers cannot modify admin-controlled vehicle fields (is_verified, is_featured, inspection_score, verified_by, verified_date, views_count, dealer_id).'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_cars_column_governance() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_enforce_cars_column_governance ON public.cars;
CREATE TRIGGER trg_enforce_cars_column_governance
  BEFORE INSERT OR UPDATE ON public.cars
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_cars_column_governance();

-- Reconcile ALL existing public.cars policies dynamically so no legacy USING (true) policy remains
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  ALTER TABLE public.cars ENABLE ROW LEVEL SECURITY;

  FOR v_pol IN
    SELECT p.policyname
    FROM pg_policies p
    WHERE p.schemaname = 'public'
      AND p.tablename = 'cars'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.cars', v_pol.policyname);
  END LOOP;

  REVOKE ALL ON public.cars FROM PUBLIC, anon;
  GRANT SELECT ON public.cars TO anon;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.cars TO authenticated;

  CREATE POLICY "Public read published cars" ON public.cars
    FOR SELECT TO anon, authenticated
    USING (pg_catalog.upper(COALESCE(status::TEXT, '')) = 'PUBLISHED');

  IF pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL
     AND pg_catalog.to_regproc('public.is_approved_dealer()') IS NOT NULL THEN
    CREATE POLICY "Dealers view own cars" ON public.cars
      FOR SELECT TO authenticated
      USING (
        (public.current_dealer_id() IS NOT NULL AND dealer_id::TEXT = public.current_dealer_id()::TEXT)
        OR public.is_active_admin()
      );

    CREATE POLICY "Dealers insert own cars" ON public.cars
      FOR INSERT TO authenticated
      WITH CHECK (
        public.is_approved_dealer()
        AND public.current_dealer_id() IS NOT NULL
        AND dealer_id::TEXT = public.current_dealer_id()::TEXT
        AND pg_catalog.upper(COALESCE(status::TEXT, 'DRAFT')) IN ('DRAFT', 'PENDING_REVIEW', 'PUBLISHED')
        AND COALESCE(is_verified, false) = false
        AND COALESCE(is_featured, false) = false
      );

    CREATE POLICY "Dealers update own cars" ON public.cars
      FOR UPDATE TO authenticated
      USING (
        public.current_dealer_id() IS NOT NULL
        AND dealer_id::TEXT = public.current_dealer_id()::TEXT
      )
      WITH CHECK (
        public.current_dealer_id() IS NOT NULL
        AND dealer_id::TEXT = public.current_dealer_id()::TEXT
        AND pg_catalog.upper(COALESCE(status::TEXT, 'DRAFT')) IN ('DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'SOLD', 'ARCHIVED')
        AND (
          public.is_approved_dealer()
          OR pg_catalog.upper(COALESCE(status::TEXT, '')) IN ('DRAFT', 'ARCHIVED', 'SOLD')
        )
      );

    CREATE POLICY "Dealers delete own cars" ON public.cars
      FOR DELETE TO authenticated
      USING (
        public.current_dealer_id() IS NOT NULL
        AND dealer_id::TEXT = public.current_dealer_id()::TEXT
      );
  END IF;

  CREATE POLICY "Admins read all cars" ON public.cars
    FOR SELECT TO authenticated
    USING (public.is_active_admin());

  CREATE POLICY "Admins moderate cars" ON public.cars
    FOR UPDATE TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin());

  CREATE POLICY "Admins delete cars" ON public.cars
    FOR DELETE TO authenticated
    USING (public.is_active_admin());
END $$;

-- ------------------------------------------------------------------------------
-- 5. RECONCILE car_media, car_images & STORAGE OBJECT POLICIES
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  -- 5A. public.car_media
  IF pg_catalog.to_regclass('public.car_media') IS NOT NULL THEN
    ALTER TABLE public.car_media ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published';
    ALTER TABLE public.car_media ENABLE ROW LEVEL SECURITY;

    FOR v_pol IN
      SELECT p.policyname
      FROM pg_policies p
      WHERE p.schemaname = 'public'
        AND p.tablename = 'car_media'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.car_media', v_pol.policyname);
    END LOOP;

    REVOKE ALL ON public.car_media FROM PUBLIC, anon;
    GRANT SELECT ON public.car_media TO anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.car_media TO authenticated;

    CREATE POLICY "Public read car media" ON public.car_media
      FOR SELECT TO anon, authenticated
      USING (
        COALESCE(NULLIF(pg_catalog.lower(pg_catalog.btrim(status::TEXT)), ''), 'published') = 'published'
        AND (
          car_id IS NULL
          OR EXISTS (
            SELECT 1
            FROM public.cars c
            WHERE c.id::TEXT = car_media.car_id::TEXT
              AND pg_catalog.upper(COALESCE(c.status::TEXT, '')) = 'PUBLISHED'
          )
        )
      );

    IF pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL THEN
      CREATE POLICY "Dealers view own car media" ON public.car_media
        FOR SELECT TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND car_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.cars c
            WHERE c.id::TEXT = car_media.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        );

      CREATE POLICY "Dealers insert own car media" ON public.car_media
        FOR INSERT TO authenticated
        WITH CHECK (
          public.current_dealer_id() IS NOT NULL
          AND car_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.cars c
            WHERE c.id::TEXT = car_media.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        );

      CREATE POLICY "Dealers update own car media" ON public.car_media
        FOR UPDATE TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND car_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.cars c
            WHERE c.id::TEXT = car_media.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        )
        WITH CHECK (
          public.current_dealer_id() IS NOT NULL
          AND car_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.cars c
            WHERE c.id::TEXT = car_media.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        );

      CREATE POLICY "Dealers delete own car media" ON public.car_media
        FOR DELETE TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND car_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.cars c
            WHERE c.id::TEXT = car_media.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        );
    END IF;

    CREATE POLICY "Admins full access car media" ON public.car_media
      FOR ALL TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());
  END IF;

  -- 5B. public.car_images
  IF pg_catalog.to_regclass('public.car_images') IS NOT NULL THEN
    ALTER TABLE public.car_images ENABLE ROW LEVEL SECURITY;

    FOR v_pol IN
      SELECT p.policyname
      FROM pg_policies p
      WHERE p.schemaname = 'public'
        AND p.tablename = 'car_images'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.car_images', v_pol.policyname);
    END LOOP;

    REVOKE ALL ON public.car_images FROM PUBLIC, anon;
    GRANT SELECT ON public.car_images TO anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.car_images TO authenticated;

    CREATE POLICY "Public read car images" ON public.car_images
      FOR SELECT TO anon, authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.cars c
          WHERE c.id::TEXT = car_images.car_id::TEXT
            AND pg_catalog.upper(COALESCE(c.status::TEXT, '')) = 'PUBLISHED'
        )
      );

    IF pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL THEN
      CREATE POLICY "Dealers view own car images" ON public.car_images
        FOR SELECT TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.cars c
            WHERE c.id::TEXT = car_images.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        );

      CREATE POLICY "Dealers insert own car images" ON public.car_images
        FOR INSERT TO authenticated
        WITH CHECK (
          public.current_dealer_id() IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.cars c
            WHERE c.id::TEXT = car_images.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        );

      CREATE POLICY "Dealers update own car images" ON public.car_images
        FOR UPDATE TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.cars c
            WHERE c.id::TEXT = car_images.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        )
        WITH CHECK (
          public.current_dealer_id() IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.cars c
            WHERE c.id::TEXT = car_images.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        );

      CREATE POLICY "Dealers delete own car images" ON public.car_images
        FOR DELETE TO authenticated
        USING (
          public.current_dealer_id() IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.cars c
            WHERE c.id::TEXT = car_images.car_id::TEXT
              AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
          )
        );
    END IF;

    CREATE POLICY "Admins full access car images" ON public.car_images
      FOR ALL TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());
  END IF;
END $$;

-- 5C. Harden storage.objects RLS for 'vehicle-images' bucket (READ-ONLY for clients;
--     prevents listing/enumeration of unpublished vehicle objects).
--     NOTE: Switching storage.buckets.public = false to block direct /object/public/
--     URLs requires migrating stored URLs to signed URLs or a status-checked proxy.
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  IF pg_catalog.to_regclass('storage.objects') IS NULL THEN
    RETURN;
  END IF;

  BEGIN
    FOR v_pol IN
      SELECT p.policyname
      FROM pg_policies p
      WHERE p.schemaname = 'storage'
        AND p.tablename = 'objects'
        AND (
          COALESCE(p.qual, '') ILIKE '%vehicle-images%'
          OR COALESCE(p.with_check, '') ILIKE '%vehicle-images%'
          OR p.policyname IN (
            'Public read vehicle images',
            'Public read published vehicle images',
            'Dealers read own vehicle images',
            'Admins read all vehicle images',
            'Dealers upload own vehicle images',
            'Dealers update own vehicle images',
            'Dealers delete own vehicle images'
          )
        )
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', v_pol.policyname);
    END LOOP;

    CREATE POLICY "Public read published vehicle images" ON storage.objects
      FOR SELECT TO anon, authenticated
      USING (
        bucket_id = 'vehicle-images'
        AND name ~* '\.(webp|jpe?g)$'
        AND EXISTS (
          SELECT 1
          FROM public.cars c
          WHERE c.id::TEXT = pg_catalog.split_part(name, '/', 2)
            AND pg_catalog.upper(COALESCE(c.status::TEXT, '')) = 'PUBLISHED'
        )
      );

    IF pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL THEN
      CREATE POLICY "Dealers read own vehicle images" ON storage.objects
        FOR SELECT TO authenticated
        USING (
          bucket_id = 'vehicle-images'
          AND name ~* '\.(webp|jpe?g)$'
          AND public.current_dealer_id() IS NOT NULL
          AND pg_catalog.split_part(name, '/', 1) = public.current_dealer_id()::TEXT
        );
    END IF;

    CREATE POLICY "Admins read all vehicle images" ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'vehicle-images'
        AND public.is_active_admin()
      );
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE WARNING 'Skipped storage.objects policy update due to insufficient privileges on storage.objects; apply Storage policies as storage owner in Supabase SQL Editor.';
  END;
END $$;

-- Reload PostgREST schema and policy cache
NOTIFY pgrst, 'reload schema';
