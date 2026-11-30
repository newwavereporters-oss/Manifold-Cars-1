-- ==============================================================================
-- MANIFOLD Automotive Marketplace — Supabase Authoritative PostgreSQL Schema
-- Section 7: All 20 tables with Row Level Security (RLS) & Performance Indexes
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Profiles Table (linked to Supabase auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT,
  phone TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Admin Users Table (Section 2: Authorization Gate)
CREATE TABLE IF NOT EXISTS public.admin_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  name TEXT DEFAULT 'MANIFOLD Administrator',
  role TEXT NOT NULL DEFAULT 'admin', -- 'admin', 'editor', 'inspector'
  status TEXT NOT NULL DEFAULT 'active', -- 'active', 'inactive', 'suspended'
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Car Brands (Section 14)
CREATE TABLE IF NOT EXISTS public.car_brands (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  country TEXT DEFAULT 'Japan',
  logo_url TEXT,
  car_count INTEGER DEFAULT 0,
  popular_models JSONB DEFAULT '[]'::jsonb,
  is_active BOOLEAN DEFAULT true,
  is_featured BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Car Models (Section 15)
CREATE TABLE IF NOT EXISTS public.car_models (
  id TEXT PRIMARY KEY,
  brand_id TEXT REFERENCES public.car_brands(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Car Types / Categories (Section 16)
CREATE TABLE IF NOT EXISTS public.car_types (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  image_url TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. Dealers (Section 17 - Private contact info restricted to admins)
CREATE TABLE IF NOT EXISTS public.dealers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'Lagos',
  address TEXT,
  phone TEXT, -- NEVER exposed to public visitors
  email TEXT, -- NEVER exposed to public visitors
  is_verified BOOLEAN DEFAULT true,
  dealer_status TEXT NOT NULL DEFAULT 'pending' CHECK (dealer_status IN ('pending', 'approved', 'disapproved', 'suspended')),
  joined_year INTEGER DEFAULT 2024,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. Cars Inventory (Sections 9 & 10)
CREATE TABLE IF NOT EXISTS public.cars (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  brand_id TEXT REFERENCES public.car_brands(id) ON DELETE SET NULL,
  model_id TEXT,
  type_id TEXT,
  dealer_id TEXT REFERENCES public.dealers(id) ON DELETE SET NULL,
  variant TEXT,
  trim TEXT,
  year INTEGER NOT NULL,
  price BIGINT NOT NULL,
  previous_price BIGINT,
  original_price BIGINT,
  currency TEXT DEFAULT 'NGN',
  mileage INTEGER NOT NULL DEFAULT 0,
  condition TEXT NOT NULL DEFAULT 'Foreign Used',
  fuel_type TEXT NOT NULL DEFAULT 'Petrol',
  transmission TEXT NOT NULL DEFAULT 'Automatic',
  drive_type TEXT NOT NULL DEFAULT 'AWD',
  engine TEXT DEFAULT '3.5L V6',
  horsepower INTEGER,
  exterior_color TEXT NOT NULL DEFAULT 'Metallic Black',
  interior_color TEXT NOT NULL DEFAULT 'Black Leather',
  seats INTEGER DEFAULT 5,
  doors INTEGER DEFAULT 4,
  location TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'Lagos',
  description TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT', -- 'PUBLISHED', 'DRAFT', 'ARCHIVED', 'SOLD'
  is_featured BOOLEAN DEFAULT false,
  is_verified BOOLEAN DEFAULT false,
  inspection_score INTEGER,
  verified_by TEXT,
  verified_date TEXT,
  views_count INTEGER DEFAULT 0,
  features JSONB DEFAULT '[]'::jsonb,
  
  -- Denormalized media fallbacks
  youtube_video_id TEXT,
  youtube_url TEXT,
  youtube_thumbnail_url TEXT,
  gallery_image_1_url TEXT,
  gallery_image_2_url TEXT,
  
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. Car Media (Section 11: YouTube Video Reviews CMS)
CREATE TABLE IF NOT EXISTS public.car_media (
  id TEXT PRIMARY KEY,
  car_id TEXT REFERENCES public.cars(id) ON DELETE CASCADE,
  media_type TEXT NOT NULL DEFAULT 'youtube_video', -- 'youtube_video'
  video_type TEXT NOT NULL DEFAULT 'full_review', -- 'full_review', 'walkaround', 'car_hunt', 'buying_guide'
  title TEXT NOT NULL,
  youtube_url TEXT NOT NULL,
  youtube_video_id TEXT NOT NULL,
  youtube_thumbnail_url TEXT,
  description TEXT,
  is_primary BOOLEAN DEFAULT false,
  status TEXT NOT NULL DEFAULT 'published', -- 'published', 'draft', 'archived'
  sort_order INTEGER DEFAULT 0,
  duration TEXT DEFAULT '12:00',
  presenter TEXT DEFAULT 'MANIFOLD Presenter',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 9. Car Images (Section 12: Gallery Image 1 & 2)
CREATE TABLE IF NOT EXISTS public.car_images (
  id TEXT PRIMARY KEY,
  car_id TEXT NOT NULL REFERENCES public.cars(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 1, -- 1 for Gallery 1, 2 for Gallery 2
  is_primary BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 10. Vehicle Verifications
CREATE TABLE IF NOT EXISTS public.vehicle_verifications (
  id TEXT PRIMARY KEY,
  car_id TEXT NOT NULL REFERENCES public.cars(id) ON DELETE CASCADE,
  is_verified BOOLEAN DEFAULT true,
  dealer_verified BOOLEAN DEFAULT true,
  vehicle_physically_seen BOOLEAN DEFAULT true,
  video_reviewed BOOLEAN DEFAULT true,
  price_confirmed BOOLEAN DEFAULT true,
  vin_checked BOOLEAN DEFAULT true,
  inspection_score INTEGER DEFAULT 95,
  verified_date TEXT,
  verified_by TEXT DEFAULT 'MANIFOLD Field Inspection Unit',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 11. Vehicle Inspections
CREATE TABLE IF NOT EXISTS public.vehicle_inspections (
  id TEXT PRIMARY KEY,
  car_id TEXT NOT NULL REFERENCES public.cars(id) ON DELETE CASCADE,
  inspector_name TEXT,
  inspection_date TIMESTAMPTZ DEFAULT NOW(),
  overall_score INTEGER DEFAULT 95,
  engine_score INTEGER DEFAULT 95,
  transmission_score INTEGER DEFAULT 95,
  electrical_score INTEGER DEFAULT 95,
  body_frame_score INTEGER DEFAULT 95,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 12. Buyer Inquiries (Section 18)
CREATE TABLE IF NOT EXISTS public.buyer_inquiries (
  id TEXT PRIMARY KEY,
  car_id TEXT REFERENCES public.cars(id) ON DELETE SET NULL,
  car_title TEXT,
  car_price BIGINT,
  full_name TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  email TEXT NOT NULL,
  location TEXT,
  preferred_contact TEXT DEFAULT 'phone',
  needs_financing BOOLEAN DEFAULT false,
  needs_inspection BOOLEAN DEFAULT false,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'new', -- 'new', 'contacted', 'qualified', 'viewing_scheduled', 'negotiating', 'won', 'lost', 'closed'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 13. Car Hunt Requests (Concierge Sourcing)
CREATE TABLE IF NOT EXISTS public.car_hunt_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  budget_max BIGINT,
  preferred_brand_id TEXT REFERENCES public.car_brands(id) ON DELETE SET NULL,
  preferred_model_id TEXT REFERENCES public.car_models(id) ON DELETE SET NULL,
  body_type_id TEXT REFERENCES public.car_types(id) ON DELETE SET NULL,
  year_min INTEGER,
  year_max INTEGER,
  location TEXT,
  requirements TEXT,
  trim TEXT,
  preferred_condition TEXT,
  buying_timeframe TEXT,
  assigned_to UUID,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Incremental column guards
ALTER TABLE public.car_hunt_requests ADD COLUMN IF NOT EXISTS customer_name TEXT;
ALTER TABLE public.car_hunt_requests ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE public.car_hunt_requests ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.car_hunt_requests ADD COLUMN IF NOT EXISTS budget_max BIGINT;
ALTER TABLE public.car_hunt_requests ADD COLUMN IF NOT EXISTS preferred_brand_id TEXT;
ALTER TABLE public.car_hunt_requests ADD COLUMN IF NOT EXISTS preferred_model_id TEXT;
ALTER TABLE public.car_hunt_requests ADD COLUMN IF NOT EXISTS body_type_id TEXT;
ALTER TABLE public.car_hunt_requests ADD COLUMN IF NOT EXISTS year_min INTEGER;
ALTER TABLE public.car_hunt_requests ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE public.car_hunt_requests ADD COLUMN IF NOT EXISTS requirements TEXT;

ALTER TABLE public.car_hunt_requests
ADD COLUMN IF NOT EXISTS trim text NULL,
ADD COLUMN IF NOT EXISTS preferred_condition text NULL,
ADD COLUMN IF NOT EXISTS buying_timeframe text NULL;

ALTER TABLE public.car_hunt_requests ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'new';

-- 14. Viewings
CREATE TABLE IF NOT EXISTS public.viewings (
  id TEXT PRIMARY KEY,
  inquiry_id TEXT REFERENCES public.buyer_inquiries(id) ON DELETE SET NULL,
  car_id TEXT REFERENCES public.cars(id) ON DELETE SET NULL,
  viewing_date TIMESTAMPTZ NOT NULL,
  location TEXT NOT NULL,
  supervised_by TEXT DEFAULT 'MANIFOLD Field Unit',
  status TEXT DEFAULT 'scheduled', -- 'scheduled', 'completed', 'cancelled'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 15. Sales (Section 19)
CREATE TABLE IF NOT EXISTS public.sales (
  id TEXT PRIMARY KEY,
  car_id TEXT REFERENCES public.cars(id) ON DELETE SET NULL,
  dealer_id TEXT REFERENCES public.dealers(id) ON DELETE SET NULL,
  buyer_name TEXT NOT NULL,
  buyer_phone TEXT,
  buyer_email TEXT,
  sale_price BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed', -- 'pending', 'completed', 'cancelled'
  sale_date TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 16. Commissions (Section 20)
CREATE TABLE IF NOT EXISTS public.commissions (
  id TEXT PRIMARY KEY,
  sale_id TEXT REFERENCES public.sales(id) ON DELETE CASCADE,
  dealer_id TEXT REFERENCES public.dealers(id) ON DELETE SET NULL,
  commission_type TEXT NOT NULL DEFAULT 'percentage', -- 'percentage', 'fixed'
  commission_rate NUMERIC DEFAULT 2.5,
  commission_amount BIGINT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'paid', 'cancelled'
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 16b. Commission Rules (Phase 4: Admin Commission Control)
CREATE TABLE IF NOT EXISTS public.commission_rules (
  id TEXT PRIMARY KEY DEFAULT ('crule-' || substr(gen_random_uuid()::text, 1, 8)),
  name TEXT NOT NULL,
  min_price BIGINT NOT NULL DEFAULT 0,
  max_price BIGINT, -- NULL represents no upper ceiling (e.g. 50,000,000+)
  commission_percentage NUMERIC NOT NULL,
  fixed_fee BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'NGN',
  is_active BOOLEAN NOT NULL DEFAULT true,
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  effective_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 16c. Dealer Commission Agreements (Phase 4: Individual Dealer Terms)
CREATE TABLE IF NOT EXISTS public.commission_agreements (
  id TEXT PRIMARY KEY DEFAULT ('cagr-' || substr(gen_random_uuid()::text, 1, 8)),
  dealer_id TEXT REFERENCES public.dealers(id) ON DELETE CASCADE,
  custom_percentage NUMERIC,
  custom_fixed_fee BIGINT DEFAULT 0,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 17. Favorites
CREATE TABLE IF NOT EXISTS public.favorites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  car_id TEXT REFERENCES public.cars(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, car_id)
);

-- 18. Saved Searches
CREATE TABLE IF NOT EXISTS public.saved_searches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT,
  criteria JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 19. Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 20. Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- Initial Administrator Setup (Section 1 & 2)
-- Authorizes newwavereporters@gmail.com strictly by auth.users UUID (user_id)
-- without assuming an email column exists on public.admin_users.
-- ==============================================================================
DO $$
DECLARE
  v_uid UUID;
  v_auth_email TEXT;
  v_has_admin_email BOOLEAN := false;
  v_has_admin_name BOOLEAN := false;
  v_has_admin_updated_at BOOLEAN := false;
  v_has_profile_email BOOLEAN := false;
  v_has_profile_full_name BOOLEAN := false;
  v_exists_uid BOOLEAN := false;
  v_unlinked_count INTEGER := 0;
  v_cols TEXT := 'user_id, role, status';
  v_vals TEXT := '$1, ''admin'', ''active''';
BEGIN
  IF pg_catalog.to_regclass('public.admin_users') IS NULL THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admin_users' AND column_name = 'email'
  ) INTO v_has_admin_email;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admin_users' AND column_name = 'name'
  ) INTO v_has_admin_name;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admin_users' AND column_name = 'updated_at'
  ) INTO v_has_admin_updated_at;

  SELECT u.id, u.email
  INTO v_uid, v_auth_email
  FROM auth.users u
  WHERE u.email IS NOT NULL
    AND pg_catalog.lower(u.email) = 'newwavereporters@gmail.com'
  ORDER BY u.created_at ASC
  LIMIT 1;

  -- Link any legacy unlinked rows when email column exists
  IF v_has_admin_email THEN
    IF pg_catalog.to_regclass('public.profiles') IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'email'
      ) INTO v_has_profile_email;

      IF v_has_profile_email THEN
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

    IF v_has_admin_updated_at THEN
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

  IF v_uid IS NULL THEN
    RAISE WARNING 'Lead administrator auth.users account for newwavereporters@gmail.com was not found; create/confirm the user in Supabase Auth and re-run admin linking.';
  ELSE
    -- Ensure matching public.profiles row exists if admin_users.user_id FK references profiles(id)
    IF pg_catalog.to_regclass('public.profiles') IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'email'
      ) INTO v_has_profile_email;

      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'full_name'
      ) INTO v_has_profile_full_name;

      IF v_has_profile_email AND v_has_profile_full_name THEN
        INSERT INTO public.profiles (id, email, full_name)
        VALUES (v_uid, COALESCE(v_auth_email, 'newwavereporters@gmail.com'), 'MANIFOLD Lead Administrator')
        ON CONFLICT (id) DO NOTHING;
      ELSIF v_has_profile_email THEN
        INSERT INTO public.profiles (id, email)
        VALUES (v_uid, COALESCE(v_auth_email, 'newwavereporters@gmail.com'))
        ON CONFLICT (id) DO NOTHING;
      ELSE
        INSERT INTO public.profiles (id)
        VALUES (v_uid)
        ON CONFLICT (id) DO NOTHING;
      END IF;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.admin_users WHERE user_id = v_uid
    ) INTO v_exists_uid;

    IF v_exists_uid THEN
      IF v_has_admin_updated_at THEN
        UPDATE public.admin_users
        SET status = 'active',
            role = 'admin',
            updated_at = pg_catalog.now()
        WHERE user_id = v_uid;
      ELSE
        UPDATE public.admin_users
        SET status = 'active',
            role = 'admin'
        WHERE user_id = v_uid;
      END IF;
    ELSE
      IF v_has_admin_name THEN
        v_cols := v_cols || ', name';
        v_vals := v_vals || ', ''MANIFOLD Lead Administrator''';
      END IF;

      IF v_has_admin_email THEN
        v_cols := v_cols || ', email';
        v_vals := v_vals || ', ' || pg_catalog.quote_literal(COALESCE(v_auth_email, 'newwavereporters@gmail.com'));
      END IF;

      EXECUTE pg_catalog.format(
        'INSERT INTO public.admin_users (%s) VALUES (%s)',
        v_cols,
        v_vals
      ) USING v_uid;
    END IF;
  END IF;

  SELECT COUNT(*) INTO v_unlinked_count
  FROM public.admin_users
  WHERE user_id IS NULL;

  IF v_unlinked_count > 0 THEN
    RAISE WARNING 'supabase-schema: % admin_users row(s) have user_id IS NULL and remain denied under strict UUID-only authorization.', v_unlinked_count;
  END IF;
END $$;

-- ==============================================================================
-- Row Level Security (RLS) Configuration (Section 22)
-- ==============================================================================
ALTER TABLE public.cars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.car_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.car_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.car_brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.car_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.car_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dealers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buyer_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.car_hunt_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

-- Helper functions to check if requesting user is an active admin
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

-- Helper functions to obtain current authenticated dealer ID and approval status
-- Preserves existing return type (UUID vs TEXT) of public.current_dealer_id()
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
          SELECT dealer_id::UUID FROM public.dealer_accounts
          WHERE user_id = auth.uid()
            AND COALESCE(pg_catalog.lower(pg_catalog.to_jsonb(dealer_accounts)->>'account_status'), 'active') != 'suspended'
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
          SELECT dealer_id::TEXT FROM public.dealer_accounts
          WHERE user_id = auth.uid()
            AND COALESCE(pg_catalog.lower(pg_catalog.to_jsonb(dealer_accounts)->>'account_status'), 'active') != 'suspended'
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
    SELECT 1 FROM public.dealer_accounts
    WHERE user_id = auth.uid()
      AND account_status != 'suspended'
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
      AND da.account_status = 'active'
      AND COALESCE((pg_catalog.to_jsonb(d)->>'is_verified')::BOOLEAN, true) = true
      AND COALESCE(NULLIF(pg_catalog.to_jsonb(d)->>'dealer_status', ''), 'approved') = 'approved'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.current_dealer_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_dealer_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_active_dealer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_dealer() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_approved_dealer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_approved_dealer() TO authenticated, service_role;

REVOKE ALL ON public.cars FROM PUBLIC, anon;
GRANT SELECT ON public.cars TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cars TO authenticated;

REVOKE ALL ON public.car_media FROM PUBLIC, anon;
GRANT SELECT ON public.car_media TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.car_media TO authenticated;

REVOKE ALL ON public.car_images FROM PUBLIC, anon;
GRANT SELECT ON public.car_images TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.car_images TO authenticated;

ALTER TABLE public.cars
  ADD COLUMN IF NOT EXISTS inspection_score INTEGER,
  ADD COLUMN IF NOT EXISTS verified_by TEXT,
  ADD COLUMN IF NOT EXISTS verified_date TEXT,
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS views_count INTEGER DEFAULT 0;

ALTER TABLE public.car_media
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published';

-- Public can read published vehicles and published media only
DROP POLICY IF EXISTS "Public read published cars" ON public.cars;
CREATE POLICY "Public read published cars" ON public.cars
  FOR SELECT TO anon, authenticated
  USING (pg_catalog.upper(COALESCE(status::TEXT, '')) = 'PUBLISHED');
DROP POLICY IF EXISTS "Admins read all cars" ON public.cars;
CREATE POLICY "Admins read all cars" ON public.cars
  FOR SELECT TO authenticated
  USING (public.is_active_admin());
DROP POLICY IF EXISTS "Admins moderate cars" ON public.cars;
CREATE POLICY "Admins moderate cars" ON public.cars
  FOR UPDATE TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS "Admins delete cars" ON public.cars;
CREATE POLICY "Admins delete cars" ON public.cars
  FOR DELETE TO authenticated
  USING (public.is_active_admin());

-- PHASE 4: Admin MUST NOT list or create dealer vehicles (Section 1 Requirement)
-- Only Admin-approved authenticated dealers may insert vehicles, and only with their own dealer_id
DROP POLICY IF EXISTS "Dealers insert own cars" ON public.cars;
CREATE POLICY "Dealers insert own cars" ON public.cars
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_dealer() AND
    public.current_dealer_id() IS NOT NULL AND
    dealer_id::TEXT = public.current_dealer_id()::TEXT AND
    pg_catalog.upper(COALESCE(status::TEXT, 'DRAFT')) IN ('DRAFT', 'PENDING_REVIEW', 'PUBLISHED') AND
    COALESCE(is_verified, false) = false AND
    COALESCE(is_featured, false) = false
  );

DROP POLICY IF EXISTS "Public read car media" ON public.car_media;
CREATE POLICY "Public read car media" ON public.car_media
  FOR SELECT TO anon, authenticated
  USING (
    COALESCE(NULLIF(pg_catalog.lower(pg_catalog.btrim(status::TEXT)), ''), 'published') = 'published'
    AND (
      car_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.cars c
        WHERE c.id::TEXT = car_media.car_id::TEXT
          AND pg_catalog.upper(COALESCE(c.status::TEXT, '')) = 'PUBLISHED'
      )
    )
  );
DROP POLICY IF EXISTS "Dealers view own car media" ON public.car_media;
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
  );
DROP POLICY IF EXISTS "Dealers insert own car media" ON public.car_media;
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
  );
DROP POLICY IF EXISTS "Dealers update own car media" ON public.car_media;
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
  );
DROP POLICY IF EXISTS "Dealers delete own car media" ON public.car_media;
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
  );
DROP POLICY IF EXISTS "Admins full access car media" ON public.car_media;
CREATE POLICY "Admins full access car media" ON public.car_media
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Public read car images" ON public.car_images;
CREATE POLICY "Public read car images" ON public.car_images
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.cars c
      WHERE c.id::TEXT = car_images.car_id::TEXT
        AND pg_catalog.upper(COALESCE(c.status::TEXT, '')) = 'PUBLISHED'
    )
  );
DROP POLICY IF EXISTS "Dealers view own car images" ON public.car_images;
CREATE POLICY "Dealers view own car images" ON public.car_images
  FOR SELECT TO authenticated
  USING (
    public.current_dealer_id() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.cars c
      WHERE c.id::TEXT = car_images.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );
DROP POLICY IF EXISTS "Dealers insert own car images" ON public.car_images;
CREATE POLICY "Dealers insert own car images" ON public.car_images
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_dealer_id() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.cars c
      WHERE c.id::TEXT = car_images.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );
