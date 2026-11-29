-- ==============================================================================
-- MANIFOLD — Idempotent Admin Authorization & user_id Linking Repair Script
-- Safe to run multiple times in Supabase SQL Editor.
-- Preserves all RLS guarantees, supports both TEXT and ENUM role/status columns,
-- backfills unlinked admin_users.user_id from auth.users, and aligns
-- public.is_admin() / public.is_active_admin() with server verification.
-- ==============================================================================

-- 1. Backfill admin_users.user_id from auth.users where email matches and user_id is NULL
DO $$
DECLARE
  has_email_col BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'admin_users'
      AND column_name = 'email'
  ) INTO has_email_col;

  IF has_email_col THEN
    -- Ensure lead admin row exists and is active/admin (idempotent)
    INSERT INTO public.admin_users (email, name, role, status)
    VALUES ('newwavereporters@gmail.com', 'MANIFOLD Lead Administrator', 'admin', 'active')
    ON CONFLICT (email) DO UPDATE
      SET status = 'active',
          role = 'admin';

    -- Link any unlinked admin_users row to its matching auth.users UUID
    UPDATE public.admin_users au
    SET user_id = u.id,
        updated_at = NOW()
    FROM auth.users u
    WHERE au.user_id IS NULL
      AND au.email IS NOT NULL
      AND u.email IS NOT NULL
      AND lower(au.email) = lower(u.email);

    -- Report any remaining unlinked rows for manual reconciliation (no email fallback kept)
    DECLARE
      unlinked_rec RECORD;
    BEGIN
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
    END;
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
