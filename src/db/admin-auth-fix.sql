-- ==============================================================================
-- MANIFOLD — Idempotent Admin Authorization & user_id Linking Repair Script
-- Safe to run multiple times in Supabase SQL Editor.
-- Preserves all RLS guarantees, supports both TEXT and ENUM role/status columns,
-- backfills unlinked admin_users.user_id from auth.users, and aligns
-- public.is_admin() / public.is_active_admin() with server verification.
-- ==============================================================================

-- 1. Reconcile lead administrator by auth.users UUID & backfill any unlinked rows
DO $$
DECLARE
  has_email_col BOOLEAN := false;
  has_name_col BOOLEAN := false;
  has_updated_at_col BOOLEAN := false;
  has_profile_email_col BOOLEAN := false;
  has_profile_full_name_col BOOLEAN := false;
  v_lead_uid UUID;
  v_lead_email TEXT;
  v_exists_uid BOOLEAN := false;
  v_unlinked_count INTEGER := 0;
  v_cols TEXT := 'user_id, role, status';
  v_vals TEXT := '$1, ''admin'', ''active''';
  unlinked_rec RECORD;
BEGIN
  IF pg_catalog.to_regclass('public.admin_users') IS NULL THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admin_users' AND column_name = 'email'
  ) INTO has_email_col;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admin_users' AND column_name = 'name'
  ) INTO has_name_col;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admin_users' AND column_name = 'updated_at'
  ) INTO has_updated_at_col;

  IF has_email_col THEN
    -- Ensure profiles rows exist if admin_users.user_id references public.profiles(id)
    IF pg_catalog.to_regclass('public.profiles') IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'email'
      ) INTO has_profile_email_col;

      IF has_profile_email_col THEN
        INSERT INTO public.profiles (id, email)
        SELECT DISTINCT ON (u.id) u.id, COALESCE(u.email, '')
        FROM auth.users u
        JOIN public.admin_users au
          ON au.user_id IS NULL
         AND au.email IS NOT NULL
         AND u.email IS NOT NULL
         AND pg_catalog.lower(au.email) = pg_catalog.lower(u.email)
        ON CONFLICT (id) DO NOTHING;
      ELSE
        INSERT INTO public.profiles (id)
        SELECT DISTINCT ON (u.id) u.id
        FROM auth.users u
        JOIN public.admin_users au
          ON au.user_id IS NULL
         AND au.email IS NOT NULL
         AND u.email IS NOT NULL
         AND pg_catalog.lower(au.email) = pg_catalog.lower(u.email)
        ON CONFLICT (id) DO NOTHING;
      END IF;
    END IF;

    -- Link any unlinked admin_users row to its matching auth.users UUID
    IF has_updated_at_col THEN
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
  END IF;

  -- Ensure lead admin row exists and is active/admin using auth.users UUID (works with or without email column)
  SELECT u.id, u.email
  INTO v_lead_uid, v_lead_email
  FROM auth.users u
  WHERE u.email IS NOT NULL
    AND pg_catalog.lower(u.email) = 'newwavereporters@gmail.com'
  ORDER BY u.created_at ASC
  LIMIT 1;

  IF v_lead_uid IS NULL THEN
    RAISE WARNING 'Lead administrator auth.users record for newwavereporters@gmail.com was not found; create/confirm the user in Supabase Auth and re-run admin-auth-fix.sql.';
  ELSE
    IF pg_catalog.to_regclass('public.profiles') IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'email'
      ) INTO has_profile_email_col;

      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'full_name'
      ) INTO has_profile_full_name_col;

      IF has_profile_email_col AND has_profile_full_name_col THEN
        INSERT INTO public.profiles (id, email, full_name)
        VALUES (v_lead_uid, COALESCE(v_lead_email, 'newwavereporters@gmail.com'), 'MANIFOLD Lead Administrator')
        ON CONFLICT (id) DO NOTHING;
      ELSIF has_profile_email_col THEN
        INSERT INTO public.profiles (id, email)
        VALUES (v_lead_uid, COALESCE(v_lead_email, 'newwavereporters@gmail.com'))
        ON CONFLICT (id) DO NOTHING;
      ELSE
        INSERT INTO public.profiles (id)
        VALUES (v_lead_uid)
        ON CONFLICT (id) DO NOTHING;
      END IF;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.admin_users WHERE user_id = v_lead_uid
    ) INTO v_exists_uid;

    IF v_exists_uid THEN
      IF has_updated_at_col THEN
        UPDATE public.admin_users
        SET status = 'active',
            role = 'admin',
            updated_at = pg_catalog.now()
        WHERE user_id = v_lead_uid;
      ELSE
        UPDATE public.admin_users
        SET status = 'active',
            role = 'admin'
        WHERE user_id = v_lead_uid;
      END IF;
    ELSE
      IF has_name_col THEN
        v_cols := v_cols || ', name';
        v_vals := v_vals || ', ''MANIFOLD Lead Administrator''';
      END IF;

      IF has_email_col THEN
        v_cols := v_cols || ', email';
        v_vals := v_vals || ', ' || pg_catalog.quote_literal(COALESCE(v_lead_email, 'newwavereporters@gmail.com'));
      END IF;

      EXECUTE pg_catalog.format(
        'INSERT INTO public.admin_users (%s) VALUES (%s)',
        v_cols,
        v_vals
      ) USING v_lead_uid;
    END IF;
  END IF;

  -- Report any remaining unlinked rows for manual reconciliation (no email fallback kept)
  IF has_email_col THEN
    FOR unlinked_rec IN
      SELECT id::TEXT AS admin_row_id, email, role::TEXT AS role, status::TEXT AS status
      FROM public.admin_users
      WHERE user_id IS NULL
    LOOP
      RAISE WARNING 'Manual reconciliation required: admin_users row % (email=%, role=%, status=%) has user_id IS NULL and will be denied until linked to auth.users.',
        unlinked_rec.admin_row_id,
        COALESCE(unlinked_rec.email, '<null>'),
        COALESCE(unlinked_rec.role, '<null>'),
        COALESCE(unlinked_rec.status, '<null>');
    END LOOP;
  ELSE
    SELECT COUNT(*) INTO v_unlinked_count
    FROM public.admin_users
    WHERE user_id IS NULL;

    IF v_unlinked_count > 0 THEN
      RAISE WARNING 'Manual reconciliation required: % admin_users row(s) have user_id IS NULL and will be denied until linked to auth.users.', v_unlinked_count;
    END IF;
  END IF;
END $$;

-- 2. Harden public.is_admin() and public.is_active_admin() (SECURITY DEFINER)
-- Strict UUID-only authorization (au.user_id = auth.uid()), explicit admin role
-- allowlist, active status, and safe ::TEXT casts for TEXT or ENUM schemas.
CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid UUID := auth.uid();
  matched BOOLEAN := false;
BEGIN
  IF uid IS NULL THEN
    RETURN false;
  END IF;

  IF pg_catalog.to_regclass('public.admin_users') IS NULL THEN
    RETURN false;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users au
    WHERE au.user_id = uid
      AND pg_catalog.lower(au.status::TEXT) = 'active'
      AND pg_catalog.lower(au.role::TEXT) IN ('admin', 'super_admin', 'superadmin', 'administrator')
  ) INTO matched;

  RETURN COALESCE(matched, false);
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

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_active_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_admin() TO authenticated, service_role;

-- 3. Tighten self-read RLS policy on public.admin_users (strictly UUID-only)
DROP POLICY IF EXISTS "Self read admin authorization" ON public.admin_users;
CREATE POLICY "Self read admin authorization" ON public.admin_users
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());