DROP POLICY IF EXISTS "Dealers update own car images" ON public.car_images;
CREATE POLICY "Dealers update own car images" ON public.car_images
  FOR UPDATE TO authenticated
  USING (
    public.current_dealer_id() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.cars c
      WHERE c.id::TEXT = car_images.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  )
  WITH CHECK (
    public.current_dealer_id() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.cars c
      WHERE c.id::TEXT = car_images.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );
DROP POLICY IF EXISTS "Dealers delete own car images" ON public.car_images;
CREATE POLICY "Dealers delete own car images" ON public.car_images
  FOR DELETE TO authenticated
  USING (
    public.current_dealer_id() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.cars c
      WHERE c.id::TEXT = car_images.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );
DROP POLICY IF EXISTS "Admins full access car images" ON public.car_images;
CREATE POLICY "Admins full access car images" ON public.car_images
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Public read active brands" ON public.car_brands;
CREATE POLICY "Public read active brands" ON public.car_brands FOR SELECT TO anon, authenticated USING (is_active = true);
DROP POLICY IF EXISTS "Admins full access brands" ON public.car_brands;
CREATE POLICY "Admins full access brands" ON public.car_brands FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Public read active models" ON public.car_models;
CREATE POLICY "Public read active models" ON public.car_models FOR SELECT TO anon, authenticated USING (is_active = true);
DROP POLICY IF EXISTS "Admins full access models" ON public.car_models;
CREATE POLICY "Admins full access models" ON public.car_models FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Public read active types" ON public.car_types;
CREATE POLICY "Public read active types" ON public.car_types FOR SELECT TO anon, authenticated USING (is_active = true);
DROP POLICY IF EXISTS "Admins full access types" ON public.car_types;
CREATE POLICY "Admins full access types" ON public.car_types FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

-- Dealers: PII locked down to owner dealer & admins; public uses public_dealers view
REVOKE ALL ON public.dealers FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dealers TO authenticated;
DROP POLICY IF EXISTS "Admins full access dealers" ON public.dealers;
CREATE POLICY "Admins full access dealers" ON public.dealers FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS "Dealers view own dealer row" ON public.dealers;
CREATE POLICY "Dealers view own dealer row" ON public.dealers FOR SELECT TO authenticated USING (public.current_dealer_id() IS NOT NULL AND id::TEXT = public.current_dealer_id()::TEXT);

DROP VIEW IF EXISTS public.public_dealers;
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
) NOT IN ('disapproved', 'suspended');

REVOKE ALL ON public.public_dealers FROM PUBLIC;
GRANT SELECT ON public.public_dealers TO anon, authenticated, service_role;

-- Inquiries: Public can submit; Admins & owning Dealers can read & update
REVOKE ALL ON public.buyer_inquiries FROM PUBLIC, anon;
GRANT INSERT ON public.buyer_inquiries TO anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON public.buyer_inquiries TO authenticated;
DROP POLICY IF EXISTS "Public insert inquiries" ON public.buyer_inquiries;
CREATE POLICY "Public insert inquiries" ON public.buyer_inquiries FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Admins full access inquiries" ON public.buyer_inquiries;
CREATE POLICY "Admins full access inquiries" ON public.buyer_inquiries FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

-- Car Hunt Requests: Public can submit; Admins can read & manage
REVOKE ALL ON public.car_hunt_requests FROM PUBLIC, anon;
GRANT INSERT ON public.car_hunt_requests TO anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON public.car_hunt_requests TO authenticated;
DROP POLICY IF EXISTS "Public can submit car hunt requests" ON public.car_hunt_requests;
CREATE POLICY "Public can submit car hunt requests" ON public.car_hunt_requests FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Admins full access car hunt requests" ON public.car_hunt_requests;
CREATE POLICY "Admins full access car hunt requests" ON public.car_hunt_requests FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

-- Sales & Commissions: Admin only
REVOKE ALL ON public.sales FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sales TO authenticated;
DROP POLICY IF EXISTS "Admins full access sales" ON public.sales;
CREATE POLICY "Admins full access sales" ON public.sales FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

REVOKE ALL ON public.commissions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.commissions TO authenticated;
DROP POLICY IF EXISTS "Admins full access commissions" ON public.commissions;
CREATE POLICY "Admins full access commissions" ON public.commissions FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

-- Commission Rules & Agreements RLS (Phase 4: Admin Commission Control)
ALTER TABLE public.commission_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_agreements ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.commission_rules FROM PUBLIC, anon;
GRANT SELECT ON public.commission_rules TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.commission_rules TO authenticated;

DROP POLICY IF EXISTS "Admins manage commission rules" ON public.commission_rules;
CREATE POLICY "Admins manage commission rules" ON public.commission_rules
  FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Public read active commission rules" ON public.commission_rules;
DO $$
DECLARE
  v_active_col TEXT;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'commission_rules' AND column_name = 'active'
  ) THEN
    v_active_col := 'active';
  ELSIF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'commission_rules' AND column_name = 'is_active'
  ) THEN
    v_active_col := 'is_active';
  END IF;

  IF v_active_col = 'active' THEN
    EXECUTE 'CREATE POLICY "Public read active commission rules" ON public.commission_rules FOR SELECT TO anon, authenticated USING (active = true)';
  ELSIF v_active_col = 'is_active' THEN
    EXECUTE 'CREATE POLICY "Public read active commission rules" ON public.commission_rules FOR SELECT TO anon, authenticated USING (is_active = true)';
  END IF;
END $$;

REVOKE ALL ON public.commission_agreements FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.commission_agreements TO authenticated;

DROP POLICY IF EXISTS "Admins manage commission agreements" ON public.commission_agreements;
CREATE POLICY "Admins manage commission agreements" ON public.commission_agreements
  FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Dealers read own agreement" ON public.commission_agreements;
CREATE POLICY "Dealers read own agreement" ON public.commission_agreements
  FOR SELECT TO authenticated USING (public.current_dealer_id() IS NOT NULL AND dealer_id::TEXT = public.current_dealer_id()::TEXT);

-- Seed Initial Commission Rules (Section 5 Tiers) using actual live id type (uuid vs text) and active/is_active column
DO $$
DECLARE
  v_active_col TEXT;
  v_id_type    TEXT;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'commission_rules' AND column_name = 'active'
  ) THEN
    v_active_col := 'active';
  ELSIF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'commission_rules' AND column_name = 'is_active'
  ) THEN
    v_active_col := 'is_active';
  END IF;

  SELECT c.data_type INTO v_id_type
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'commission_rules' AND c.column_name = 'id';

  IF v_active_col IS NOT NULL THEN
    IF v_id_type = 'uuid' THEN
      EXECUTE pg_catalog.format(
        $seed$
        INSERT INTO public.commission_rules (id, name, min_price, max_price, commission_percentage, fixed_fee, currency, %I)
        SELECT v.id::UUID, v.name, v.min_price, v.max_price, v.commission_percentage, v.fixed_fee, v.currency, v.is_act
        FROM (VALUES
          ('11111111-1111-4111-8111-000000000001', 'Tier 1 (₦5M - ₦10M)',  5000000::BIGINT,  9999999::BIGINT, 1.80::NUMERIC, 0::BIGINT, 'NGN', true),
          ('11111111-1111-4111-8111-000000000002', 'Tier 2 (₦10M - ₦20M)', 10000000::BIGINT, 19999999::BIGINT, 1.50::NUMERIC, 0::BIGINT, 'NGN', true),
          ('11111111-1111-4111-8111-000000000003', 'Tier 3 (₦20M - ₦30M)', 20000000::BIGINT, 29999999::BIGINT, 1.25::NUMERIC, 0::BIGINT, 'NGN', true),
          ('11111111-1111-4111-8111-000000000004', 'Tier 4 (₦30M - ₦50M)', 30000000::BIGINT, 49999999::BIGINT, 1.00::NUMERIC, 0::BIGINT, 'NGN', true),
          ('11111111-1111-4111-8111-000000000005', 'Tier 5 (₦50M+)',       50000000::BIGINT, NULL::BIGINT,     0.80::NUMERIC, 0::BIGINT, 'NGN', true)
        ) AS v(id, name, min_price, max_price, commission_percentage, fixed_fee, currency, is_act)
        WHERE NOT EXISTS (
          SELECT 1 FROM public.commission_rules existing
          WHERE existing.id = v.id::UUID
             OR pg_catalog.lower(existing.name) = pg_catalog.lower(v.name)
        )
        ON CONFLICT (id) DO NOTHING
        $seed$,
        v_active_col
      );
    ELSE
      EXECUTE pg_catalog.format(
        $seed$
        INSERT INTO public.commission_rules (id, name, min_price, max_price, commission_percentage, fixed_fee, currency, %I)
        SELECT v.id, v.name, v.min_price, v.max_price, v.commission_percentage, v.fixed_fee, v.currency, v.is_act
        FROM (VALUES
          ('crule-tier-1', 'Tier 1 (₦5M - ₦10M)',  5000000::BIGINT,  9999999::BIGINT, 1.80::NUMERIC, 0::BIGINT, 'NGN', true),
          ('crule-tier-2', 'Tier 2 (₦10M - ₦20M)', 10000000::BIGINT, 19999999::BIGINT, 1.50::NUMERIC, 0::BIGINT, 'NGN', true),
          ('crule-tier-3', 'Tier 3 (₦20M - ₦30M)', 20000000::BIGINT, 29999999::BIGINT, 1.25::NUMERIC, 0::BIGINT, 'NGN', true),
          ('crule-tier-4', 'Tier 4 (₦30M - ₦50M)', 30000000::BIGINT, 49999999::BIGINT, 1.00::NUMERIC, 0::BIGINT, 'NGN', true),
          ('crule-tier-5', 'Tier 5 (₦50M+)',       50000000::BIGINT, NULL::BIGINT,     0.80::NUMERIC, 0::BIGINT, 'NGN', true)
        ) AS v(id, name, min_price, max_price, commission_percentage, fixed_fee, currency, is_act)
        WHERE NOT EXISTS (
          SELECT 1 FROM public.commission_rules existing
          WHERE existing.id::TEXT = v.id
             OR pg_catalog.lower(existing.name) = pg_catalog.lower(v.name)
        )
        ON CONFLICT (id) DO NOTHING
        $seed$,
        v_active_col
      );
    END IF;
  END IF;
END $$;

-- Admin Users table: ENABLE (not FORCE) RLS so SECURITY DEFINER is_active_admin() works across all owner configs;
-- authenticated users can read their own authorization row by UUID only; active admins can manage
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_users FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_users TO authenticated;
DROP POLICY IF EXISTS "Self read admin authorization" ON public.admin_users;
CREATE POLICY "Self read admin authorization" ON public.admin_users
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());
DROP POLICY IF EXISTS "Admins manage admin users" ON public.admin_users;
CREATE POLICY "Admins manage admin users" ON public.admin_users
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- ==============================================================================
-- PHASE 3: DEALER OPERATIONS RLS POLICIES & FUNCTIONS
-- ==============================================================================

-- Dealer Inquiries: Dealer can read inquiries only for vehicles they own
DROP POLICY IF EXISTS "Dealers view inquiries for own cars" ON public.buyer_inquiries;
CREATE POLICY "Dealers view inquiries for own cars" ON public.buyer_inquiries
  FOR SELECT TO authenticated
  USING (
    public.current_dealer_id() IS NOT NULL AND
    EXISTS (
      SELECT 1 FROM public.cars c
      WHERE c.id::TEXT = buyer_inquiries.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );

-- Dealer Inquiries: Dealer can update inquiry status for their own vehicles
DROP POLICY IF EXISTS "Dealers update status on own inquiries" ON public.buyer_inquiries;
CREATE POLICY "Dealers update status on own inquiries" ON public.buyer_inquiries
  FOR UPDATE TO authenticated
  USING (
    public.current_dealer_id() IS NOT NULL AND
    EXISTS (
      SELECT 1 FROM public.cars c
      WHERE c.id::TEXT = buyer_inquiries.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  )
  WITH CHECK (
    public.current_dealer_id() IS NOT NULL AND
    EXISTS (
      SELECT 1 FROM public.cars c
      WHERE c.id::TEXT = buyer_inquiries.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );

-- Profiles, Verifications, Inspections, Viewings, Favorites, Saved Searches, Audit Logs, Notifications RLS
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_verifications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_inspections FORCE ROW LEVEL SECURITY;
ALTER TABLE public.viewings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.viewings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favorites FORCE ROW LEVEL SECURITY;
ALTER TABLE public.saved_searches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_searches FORCE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.profiles FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
CREATE POLICY "Users read own profile" ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid() OR public.is_active_admin());
DROP POLICY IF EXISTS "Users insert own profile" ON public.profiles;
CREATE POLICY "Users insert own profile" ON public.profiles FOR INSERT TO authenticated WITH CHECK (id = auth.uid());
DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid() OR public.is_active_admin()) WITH CHECK (id = auth.uid() OR public.is_active_admin());
DROP POLICY IF EXISTS "Admins delete profiles" ON public.profiles;
CREATE POLICY "Admins delete profiles" ON public.profiles FOR DELETE TO authenticated USING (public.is_active_admin());

REVOKE ALL ON public.vehicle_verifications FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vehicle_verifications TO authenticated;
DROP POLICY IF EXISTS "Admins full access vehicle verifications" ON public.vehicle_verifications;
CREATE POLICY "Admins full access vehicle verifications" ON public.vehicle_verifications FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS "Dealers read own vehicle verifications" ON public.vehicle_verifications;
CREATE POLICY "Dealers read own vehicle verifications" ON public.vehicle_verifications FOR SELECT TO authenticated USING (public.current_dealer_id() IS NOT NULL AND EXISTS (SELECT 1 FROM public.cars c WHERE c.id::TEXT = vehicle_verifications.car_id::TEXT AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT));

REVOKE ALL ON public.vehicle_inspections FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vehicle_inspections TO authenticated;
DROP POLICY IF EXISTS "Admins full access vehicle inspections" ON public.vehicle_inspections;
CREATE POLICY "Admins full access vehicle inspections" ON public.vehicle_inspections FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS "Dealers read own vehicle inspections" ON public.vehicle_inspections;
CREATE POLICY "Dealers read own vehicle inspections" ON public.vehicle_inspections FOR SELECT TO authenticated USING (public.current_dealer_id() IS NOT NULL AND EXISTS (SELECT 1 FROM public.cars c WHERE c.id::TEXT = vehicle_inspections.car_id::TEXT AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT));

REVOKE ALL ON public.viewings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.viewings TO authenticated;
DROP POLICY IF EXISTS "Admins full access viewings" ON public.viewings;
CREATE POLICY "Admins full access viewings" ON public.viewings FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS "Dealers view own car viewings" ON public.viewings;
CREATE POLICY "Dealers view own car viewings" ON public.viewings FOR SELECT TO authenticated USING (public.current_dealer_id() IS NOT NULL AND EXISTS (SELECT 1 FROM public.cars c WHERE c.id::TEXT = viewings.car_id::TEXT AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT));

REVOKE ALL ON public.favorites FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON public.favorites TO authenticated;
DROP POLICY IF EXISTS "Users manage own favorites" ON public.favorites;
CREATE POLICY "Users manage own favorites" ON public.favorites FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Admins read favorites" ON public.favorites;
CREATE POLICY "Admins read favorites" ON public.favorites FOR SELECT TO authenticated USING (public.is_active_admin());

REVOKE ALL ON public.saved_searches FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_searches TO authenticated;
DROP POLICY IF EXISTS "Users manage own saved searches" ON public.saved_searches;
CREATE POLICY "Users manage own saved searches" ON public.saved_searches FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Admins read saved searches" ON public.saved_searches;
CREATE POLICY "Admins read saved searches" ON public.saved_searches FOR SELECT TO authenticated USING (public.is_active_admin());

REVOKE ALL ON public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT ALL ON public.audit_logs TO service_role;
DROP POLICY IF EXISTS "Admins read audit logs" ON public.audit_logs;
CREATE POLICY "Admins read audit logs" ON public.audit_logs FOR SELECT TO authenticated USING (public.is_active_admin());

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

DROP TRIGGER IF EXISTS trg_prevent_audit_logs_mutation ON public.audit_logs;
CREATE TRIGGER trg_prevent_audit_logs_mutation
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_logs_mutation();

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
  IF current_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin', 'service_role')
     OR v_jwt_role = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL AND public.is_active_admin() THEN
    RETURN NEW;
  END IF;

  v_new_json := pg_catalog.to_jsonb(NEW);

  IF TG_OP = 'INSERT' THEN
    IF COALESCE((v_new_json->>'is_verified')::BOOLEAN, false) = true
       OR COALESCE((v_new_json->>'is_featured')::BOOLEAN, false) = true
       OR COALESCE((v_new_json->>'views_count')::INTEGER, 0) <> 0
       OR (v_new_json->>'inspection_score') IS NOT NULL
       OR NULLIF(pg_catalog.btrim(COALESCE(v_new_json->>'verified_by', '')), '') IS NOT NULL
       OR NULLIF(pg_catalog.btrim(COALESCE(v_new_json->>'verified_date', '')), '') IS NOT NULL THEN
      RAISE EXCEPTION 'Permission denied: only MANIFOLD administrators may set verification, featured, or view counter fields.'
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
      RAISE EXCEPTION 'Permission denied: dealers cannot modify admin-controlled vehicle fields.'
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

DO $$
BEGIN
  IF pg_catalog.to_regclass('public.dealer_business_profiles') IS NOT NULL THEN
    ALTER TABLE public.dealer_business_profiles ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.dealer_business_profiles FROM PUBLIC, anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.dealer_business_profiles TO authenticated;
    DROP POLICY IF EXISTS "Admins manage dealer business profiles" ON public.dealer_business_profiles;
    CREATE POLICY "Admins manage dealer business profiles" ON public.dealer_business_profiles
      FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
    DROP POLICY IF EXISTS "Dealers manage own business profile" ON public.dealer_business_profiles;
    CREATE POLICY "Dealers manage own business profile" ON public.dealer_business_profiles
      FOR ALL TO authenticated
      USING (public.current_dealer_id() IS NOT NULL AND dealer_id::TEXT = public.current_dealer_id()::TEXT)
      WITH CHECK (public.current_dealer_id() IS NOT NULL AND dealer_id::TEXT = public.current_dealer_id()::TEXT);
    CREATE INDEX IF NOT EXISTS idx_dealer_business_profiles_dealer_id ON public.dealer_business_profiles(dealer_id);
  END IF;

  IF pg_catalog.to_regclass('public.dealer_addresses') IS NOT NULL THEN
    ALTER TABLE public.dealer_addresses ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.dealer_addresses FROM PUBLIC, anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.dealer_addresses TO authenticated;
    DROP POLICY IF EXISTS "Admins manage dealer addresses" ON public.dealer_addresses;
    CREATE POLICY "Admins manage dealer addresses" ON public.dealer_addresses
      FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
    DROP POLICY IF EXISTS "Dealers manage own address" ON public.dealer_addresses;
    CREATE POLICY "Dealers manage own address" ON public.dealer_addresses
      FOR ALL TO authenticated
      USING (public.current_dealer_id() IS NOT NULL AND dealer_id::TEXT = public.current_dealer_id()::TEXT)
      WITH CHECK (public.current_dealer_id() IS NOT NULL AND dealer_id::TEXT = public.current_dealer_id()::TEXT);
    CREATE INDEX IF NOT EXISTS idx_dealer_addresses_dealer_id ON public.dealer_addresses(dealer_id);
  END IF;

  IF pg_catalog.to_regclass('public.dealer_accounts') IS NOT NULL THEN
    ALTER TABLE public.dealer_accounts ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.dealer_accounts FROM PUBLIC, anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.dealer_accounts TO authenticated;
    DROP POLICY IF EXISTS "Admins manage dealer accounts" ON public.dealer_accounts;
    CREATE POLICY "Admins manage dealer accounts" ON public.dealer_accounts
      FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
    DROP POLICY IF EXISTS "Dealers view own account" ON public.dealer_accounts;
    CREATE POLICY "Dealers view own account" ON public.dealer_accounts
      FOR SELECT TO authenticated
      USING (user_id = auth.uid() OR (public.current_dealer_id() IS NOT NULL AND dealer_id::TEXT = public.current_dealer_id()::TEXT) OR public.is_active_admin());
    CREATE INDEX IF NOT EXISTS idx_dealer_accounts_user_id ON public.dealer_accounts(user_id);
  END IF;
END $$;

DROP POLICY IF EXISTS "Dealers view own cars" ON public.cars;
CREATE POLICY "Dealers view own cars" ON public.cars
  FOR SELECT TO authenticated
  USING ((public.current_dealer_id() IS NOT NULL AND dealer_id::TEXT = public.current_dealer_id()::TEXT) OR public.is_active_admin());

DROP POLICY IF EXISTS "Dealers update own cars" ON public.cars;
CREATE POLICY "Dealers update own cars" ON public.cars
  FOR UPDATE TO authenticated
  USING (public.current_dealer_id() IS NOT NULL AND dealer_id::TEXT = public.current_dealer_id()::TEXT)
  WITH CHECK (
    public.current_dealer_id() IS NOT NULL AND
    dealer_id::TEXT = public.current_dealer_id()::TEXT AND
    pg_catalog.upper(COALESCE(status::TEXT, 'DRAFT')) IN ('DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'SOLD', 'ARCHIVED') AND
    (public.is_approved_dealer() OR pg_catalog.upper(COALESCE(status::TEXT, '')) IN ('DRAFT', 'ARCHIVED', 'SOLD'))
  );

DROP POLICY IF EXISTS "Dealers delete own cars" ON public.cars;
CREATE POLICY "Dealers delete own cars" ON public.cars
  FOR DELETE TO authenticated
  USING (public.current_dealer_id() IS NOT NULL AND dealer_id::TEXT = public.current_dealer_id()::TEXT);

-- Notifications: Strict isolation by user_id = auth.uid()
REVOKE ALL ON public.notifications FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON public.notifications TO authenticated;
DROP POLICY IF EXISTS "Users read own notifications" ON public.notifications;
CREATE POLICY "Users read own notifications" ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users update own notifications" ON public.notifications;
CREATE POLICY "Users update own notifications" ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Indexes for lightning queries (schema-guarded for optional legacy columns)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cars' AND column_name = 'slug') THEN
    CREATE INDEX IF NOT EXISTS idx_cars_slug ON public.cars(slug);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cars' AND column_name = 'status') THEN
    CREATE INDEX IF NOT EXISTS idx_cars_status ON public.cars(status);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cars' AND column_name = 'brand_id') THEN
    CREATE INDEX IF NOT EXISTS idx_cars_brand_id ON public.cars(brand_id);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cars' AND column_name = 'dealer_id') THEN
    CREATE INDEX IF NOT EXISTS idx_cars_dealer_id ON public.cars(dealer_id);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'admin_users' AND column_name = 'email') THEN
    CREATE INDEX IF NOT EXISTS idx_admin_users_email ON public.admin_users(email);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_buyer_inquiries_car_id ON public.buyer_inquiries(car_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_car_media_car_id ON public.car_media(car_id);
CREATE INDEX IF NOT EXISTS idx_car_images_car_id ON public.car_images(car_id);
CREATE INDEX IF NOT EXISTS idx_admin_users_uid ON public.admin_users(user_id);

-- ==============================================================================
-- Section 18: Market Intelligence Centre & Knowledge Base Schema
-- ==============================================================================

-- 18.1 Market Data Sources
CREATE TABLE IF NOT EXISTS public.market_data_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  base_url TEXT,
  source_type TEXT NOT NULL DEFAULT 'marketplace',
  trust_level TEXT NOT NULL DEFAULT 'unverified',
  is_active BOOLEAN DEFAULT true,
  crawl_enabled BOOLEAN DEFAULT false,
  crawl_frequency TEXT DEFAULT 'weekly',
  last_successful_fetch TIMESTAMPTZ,
  last_error TEXT,
  notes TEXT,
  settings JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 18.2 Market Data Submissions
CREATE TABLE IF NOT EXISTS public.market_data_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID REFERENCES public.market_data_sources(id) ON DELETE SET NULL,
  submission_type TEXT NOT NULL,
  raw_content TEXT,
  url TEXT,
  publisher TEXT,
  capture_date DATE DEFAULT CURRENT_DATE,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  items_count INTEGER DEFAULT 0,
  error_message TEXT,
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 18.3 Market Crawl Jobs
CREATE TABLE IF NOT EXISTS public.market_crawl_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID REFERENCES public.market_data_submissions(id) ON DELETE CASCADE,
  source_id UUID REFERENCES public.market_data_sources(id) ON DELETE SET NULL,
  target_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER DEFAULT 0,
  extracted_count INTEGER DEFAULT 0,
  last_error TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 18.4 Market Price Observations
CREATE TABLE IF NOT EXISTS public.market_price_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID REFERENCES public.market_data_submissions(id) ON DELETE SET NULL,
  source_id UUID REFERENCES public.market_data_sources(id) ON DELETE SET NULL,
  crawl_job_id UUID REFERENCES public.market_crawl_jobs(id) ON DELETE SET NULL,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  year INTEGER NOT NULL,
  trim TEXT,
  price NUMERIC NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  mileage INTEGER,
  mileage_unit TEXT DEFAULT 'km',
  condition TEXT NOT NULL DEFAULT 'Foreign Used',
  location TEXT,
  transmission TEXT,
  fuel_type TEXT,
  engine TEXT,
  vin TEXT,
  source_url TEXT,
  publisher TEXT,
  observed_at DATE DEFAULT CURRENT_DATE,
  confidence_score NUMERIC DEFAULT 0.85,
  status TEXT NOT NULL DEFAULT 'pending_review',
  rejection_reason TEXT,
  notes TEXT,
  is_synced_to_knowledge_base BOOLEAN DEFAULT false,
  knowledge_base_id UUID,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 18.5 Market Observation Revisions
CREATE TABLE IF NOT EXISTS public.market_observation_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  observation_id UUID NOT NULL REFERENCES public.market_price_observations(id) ON DELETE CASCADE,
  revised_by TEXT DEFAULT 'Administrator',
  change_summary TEXT,
  previous_state JSONB NOT NULL,
  new_state JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 18.6 Knowledge Base
CREATE TABLE IF NOT EXISTS public.knowledge_base (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT DEFAULT 'market_intelligence',
  status TEXT NOT NULL DEFAULT 'approved',
  metadata JSONB DEFAULT '{}'::jsonb,
  source_url TEXT,
  fts TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', title || ' ' || content)) STORED,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- RLS Configuration for Section 18
ALTER TABLE public.market_data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_data_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_crawl_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_price_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_observation_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_base ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.market_data_sources FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.market_data_submissions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.market_crawl_jobs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.market_price_observations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.market_observation_revisions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.knowledge_base FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.market_data_sources TO anon, authenticated;
GRANT SELECT ON public.market_price_observations TO anon, authenticated;
GRANT SELECT ON public.knowledge_base TO anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.market_data_sources TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.market_data_submissions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.market_crawl_jobs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.market_price_observations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.market_observation_revisions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.knowledge_base TO authenticated;

DROP POLICY IF EXISTS "Admins manage market sources" ON public.market_data_sources;
CREATE POLICY "Admins manage market sources" ON public.market_data_sources
  FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS "Public read active sources" ON public.market_data_sources;
CREATE POLICY "Public read active sources" ON public.market_data_sources
  FOR SELECT TO anon, authenticated USING (is_active = true);
DROP POLICY IF EXISTS "Admins manage market submissions" ON public.market_data_submissions;
CREATE POLICY "Admins manage market submissions" ON public.market_data_submissions
  FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS "Admins manage market crawl jobs" ON public.market_crawl_jobs;
CREATE POLICY "Admins manage market crawl jobs" ON public.market_crawl_jobs
  FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS "Admins manage market observations" ON public.market_price_observations;
CREATE POLICY "Admins manage market observations" ON public.market_price_observations
  FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS "Admins manage observation revisions" ON public.market_observation_revisions;
CREATE POLICY "Admins manage observation revisions" ON public.market_observation_revisions
  FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS "Admins manage knowledge base" ON public.knowledge_base;
CREATE POLICY "Admins manage knowledge base" ON public.knowledge_base
  FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Dealers view approved observations" ON public.market_price_observations;
CREATE POLICY "Dealers view approved observations" ON public.market_price_observations
  FOR SELECT TO anon, authenticated USING (status = 'approved');
DROP POLICY IF EXISTS "Public and dealers query knowledge base" ON public.knowledge_base;
CREATE POLICY "Public and dealers query knowledge base" ON public.knowledge_base
  FOR SELECT TO anon, authenticated USING (status = 'approved');

