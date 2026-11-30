-- ==============================================================================
-- MANIFOLD — Phase 2A Transactional PostgreSQL RLS & Trigger Verification Suite
-- ==============================================================================
-- Purpose:
--   Verifies real PostgreSQL RLS policies, table grants, SECURITY DEFINER
--   functions, triggers, and cross-role isolation across:
--     1. anon
--     2. authenticated player (non-admin)
--     3. authenticated approved dealer A
--     4. authenticated approved dealer B (cross-dealer isolation)
--     5. authenticated editor & inspector (non-admin role escalation denial)
--     6. suspended admin & non-admin privilege escalation denial (valid UUIDs only; zero user_id IS NULL inserts)
--     7. authenticated active admin (intended admin ops + audit_logs immutability)
--     8. service_role
--
-- Safety:
--   Wrapped completely in BEGIN; ... ROLLBACK; so ZERO test records persist
--   and NO real user receives administrator privileges outside the transaction.
--   Run against a STAGING / development PostgreSQL database after applying
--   src/db/security-hardening-phase2a.sql.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  -- Deterministic valid Supabase Auth UUIDs (isolated & rolled back at end)
  v_player_uid           UUID := '10000000-0000-4000-8000-000000000001'::UUID;
  v_dealer_a_uid         UUID := '10000000-0000-4000-8000-000000000002'::UUID;
  v_dealer_b_uid         UUID := '10000000-0000-4000-8000-000000000003'::UUID;
  v_editor_uid           UUID := '10000000-0000-4000-8000-000000000004'::UUID;
  v_inspector_uid        UUID := '10000000-0000-4000-8000-000000000005'::UUID;
  v_admin_uid            UUID := '10000000-0000-4000-8000-000000000006'::UUID;
  v_suspended_admin_uid  UUID := '10000000-0000-4000-8000-000000000007'::UUID;
  v_non_admin_uid        UUID := '10000000-0000-4000-8000-000000000008'::UUID;

  -- Valid UUID-format strings cast cleanly to BOTH uuid and text columns via EXECUTE format(%L)
  v_dealer_a_id          TEXT := '30000000-0000-4000-8000-00000000000a';
  v_dealer_b_id          TEXT := '30000000-0000-4000-8000-00000000000b';

  v_car_a_pub            TEXT := '40000000-0000-4000-8000-000000000001';
  v_car_a_draft          TEXT := '40000000-0000-4000-8000-000000000002';
  v_car_a_new            TEXT := '40000000-0000-4000-8000-000000000003';
  v_car_b_draft          TEXT := '40000000-0000-4000-8000-000000000004';
  v_car_player_illegal   TEXT := '40000000-0000-4000-8000-000000000005';

  v_media_a_pub          TEXT := '50000000-0000-4000-8000-000000000001';
  v_media_a_draft        TEXT := '50000000-0000-4000-8000-000000000002';
  v_media_a_new          TEXT := '50000000-0000-4000-8000-000000000003';

  v_img_a_pub            TEXT := '60000000-0000-4000-8000-000000000001';
  v_img_a_draft          TEXT := '60000000-0000-4000-8000-000000000002';
  v_img_a_new            TEXT := '60000000-0000-4000-8000-000000000003';
  v_img_b_hijack         TEXT := '60000000-0000-4000-8000-000000000004';

  v_verif_a_id           TEXT := '70000000-0000-4000-8000-000000000001';
  v_insp_a_id            TEXT := '80000000-0000-4000-8000-000000000001';
  v_viewing_a_id         TEXT := '90000000-0000-4000-8000-000000000001';
  v_audit_id             UUID := '20000000-0000-4000-8000-000000000001'::UUID;

  v_obj_a_pub            TEXT;
  v_obj_a_draft          TEXT;
  v_obj_b_draft          TEXT;
  v_has_storage          BOOLEAN := false;

  v_has_admin_email      BOOLEAN := false;
  v_has_admin_name       BOOLEAN := false;
  v_has_prof_email       BOOLEAN := false;
  v_has_prof_name        BOOLEAN := false;
  v_has_prof_phone       BOOLEAN := false;
  v_has_dlr_name         BOOLEAN := false;
  v_has_dlr_biz          BOOLEAN := false;
  v_has_dlr_slug         BOOLEAN := false;
  v_has_dlr_status       BOOLEAN := false;
  v_has_dlr_lstatus      BOOLEAN := false;
  v_has_car_slug         BOOLEAN := false;
  v_has_car_make         BOOLEAN := false;
  v_has_car_model        BOOLEAN := false;
  v_has_verif            BOOLEAN := false;
  v_has_insp             BOOLEAN := false;
  v_has_viewings         BOOLEAN := false;
  v_has_favorites        BOOLEAN := false;
  v_has_saved_searches   BOOLEAN := false;
  v_has_audit_logs       BOOLEAN := false;
  v_admin_user_id_null   TEXT;

  v_col                  TEXT;
  v_dlr_cols             TEXT[] := ARRAY[]::TEXT[];
  v_dlr_vals_a           TEXT[] := ARRAY[]::TEXT[];
  v_dlr_vals_b           TEXT[] := ARRAY[]::TEXT[];
  v_opt_cols             TEXT[];
  v_opt_vals             TEXT[];
  v_seeded_verif         BOOLEAN := false;
  v_seeded_insp          BOOLEAN := false;
  v_seeded_viewing       BOOLEAN := false;
  v_seeded_fav           BOOLEAN := false;
  v_seeded_audit         BOOLEAN := false;
  v_cm_media_type        TEXT;
  v_cm_video_type        TEXT;
  v_cm_status_pub        TEXT;
  v_cm_status_draft      TEXT;
  v_count                INTEGER;
  v_bool                 BOOLEAN;
  v_bypass_count         INTEGER;
  v_cur_dealer_ret       TEXT;
  v_storage_policies     TEXT := 'none';
BEGIN
  -- ----------------------------------------------------------------------------
  -- 0. Verify no unsafe USING (true) SELECT/UPDATE/DELETE/ALL policies remain
  --    and verify admin_users.user_id NOT NULL constraint & current_dealer_id() type
  -- ----------------------------------------------------------------------------
  SELECT COUNT(*) INTO v_bypass_count
  FROM pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename IN (
      'admin_users', 'dealers', 'profiles', 'vehicle_verifications',
      'vehicle_inspections', 'viewings', 'favorites', 'saved_searches',
      'audit_logs', 'cars', 'car_media', 'car_images',
      'sales', 'commissions', 'commission_rules', 'knowledge_base'
    )
    AND p.cmd IN ('SELECT', 'UPDATE', 'DELETE', 'ALL')
    AND (
      p.qual IS NULL
      OR pg_catalog.btrim(p.qual) = 'true'
      OR pg_catalog.btrim(p.qual) = '(true)'
    );

  IF v_bypass_count > 0 THEN
    RAISE EXCEPTION 'Phase 2A verification FAILED: found % permissive USING(true) policy/policies on hardened tables', v_bypass_count;
  END IF;

  SELECT pg_catalog.format_type(p.prorettype, NULL)
  INTO v_cur_dealer_ret
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'current_dealer_id'
    AND p.pronargs = 0;

  IF v_cur_dealer_ret IS NULL THEN
    RAISE EXCEPTION 'Phase 2A verification FAILED: public.current_dealer_id() is missing';
  END IF;

  SELECT c.is_nullable INTO v_admin_user_id_null
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'admin_users' AND c.column_name = 'user_id';

  IF v_admin_user_id_null IS NULL THEN
    RAISE EXCEPTION 'Phase 2A verification FAILED: public.admin_users.user_id column missing';
  END IF;

  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='admin_users' AND column_name='email') INTO v_has_admin_email;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='admin_users' AND column_name='name') INTO v_has_admin_name;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name='email') INTO v_has_prof_email;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name='full_name') INTO v_has_prof_name;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name='phone') INTO v_has_prof_phone;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='dealers' AND column_name='name') INTO v_has_dlr_name;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='dealers' AND column_name='business_name') INTO v_has_dlr_biz;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='dealers' AND column_name='slug') INTO v_has_dlr_slug;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='dealers' AND column_name='dealer_status') INTO v_has_dlr_status;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='dealers' AND column_name='status') INTO v_has_dlr_lstatus;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='cars' AND column_name='slug') INTO v_has_car_slug;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='cars' AND column_name='make') INTO v_has_car_make;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='cars' AND column_name='model') INTO v_has_car_model;

  v_has_verif          := (pg_catalog.to_regclass('public.vehicle_verifications') IS NOT NULL);
  v_has_insp           := (pg_catalog.to_regclass('public.vehicle_inspections') IS NOT NULL);
  v_has_viewings       := (pg_catalog.to_regclass('public.viewings') IS NOT NULL);
  v_has_favorites      := (pg_catalog.to_regclass('public.favorites') IS NOT NULL);
  v_has_saved_searches := (pg_catalog.to_regclass('public.saved_searches') IS NOT NULL);
  v_has_audit_logs     := (pg_catalog.to_regclass('public.audit_logs') IS NOT NULL);

  -- Resolve live enum or text values for public.car_media (handles enum video_type / media_type / status drift)
  SELECT COALESCE(
    (
      SELECT e.enumlabel
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
      JOIN pg_catalog.pg_enum e ON e.enumtypid = t.oid
      WHERE a.attrelid = 'public.car_media'::regclass
        AND a.attname = 'media_type'
        AND NOT a.attisdropped
        AND t.typtype = 'e'
      ORDER BY CASE WHEN e.enumlabel IN ('youtube_video', 'video', 'youtube') THEN 0 ELSE 1 END, e.enumsortorder
      LIMIT 1
    ),
    'youtube_video'
  ) INTO v_cm_media_type;

  SELECT COALESCE(
    (
      SELECT e.enumlabel
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
      JOIN pg_catalog.pg_enum e ON e.enumtypid = t.oid
      WHERE a.attrelid = 'public.car_media'::regclass
        AND a.attname = 'video_type'
        AND NOT a.attisdropped
        AND t.typtype = 'e'
      ORDER BY CASE WHEN e.enumlabel IN ('full_review', 'Car Review', 'walkaround', 'Car Walkaround') THEN 0 ELSE 1 END, e.enumsortorder
      LIMIT 1
    ),
    'full_review'
  ) INTO v_cm_video_type;

  SELECT COALESCE(
    (
      SELECT e.enumlabel
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
      JOIN pg_catalog.pg_enum e ON e.enumtypid = t.oid
      WHERE a.attrelid = 'public.car_media'::regclass
        AND a.attname = 'status'
        AND NOT a.attisdropped
        AND t.typtype = 'e'
      ORDER BY CASE WHEN pg_catalog.lower(e.enumlabel) = 'published' THEN 0 ELSE 1 END, e.enumsortorder
      LIMIT 1
    ),
    'published'
  ) INTO v_cm_status_pub;

  SELECT COALESCE(
    (
      SELECT e.enumlabel
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
      JOIN pg_catalog.pg_enum e ON e.enumtypid = t.oid
      WHERE a.attrelid = 'public.car_media'::regclass
        AND a.attname = 'status'
        AND NOT a.attisdropped
        AND t.typtype = 'e'
      ORDER BY CASE WHEN pg_catalog.lower(e.enumlabel) = 'draft' THEN 0 ELSE 1 END, e.enumsortorder
      LIMIT 1
    ),
    'draft'
  ) INTO v_cm_status_draft;

  -- ----------------------------------------------------------------------------
  -- 1. Seed ephemeral test personas & fixtures (valid non-null Auth UUIDs; rolled back)
  -- ----------------------------------------------------------------------------
  INSERT INTO auth.users (id, email, aud, role, encrypted_password, email_confirmed_at, created_at, updated_at)
  VALUES
    (v_player_uid,          'player.phase2a@test.manifold.ng',          'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_dealer_a_uid,        'dealera.phase2a@test.manifold.ng',         'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_dealer_b_uid,        'dealerb.phase2a@test.manifold.ng',         'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_editor_uid,          'editor.phase2a@test.manifold.ng',          'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_inspector_uid,       'inspector.phase2a@test.manifold.ng',       'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_admin_uid,           'admin.phase2a@test.manifold.ng',           'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_suspended_admin_uid, 'suspended.admin.phase2a@test.manifold.ng', 'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_non_admin_uid,       'nonadmin.phase2a@test.manifold.ng',        'authenticated', 'authenticated', '', NOW(), NOW(), NOW())
  ON CONFLICT (id) DO NOTHING;

  IF pg_catalog.to_regclass('public.profiles') IS NOT NULL THEN
    IF v_has_prof_email AND v_has_prof_name AND v_has_prof_phone THEN
      INSERT INTO public.profiles (id, email, full_name, phone)
      VALUES
        (v_player_uid,          'player.phase2a@test.manifold.ng',          'Phase2A Player',          '+2348000000001'),
        (v_dealer_a_uid,        'dealera.phase2a@test.manifold.ng',         'Phase2A Dealer A',        '+2348000000002'),
        (v_dealer_b_uid,        'dealerb.phase2a@test.manifold.ng',         'Phase2A Dealer B',        '+2348000000003'),
        (v_editor_uid,          'editor.phase2a@test.manifold.ng',          'Phase2A Editor',          '+2348000000004'),
        (v_inspector_uid,       'inspector.phase2a@test.manifold.ng',       'Phase2A Inspector',       '+2348000000005'),
        (v_admin_uid,           'admin.phase2a@test.manifold.ng',           'Phase2A Admin',           '+2348000000006'),
        (v_suspended_admin_uid, 'suspended.admin.phase2a@test.manifold.ng', 'Phase2A Suspended Admin', '+2348000000007'),
        (v_non_admin_uid,       'nonadmin.phase2a@test.manifold.ng',        'Phase2A Non-Admin',       '+2348000000008')
      ON CONFLICT (id) DO NOTHING;
    ELSIF v_has_prof_email THEN
      INSERT INTO public.profiles (id, email)
      VALUES
        (v_player_uid,          'player.phase2a@test.manifold.ng'),
        (v_dealer_a_uid,        'dealera.phase2a@test.manifold.ng'),
        (v_dealer_b_uid,        'dealerb.phase2a@test.manifold.ng'),
        (v_editor_uid,          'editor.phase2a@test.manifold.ng'),
        (v_inspector_uid,       'inspector.phase2a@test.manifold.ng'),
        (v_admin_uid,           'admin.phase2a@test.manifold.ng'),
        (v_suspended_admin_uid, 'suspended.admin.phase2a@test.manifold.ng'),
        (v_non_admin_uid,       'nonadmin.phase2a@test.manifold.ng')
      ON CONFLICT (id) DO NOTHING;
    ELSE
      INSERT INTO public.profiles (id)
      VALUES
        (v_player_uid), (v_dealer_a_uid), (v_dealer_b_uid), (v_editor_uid),
        (v_inspector_uid), (v_admin_uid), (v_suspended_admin_uid), (v_non_admin_uid)
      ON CONFLICT (id) DO NOTHING;
    END IF;
  END IF;

  -- Seed admin_users strictly with valid non-null user_id UUIDs (NEVER user_id = NULL)
  IF v_has_admin_email AND v_has_admin_name THEN
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_editor_uid) THEN
      INSERT INTO public.admin_users (user_id, email, name, role, status)
      VALUES (v_editor_uid, 'editor.phase2a@test.manifold.ng', 'Phase2A Editor', 'editor', 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_inspector_uid) THEN
      INSERT INTO public.admin_users (user_id, email, name, role, status)
      VALUES (v_inspector_uid, 'inspector.phase2a@test.manifold.ng', 'Phase2A Inspector', 'inspector', 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_admin_uid) THEN
      INSERT INTO public.admin_users (user_id, email, name, role, status)
      VALUES (v_admin_uid, 'admin.phase2a@test.manifold.ng', 'Phase2A Admin', 'admin', 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_suspended_admin_uid) THEN
      INSERT INTO public.admin_users (user_id, email, name, role, status)
      VALUES (v_suspended_admin_uid, 'suspended.admin.phase2a@test.manifold.ng', 'Phase2A Suspended Admin', 'admin', 'suspended');
    END IF;
  ELSIF v_has_admin_name THEN
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_editor_uid) THEN
      INSERT INTO public.admin_users (user_id, name, role, status)
      VALUES (v_editor_uid, 'Phase2A Editor', 'editor', 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_inspector_uid) THEN
      INSERT INTO public.admin_users (user_id, name, role, status)
      VALUES (v_inspector_uid, 'Phase2A Inspector', 'inspector', 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_admin_uid) THEN
      INSERT INTO public.admin_users (user_id, name, role, status)
      VALUES (v_admin_uid, 'Phase2A Admin', 'admin', 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_suspended_admin_uid) THEN
      INSERT INTO public.admin_users (user_id, name, role, status)
      VALUES (v_suspended_admin_uid, 'Phase2A Suspended Admin', 'admin', 'suspended');
    END IF;
  ELSIF v_has_admin_email THEN
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_editor_uid) THEN
      INSERT INTO public.admin_users (user_id, email, role, status)
      VALUES (v_editor_uid, 'editor.phase2a@test.manifold.ng', 'editor', 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_inspector_uid) THEN
      INSERT INTO public.admin_users (user_id, email, role, status)
      VALUES (v_inspector_uid, 'inspector.phase2a@test.manifold.ng', 'inspector', 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_admin_uid) THEN
      INSERT INTO public.admin_users (user_id, email, role, status)
      VALUES (v_admin_uid, 'admin.phase2a@test.manifold.ng', 'admin', 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_suspended_admin_uid) THEN
      INSERT INTO public.admin_users (user_id, email, role, status)
      VALUES (v_suspended_admin_uid, 'suspended.admin.phase2a@test.manifold.ng', 'admin', 'suspended');
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_editor_uid) THEN
      INSERT INTO public.admin_users (user_id, role, status)
      VALUES (v_editor_uid, 'editor', 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_inspector_uid) THEN
      INSERT INTO public.admin_users (user_id, role, status)
      VALUES (v_inspector_uid, 'inspector', 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_admin_uid) THEN
      INSERT INTO public.admin_users (user_id, role, status)
      VALUES (v_admin_uid, 'admin', 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_suspended_admin_uid) THEN
      INSERT INTO public.admin_users (user_id, role, status)
      VALUES (v_suspended_admin_uid, 'admin', 'suspended');
    END IF;
  END IF;

  -- Dynamically build public.dealers seed from actual live columns (handles NOT NULL business_name, name, slug, dealer_status, status, etc.)
  FOR v_col IN
    SELECT c.column_name
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'dealers'
      AND c.column_name IN (
        'id', 'business_name', 'name', 'slug', 'contact_name', 'phone', 'email',
        'address', 'city', 'state', 'country', 'is_verified', 'is_active',
        'dealer_status', 'status', 'joined_year'
      )
    ORDER BY c.ordinal_position
  LOOP
    v_dlr_cols := array_append(v_dlr_cols, pg_catalog.quote_ident(v_col));
    IF v_col = 'id' THEN
      v_dlr_vals_a := array_append(v_dlr_vals_a, pg_catalog.quote_literal(v_dealer_a_id));
      v_dlr_vals_b := array_append(v_dlr_vals_b, pg_catalog.quote_literal(v_dealer_b_id));
    ELSIF v_col IN ('business_name', 'name') THEN
      v_dlr_vals_a := array_append(v_dlr_vals_a, pg_catalog.quote_literal('Phase2A Motors A'));
      v_dlr_vals_b := array_append(v_dlr_vals_b, pg_catalog.quote_literal('Phase2A Motors B'));
    ELSIF v_col = 'slug' THEN
      v_dlr_vals_a := array_append(v_dlr_vals_a, pg_catalog.quote_literal('phase2a-motors-a'));
      v_dlr_vals_b := array_append(v_dlr_vals_b, pg_catalog.quote_literal('phase2a-motors-b'));
    ELSIF v_col = 'contact_name' THEN
      v_dlr_vals_a := array_append(v_dlr_vals_a, pg_catalog.quote_literal('Phase2A Contact A'));
      v_dlr_vals_b := array_append(v_dlr_vals_b, pg_catalog.quote_literal('Phase2A Contact B'));
    ELSIF v_col = 'phone' THEN
      v_dlr_vals_a := array_append(v_dlr_vals_a, pg_catalog.quote_literal('+2348091111111'));
      v_dlr_vals_b := array_append(v_dlr_vals_b, pg_catalog.quote_literal('+2348092222222'));
    ELSIF v_col = 'email' THEN
      v_dlr_vals_a := array_append(v_dlr_vals_a, pg_catalog.quote_literal('pii-a@dealer.ng'));
      v_dlr_vals_b := array_append(v_dlr_vals_b, pg_catalog.quote_literal('pii-b@dealer.ng'));
    ELSIF v_col = 'address' THEN
      v_dlr_vals_a := array_append(v_dlr_vals_a, pg_catalog.quote_literal('14 Admiralty Way'));
      v_dlr_vals_b := array_append(v_dlr_vals_b, pg_catalog.quote_literal('22 Allen Ave'));
    ELSIF v_col = 'city' THEN
      v_dlr_vals_a := array_append(v_dlr_vals_a, pg_catalog.quote_literal('Lekki'));
      v_dlr_vals_b := array_append(v_dlr_vals_b, pg_catalog.quote_literal('Ikeja'));
    ELSIF v_col IN ('state', 'country') THEN
      v_dlr_vals_a := array_append(v_dlr_vals_a, pg_catalog.quote_literal(CASE WHEN v_col = 'state' THEN 'Lagos' ELSE 'Nigeria' END));
      v_dlr_vals_b := array_append(v_dlr_vals_b, pg_catalog.quote_literal(CASE WHEN v_col = 'state' THEN 'Lagos' ELSE 'Nigeria' END));
    ELSIF v_col IN ('is_verified', 'is_active') THEN
      v_dlr_vals_a := array_append(v_dlr_vals_a, 'true');
      v_dlr_vals_b := array_append(v_dlr_vals_b, 'true');
    ELSIF v_col IN ('dealer_status', 'status') THEN
      v_dlr_vals_a := array_append(v_dlr_vals_a, pg_catalog.quote_literal('approved'));
      v_dlr_vals_b := array_append(v_dlr_vals_b, pg_catalog.quote_literal('approved'));
    ELSIF v_col = 'joined_year' THEN
      v_dlr_vals_a := array_append(v_dlr_vals_a, '2024');
      v_dlr_vals_b := array_append(v_dlr_vals_b, '2024');
    END IF;
  END LOOP;

  EXECUTE format(
    'INSERT INTO public.dealers (%s) VALUES (%s), (%s) ON CONFLICT (id) DO NOTHING',
    pg_catalog.array_to_string(v_dlr_cols, ', '),
    pg_catalog.array_to_string(v_dlr_vals_a, ', '),
    pg_catalog.array_to_string(v_dlr_vals_b, ', ')
  );

  EXECUTE format(
    'INSERT INTO public.dealer_accounts (user_id, dealer_id, account_status, onboarding_status)
     VALUES (%L, %L, %L, %L), (%L, %L, %L, %L)
     ON CONFLICT DO NOTHING',
    v_dealer_a_uid, v_dealer_a_id, 'active', 'completed',
    v_dealer_b_uid, v_dealer_b_id, 'active', 'completed'
  );

  IF v_has_car_slug AND v_has_car_make AND v_has_car_model THEN
    EXECUTE format(
      'INSERT INTO public.cars (id, slug, title, make, model, dealer_id, year, price, location, status, is_verified, is_featured, views_count)
       VALUES (%L, %L, %L, %L, %L, %L, 2024, 55000000, %L, %L, true, false, 12),
              (%L, %L, %L, %L, %L, %L, 2024, 45000000, %L, %L, false, false, 0),
              (%L, %L, %L, %L, %L, %L, 2024, 48000000, %L, %L, false, false, 0)
       ON CONFLICT (id) DO NOTHING',
      v_car_a_pub,   'phase2a-a-pub',   'Phase2A Published A', 'Lexus', 'RX350', v_dealer_a_id, 'Lekki', 'PUBLISHED',
      v_car_a_draft, 'phase2a-a-draft', 'Phase2A Draft A',     'Lexus', 'GX460', v_dealer_a_id, 'Lekki', 'DRAFT',
      v_car_b_draft, 'phase2a-b-draft', 'Phase2A Draft B',     'Toyota', 'Land Cruiser', v_dealer_b_id, 'Ikeja', 'DRAFT'
    );
  ELSIF v_has_car_slug THEN
    EXECUTE format(
      'INSERT INTO public.cars (id, slug, title, dealer_id, year, price, location, status, is_verified, is_featured, views_count)
       VALUES (%L, %L, %L, %L, 2024, 55000000, %L, %L, true, false, 12),
              (%L, %L, %L, %L, 2024, 45000000, %L, %L, false, false, 0),
              (%L, %L, %L, %L, 2024, 48000000, %L, %L, false, false, 0)
       ON CONFLICT (id) DO NOTHING',
      v_car_a_pub,   'phase2a-a-pub',   'Phase2A Published A', v_dealer_a_id, 'Lekki', 'PUBLISHED',
      v_car_a_draft, 'phase2a-a-draft', 'Phase2A Draft A',     v_dealer_a_id, 'Lekki', 'DRAFT',
      v_car_b_draft, 'phase2a-b-draft', 'Phase2A Draft B',     v_dealer_b_id, 'Ikeja', 'DRAFT'
    );
  ELSE
    EXECUTE format(
      'INSERT INTO public.cars (id, title, dealer_id, year, price, location, status, is_verified, is_featured, views_count)
       VALUES (%L, %L, %L, 2024, 55000000, %L, %L, true, false, 12),
              (%L, %L, %L, 2024, 45000000, %L, %L, false, false, 0),
              (%L, %L, %L, 2024, 48000000, %L, %L, false, false, 0)
       ON CONFLICT (id) DO NOTHING',
      v_car_a_pub,   'Phase2A Published A', v_dealer_a_id, 'Lekki', 'PUBLISHED',
      v_car_a_draft, 'Phase2A Draft A',     v_dealer_a_id, 'Lekki', 'DRAFT',
      v_car_b_draft, 'Phase2A Draft B',     v_dealer_b_id, 'Ikeja', 'DRAFT'
    );
  END IF;

  EXECUTE format(
    'INSERT INTO public.car_media (id, car_id, media_type, video_type, title, youtube_url, youtube_video_id, status)
     VALUES (%L, %L, %L, %L, %L, %L, %L, %L),
            (%L, %L, %L, %L, %L, %L, %L, %L)
     ON CONFLICT (id) DO NOTHING',
    v_media_a_pub,   v_car_a_pub,   v_cm_media_type, v_cm_video_type, 'Pub Video',   'https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ', v_cm_status_pub,
    v_media_a_draft, v_car_a_draft, v_cm_media_type, v_cm_video_type, 'Draft Video', 'https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ', v_cm_status_pub
  );

  EXECUTE format(
    'INSERT INTO public.car_images (id, car_id, image_url, position, is_primary)
     VALUES (%L, %L, %L, 1, true),
            (%L, %L, %L, 1, true)
     ON CONFLICT (id) DO NOTHING',
    v_img_a_pub,   v_car_a_pub,   'https://example.invalid/pub.webp',
    v_img_a_draft, v_car_a_draft, 'https://example.invalid/draft.webp'
  );

  IF v_has_verif THEN
    v_opt_cols := ARRAY[]::TEXT[];
    v_opt_vals := ARRAY[]::TEXT[];
    FOR v_col IN
      SELECT c.column_name FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'vehicle_verifications'
        AND c.column_name IN (
          'id', 'car_id', 'dealer_id', 'is_verified', 'dealer_verified',
          'vehicle_physically_seen', 'video_reviewed', 'price_confirmed',
          'vin_checked', 'inspection_score', 'verified_by', 'status', 'notes'
        )
      ORDER BY c.ordinal_position
    LOOP
      v_opt_cols := array_append(v_opt_cols, pg_catalog.quote_ident(v_col));
      IF v_col = 'id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_verif_a_id));
      ELSIF v_col = 'car_id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_car_a_draft));
      ELSIF v_col = 'dealer_id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_dealer_a_id));
      ELSIF v_col IN ('is_verified', 'dealer_verified', 'vehicle_physically_seen', 'video_reviewed', 'price_confirmed', 'vin_checked') THEN v_opt_vals := array_append(v_opt_vals, 'true');
      ELSIF v_col = 'inspection_score' THEN v_opt_vals := array_append(v_opt_vals, '94');
      ELSIF v_col = 'verified_by' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('MANIFOLD QA'));
      ELSIF v_col = 'status' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('verified'));
      ELSIF v_col = 'notes' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('Phase 2A RLS probe'));
      END IF;
    END LOOP;
    IF array_length(v_opt_cols, 1) >= 2 THEN
      BEGIN
        EXECUTE format(
          'INSERT INTO public.vehicle_verifications (%s) VALUES (%s) ON CONFLICT DO NOTHING',
          pg_catalog.array_to_string(v_opt_cols, ', '),
          pg_catalog.array_to_string(v_opt_vals, ', ')
        );
        v_seeded_verif := true;
      EXCEPTION WHEN OTHERS THEN
        v_seeded_verif := false;
      END;
    END IF;
  END IF;

  IF v_has_insp THEN
    v_opt_cols := ARRAY[]::TEXT[];
    v_opt_vals := ARRAY[]::TEXT[];
    FOR v_col IN
      SELECT c.column_name FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'vehicle_inspections'
        AND c.column_name IN (
          'id', 'car_id', 'dealer_id', 'inspector_name', 'overall_score',
          'engine_score', 'transmission_score', 'electrical_score', 'body_frame_score', 'status', 'notes'
        )
      ORDER BY c.ordinal_position
    LOOP
      v_opt_cols := array_append(v_opt_cols, pg_catalog.quote_ident(v_col));
      IF v_col = 'id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_insp_a_id));
      ELSIF v_col = 'car_id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_car_a_draft));
      ELSIF v_col = 'dealer_id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_dealer_a_id));
      ELSIF v_col = 'inspector_name' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('MANIFOLD QA'));
      ELSIF v_col IN ('overall_score', 'engine_score', 'transmission_score', 'electrical_score', 'body_frame_score') THEN v_opt_vals := array_append(v_opt_vals, '94');
      ELSIF v_col = 'status' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('completed'));
      ELSIF v_col = 'notes' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('Phase 2A RLS probe'));
      END IF;
    END LOOP;
    IF array_length(v_opt_cols, 1) >= 2 THEN
      BEGIN
        EXECUTE format(
          'INSERT INTO public.vehicle_inspections (%s) VALUES (%s) ON CONFLICT DO NOTHING',
          pg_catalog.array_to_string(v_opt_cols, ', '),
          pg_catalog.array_to_string(v_opt_vals, ', ')
        );
        v_seeded_insp := true;
      EXCEPTION WHEN OTHERS THEN
        v_seeded_insp := false;
      END;
    END IF;
  END IF;

  IF v_has_viewings THEN
    v_opt_cols := ARRAY[]::TEXT[];
    v_opt_vals := ARRAY[]::TEXT[];
    FOR v_col IN
      SELECT c.column_name FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'viewings'
        AND c.column_name IN (
          'id', 'car_id', 'dealer_id', 'user_id', 'viewing_date',
          'scheduled_date', 'scheduled_at', 'location', 'supervised_by', 'status'
        )
      ORDER BY c.ordinal_position
    LOOP
      v_opt_cols := array_append(v_opt_cols, pg_catalog.quote_ident(v_col));
      IF v_col = 'id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_viewing_a_id));
      ELSIF v_col = 'car_id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_car_a_pub));
      ELSIF v_col = 'dealer_id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_dealer_a_id));
      ELSIF v_col = 'user_id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_player_uid::TEXT));
      ELSIF v_col IN ('viewing_date', 'scheduled_date', 'scheduled_at') THEN v_opt_vals := array_append(v_opt_vals, 'NOW() + INTERVAL ''2 days''');
      ELSIF v_col = 'location' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('Lekki Phase 1'));
      ELSIF v_col = 'supervised_by' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('MANIFOLD Field Unit'));
      ELSIF v_col = 'status' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('scheduled'));
      END IF;
    END LOOP;
    IF array_length(v_opt_cols, 1) >= 2 THEN
      BEGIN
        EXECUTE format(
          'INSERT INTO public.viewings (%s) VALUES (%s) ON CONFLICT DO NOTHING',
          pg_catalog.array_to_string(v_opt_cols, ', '),
          pg_catalog.array_to_string(v_opt_vals, ', ')
        );
        v_seeded_viewing := true;
      EXCEPTION WHEN OTHERS THEN
        v_seeded_viewing := false;
      END;
    END IF;
  END IF;

  IF v_has_favorites THEN
    BEGIN
      EXECUTE format(
        'INSERT INTO public.favorites (user_id, car_id) VALUES (%L, %L) ON CONFLICT DO NOTHING',
        v_player_uid, v_car_a_pub
      );
      v_seeded_fav := true;
    EXCEPTION WHEN OTHERS THEN
      v_seeded_fav := false;
    END;
  END IF;

  IF v_has_saved_searches THEN
    v_opt_cols := ARRAY[]::TEXT[];
    v_opt_vals := ARRAY[]::TEXT[];
    FOR v_col IN
      SELECT c.column_name FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'saved_searches'
        AND c.column_name IN ('user_id', 'name', 'criteria', 'filters')
      ORDER BY c.ordinal_position
    LOOP
      v_opt_cols := array_append(v_opt_cols, pg_catalog.quote_ident(v_col));
      IF v_col = 'user_id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_player_uid::TEXT));
      ELSIF v_col = 'name' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('Player Search'));
      ELSIF v_col IN ('criteria', 'filters') THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('{"make":"Lexus"}') || '::jsonb');
      END IF;
    END LOOP;
    IF array_length(v_opt_cols, 1) >= 2 THEN
      BEGIN
        EXECUTE format(
          'INSERT INTO public.saved_searches (%s) VALUES (%s)',
          pg_catalog.array_to_string(v_opt_cols, ', '),
          pg_catalog.array_to_string(v_opt_vals, ', ')
        );
      EXCEPTION WHEN OTHERS THEN NULL;
      END;
    END IF;
  END IF;

  IF v_has_audit_logs THEN
    v_opt_cols := ARRAY[]::TEXT[];
    v_opt_vals := ARRAY[]::TEXT[];
    FOR v_col IN
      SELECT c.column_name FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'audit_logs'
        AND c.column_name IN ('id', 'user_id', 'actor_id', 'admin_id', 'action', 'event_type', 'entity_type', 'entity_id', 'details', 'metadata')
      ORDER BY c.ordinal_position
    LOOP
      v_opt_cols := array_append(v_opt_cols, pg_catalog.quote_ident(v_col));
      IF v_col = 'id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_audit_id::TEXT));
      ELSIF v_col IN ('user_id', 'actor_id', 'admin_id') THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_admin_uid::TEXT));
      ELSIF v_col IN ('action', 'event_type') THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('phase2a_test'));
      ELSIF v_col = 'entity_type' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('car'));
      ELSIF v_col = 'entity_id' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal(v_car_a_pub));
      ELSIF v_col IN ('details', 'metadata') THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('{"test":true}') || '::jsonb');
      END IF;
    END LOOP;
    IF array_length(v_opt_cols, 1) >= 2 THEN
      BEGIN
        EXECUTE format(
          'INSERT INTO public.audit_logs (%s) VALUES (%s) ON CONFLICT DO NOTHING',
          pg_catalog.array_to_string(v_opt_cols, ', '),
          pg_catalog.array_to_string(v_opt_vals, ', ')
        );
        v_seeded_audit := true;
      EXCEPTION WHEN OTHERS THEN
        v_seeded_audit := false;
      END;
    END IF;
  END IF;

  v_obj_a_pub   := v_dealer_a_id || '/' || v_car_a_pub || '/1-test.webp';
  v_obj_a_draft := v_dealer_a_id || '/' || v_car_a_draft || '/1-test.webp';
  v_obj_b_draft := v_dealer_b_id || '/' || v_car_b_draft || '/1-test.webp';

  IF pg_catalog.to_regclass('storage.objects') IS NOT NULL
     AND EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'vehicle-images') THEN
    SELECT COALESCE(
      string_agg(
        p.policyname || ' [cmd=' || p.cmd || ', roles=' || array_to_string(p.roles, ',') || ', qual=' || COALESCE(p.qual, 'NULL') || ']',
        ' | '
      ),
      'none'
    )
    INTO v_storage_policies
    FROM pg_policies p
    WHERE p.schemaname = 'storage'
      AND p.tablename = 'objects';

    BEGIN
      INSERT INTO storage.objects (bucket_id, name, owner)
      VALUES
        ('vehicle-images', v_obj_a_pub,   v_dealer_a_uid),
        ('vehicle-images', v_obj_a_draft, v_dealer_a_uid),
        ('vehicle-images', v_obj_b_draft, v_dealer_b_uid)
      ON CONFLICT DO NOTHING;
      v_has_storage := true;
    EXCEPTION WHEN insufficient_privilege THEN
      v_has_storage := false;
    END;
  END IF;

  -- ============================================================================
  -- PERSONA 1: anon
  -- ============================================================================
  SET LOCAL ROLE anon;
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);

  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.dealers;
    RAISE EXCEPTION 'FAIL(anon): expected permission denied on public.dealers';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.admin_users;
    RAISE EXCEPTION 'FAIL(anon): expected permission denied on public.admin_users';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  IF pg_catalog.to_regclass('public.profiles') IS NOT NULL THEN
    BEGIN
      SELECT COUNT(*) INTO v_count FROM public.profiles;
      RAISE EXCEPTION 'FAIL(anon): expected permission denied on public.profiles';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END IF;

  IF v_has_audit_logs THEN
    BEGIN
      SELECT COUNT(*) INTO v_count FROM public.audit_logs;
      RAISE EXCEPTION 'FAIL(anon): expected permission denied on public.audit_logs';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END IF;

  BEGIN
    SELECT public.is_active_admin() INTO v_bool;
    RAISE EXCEPTION 'FAIL(anon): expected permission denied on public.is_active_admin()';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    PERFORM public.current_dealer_id();
    RAISE EXCEPTION 'FAIL(anon): expected permission denied on public.current_dealer_id()';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  SELECT COUNT(*) INTO v_count FROM public.public_dealers WHERE id::TEXT = v_dealer_a_id;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL(anon): expected public_dealers to return approved test dealer';
  END IF;

  IF pg_catalog.to_regclass('public.commission_rules') IS NOT NULL THEN
    PERFORM COUNT(*) FROM public.commission_rules;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id::TEXT IN (v_car_a_pub, v_car_a_draft, v_car_b_draft);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL(anon): expected 1 published car visible, got %', v_count;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.car_media WHERE id::TEXT IN (v_media_a_pub, v_media_a_draft);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL(anon): expected 1 published car_media row visible, got %', v_count;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.car_images WHERE id::TEXT IN (v_img_a_pub, v_img_a_draft);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL(anon): expected 1 published car_images row visible, got %', v_count;
  END IF;

  IF v_has_storage THEN
    SELECT COUNT(*) INTO v_count FROM storage.objects WHERE bucket_id = 'vehicle-images' AND name IN (v_obj_a_pub, v_obj_a_draft, v_obj_b_draft);
    IF v_count <> 1 THEN
      RAISE EXCEPTION 'FAIL(anon): expected 1 published storage object visible, got %. Active storage.objects policies: %', v_count, v_storage_policies;
    END IF;
  END IF;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 2: authenticated player (non-admin)
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_player_uid::TEXT, 'email', 'player.phase2a@test.manifold.ng')::TEXT, true);

  IF public.is_active_admin() THEN
    RAISE EXCEPTION 'FAIL(player): is_active_admin() must be false';
  END IF;

  IF public.current_dealer_id() IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL(player): current_dealer_id() must be NULL for non-dealer';
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.dealers;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(player): expected 0 dealer rows, got %', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.admin_users;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(player): expected 0 admin_users rows, got %', v_count; END IF;

  -- Non-admin must NOT insert, update, or delete admin_users
  BEGIN
    INSERT INTO public.admin_users (user_id, role, status)
    VALUES (v_player_uid, 'admin', 'active');
    RAISE EXCEPTION 'FAIL(player): non-admin must NOT insert into public.admin_users';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  UPDATE public.admin_users SET status = 'suspended' WHERE user_id = v_admin_uid;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL(player): non-admin UPDATE on public.admin_users affected % rows', v_count;
  END IF;

  DELETE FROM public.admin_users WHERE user_id = v_admin_uid;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL(player): non-admin DELETE on public.admin_users affected % rows', v_count;
  END IF;

  IF v_has_audit_logs THEN
    SELECT COUNT(*) INTO v_count FROM public.audit_logs;
    IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(player): expected 0 audit_logs rows, got %', v_count; END IF;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id::TEXT IN (v_car_a_pub, v_car_a_draft, v_car_b_draft);
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(player): expected 1 published car, got %', v_count; END IF;

  IF pg_catalog.to_regclass('public.profiles') IS NOT NULL THEN
    SELECT COUNT(*) INTO v_count FROM public.profiles WHERE id = v_dealer_a_uid;
    IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(player): must not read another user profile'; END IF;
  END IF;

  IF v_has_favorites AND v_seeded_fav THEN
    SELECT COUNT(*) INTO v_count FROM public.favorites WHERE user_id = v_player_uid;
    IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(player): must read own favorites'; END IF;
  END IF;

  BEGIN
    EXECUTE format(
      'INSERT INTO public.cars (id, %s title, dealer_id, year, price, location, status)
       VALUES (%L, %s %L, %L, 2024, 1000000, %L, %L)',
      CASE WHEN v_has_car_slug THEN 'slug, ' ELSE '' END,
      v_car_player_illegal,
      CASE WHEN v_has_car_slug THEN quote_literal('car-player-illegal') || ', ' ELSE '' END,
      'Illegal', v_dealer_a_id, 'Lekki', 'DRAFT'
    );
    RAISE EXCEPTION 'FAIL(player): expected RLS denial inserting car';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 3: authenticated approved dealer A (own CRUD + trigger protections)
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_dealer_a_uid::TEXT, 'email', 'dealera.phase2a@test.manifold.ng')::TEXT, true);

  IF public.is_active_admin() THEN
    RAISE EXCEPTION 'FAIL(dealerA): is_active_admin() must be false';
  END IF;

  IF public.current_dealer_id() IS NULL OR public.current_dealer_id()::TEXT <> v_dealer_a_id THEN
    RAISE EXCEPTION 'FAIL(dealerA): current_dealer_id() must resolve to dealer A (%)', v_dealer_a_id;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.dealers WHERE id::TEXT IN (v_dealer_a_id, v_dealer_b_id);
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(dealerA): expected only own dealer row (1), got %', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id::TEXT IN (v_car_a_pub, v_car_a_draft, v_car_b_draft);
  IF v_count <> 2 THEN RAISE EXCEPTION 'FAIL(dealerA): expected own published + draft (2), got %', v_count; END IF;

  -- Legitimate insert / update / delete of own car
  EXECUTE format(
    'INSERT INTO public.cars (id, %s title, %s dealer_id, year, price, location, status)
     VALUES (%L, %s %L, %s %L, 2024, 60000000, %L, %L)',
    CASE WHEN v_has_car_slug THEN 'slug, ' ELSE '' END,
    CASE WHEN v_has_car_make AND v_has_car_model THEN 'make, model, ' ELSE '' END,
    v_car_a_new,
    CASE WHEN v_has_car_slug THEN quote_literal('phase2a-a-new') || ', ' ELSE '' END,
    'Phase2A New A',
    CASE WHEN v_has_car_make AND v_has_car_model THEN quote_literal('Lexus') || ', ' || quote_literal('IS350') || ', ' ELSE '' END,
    v_dealer_a_id, 'Lekki', 'DRAFT'
  );

  EXECUTE format('UPDATE public.cars SET price = 61000000 WHERE id::TEXT = %L', v_car_a_new);

  -- Legitimate dealer CRUD on own car_media & car_images
  EXECUTE format(
    'INSERT INTO public.car_media (id, car_id, media_type, video_type, title, youtube_url, youtube_video_id, status)
     VALUES (%L, %L, %L, %L, %L, %L, %L, %L)',
    v_media_a_new, v_car_a_new, v_cm_media_type, v_cm_video_type, 'Walkaround', 'https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ', v_cm_status_draft
  );
  EXECUTE format('UPDATE public.car_media SET title = %L WHERE id::TEXT = %L', 'Updated Walkaround', v_media_a_new);
  EXECUTE format('DELETE FROM public.car_media WHERE id::TEXT = %L', v_media_a_new);

  EXECUTE format(
    'INSERT INTO public.car_images (id, car_id, image_url, position, is_primary)
     VALUES (%L, %L, %L, 1, true)',
    v_img_a_new, v_car_a_new, 'https://example.invalid/new.webp'
  );
  EXECUTE format('UPDATE public.car_images SET position = 2 WHERE id::TEXT = %L', v_img_a_new);
  EXECUTE format('DELETE FROM public.car_images WHERE id::TEXT = %L', v_img_a_new);

  EXECUTE format('DELETE FROM public.cars WHERE id::TEXT = %L', v_car_a_new);

  -- Forbidden admin-controlled field tampering on UPDATE
  BEGIN
    EXECUTE format('UPDATE public.cars SET is_verified = true WHERE id::TEXT = %L', v_car_a_draft);
    RAISE EXCEPTION 'FAIL(dealerA): dealer must be blocked from changing is_verified';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    EXECUTE format('UPDATE public.cars SET is_featured = true WHERE id::TEXT = %L', v_car_a_draft);
    RAISE EXCEPTION 'FAIL(dealerA): dealer must be blocked from changing is_featured';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    EXECUTE format('UPDATE public.cars SET inspection_score = 99 WHERE id::TEXT = %L', v_car_a_draft);
    RAISE EXCEPTION 'FAIL(dealerA): dealer must be blocked from changing inspection_score';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    EXECUTE format('UPDATE public.cars SET views_count = 999 WHERE id::TEXT = %L', v_car_a_draft);
    RAISE EXCEPTION 'FAIL(dealerA): dealer must be blocked from changing views_count';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    EXECUTE format('UPDATE public.cars SET dealer_id = %L WHERE id::TEXT = %L', v_dealer_b_id, v_car_a_draft);
    RAISE EXCEPTION 'FAIL(dealerA): dealer must be blocked from reassigning dealer_id';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  IF v_has_verif AND v_seeded_verif THEN
    SELECT COUNT(*) INTO v_count FROM public.vehicle_verifications WHERE id::TEXT = v_verif_a_id;
    IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(dealerA): expected own vehicle verification'; END IF;
  END IF;
  IF v_has_insp AND v_seeded_insp THEN
    SELECT COUNT(*) INTO v_count FROM public.vehicle_inspections WHERE id::TEXT = v_insp_a_id;
    IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(dealerA): expected own vehicle inspection'; END IF;
  END IF;
  IF v_has_viewings AND v_seeded_viewing THEN
    SELECT COUNT(*) INTO v_count FROM public.viewings WHERE id::TEXT = v_viewing_a_id;
    IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(dealerA): expected own vehicle viewing'; END IF;
  END IF;

  IF v_has_storage THEN
    SELECT COUNT(*) INTO v_count FROM storage.objects WHERE bucket_id = 'vehicle-images' AND name IN (v_obj_a_pub, v_obj_a_draft, v_obj_b_draft);
    IF v_count <> 2 THEN
      RAISE EXCEPTION 'FAIL(dealerA): expected own 2 storage objects (published + draft), got %. Active storage.objects policies: %. Ensure "Dealers read own vehicle images" is applied in Supabase Dashboard -> Storage -> Policies (SQL Editor postgres role cannot alter storage.objects if not table owner).', v_count, v_storage_policies;
    END IF;
  END IF;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 4: authenticated approved dealer B (cross-dealer isolation)
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_dealer_b_uid::TEXT, 'email', 'dealerb.phase2a@test.manifold.ng')::TEXT, true);

  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id::TEXT = v_car_a_draft;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(dealerB): must NOT see dealer A draft car'; END IF;

  SELECT COUNT(*) INTO v_count FROM public.car_media WHERE id::TEXT = v_media_a_draft;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(dealerB): must NOT see dealer A draft car_media'; END IF;

  SELECT COUNT(*) INTO v_count FROM public.car_images WHERE id::TEXT = v_img_a_draft;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(dealerB): must NOT see dealer A draft car_images'; END IF;

  IF v_has_verif THEN
    SELECT COUNT(*) INTO v_count FROM public.vehicle_verifications WHERE id::TEXT = v_verif_a_id;
    IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(dealerB): must NOT see dealer A verification'; END IF;
  END IF;

  EXECUTE format('UPDATE public.cars SET title = %L WHERE id::TEXT = %L', 'Hijacked', v_car_a_pub);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(dealerB): cross-dealer UPDATE on cars affected % rows', v_count; END IF;

  BEGIN
    EXECUTE format(
      'INSERT INTO public.car_images (id, car_id, image_url, position, is_primary) VALUES (%L, %L, %L, 2, false)',
      v_img_b_hijack, v_car_a_pub, 'https://example.invalid/hijack.webp'
    );
    RAISE EXCEPTION 'FAIL(dealerB): must NOT insert car_images for dealer A vehicle';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 5: editor & inspector (cannot escalate to is_active_admin or mutate admin_users)
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_editor_uid::TEXT, 'email', 'editor.phase2a@test.manifold.ng')::TEXT, true);
  IF public.is_active_admin() THEN RAISE EXCEPTION 'FAIL(editor): is_active_admin() must be false'; END IF;
  IF v_has_audit_logs THEN
    SELECT COUNT(*) INTO v_count FROM public.audit_logs;
    IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(editor): must NOT read audit_logs'; END IF;
  END IF;
  BEGIN
    UPDATE public.admin_users SET role = 'admin' WHERE user_id = v_editor_uid;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(editor): must NOT self-promote role to admin'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_inspector_uid::TEXT, 'email', 'inspector.phase2a@test.manifold.ng')::TEXT, true);
  IF public.is_active_admin() THEN RAISE EXCEPTION 'FAIL(inspector): is_active_admin() must be false'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id::TEXT = v_car_a_draft;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(inspector): must NOT see dealer draft cars as admin'; END IF;
  BEGIN
    INSERT INTO public.admin_users (user_id, role, status) VALUES (v_non_admin_uid, 'admin', 'active');
    RAISE EXCEPTION 'FAIL(inspector): must NOT insert into admin_users';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 6: suspended admin & non-admin privilege escalation denial
  --   Uses valid non-null Supabase Auth UUIDs (no user_id = NULL fixture).
  --   Proves inactive admin status AND spoofed JWT email claims are both denied.
  -- ============================================================================
  SET LOCAL ROLE authenticated;

  -- 6A. Suspended admin row with valid non-null user_id
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_suspended_admin_uid::TEXT, 'email', 'suspended.admin.phase2a@test.manifold.ng')::TEXT, true);

  IF public.is_active_admin() THEN
    RAISE EXCEPTION 'FAIL(suspendedAdmin): is_active_admin() must be false when status <> active';
  END IF;

  -- Self-read returns only own row, never other administrators
  SELECT COUNT(*) INTO v_count FROM public.admin_users WHERE user_id = v_admin_uid;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL(suspendedAdmin): must NOT read active admin rows';
  END IF;

  -- Suspended admin cannot reactivate itself or insert/delete admin rows
  BEGIN
    UPDATE public.admin_users SET status = 'active' WHERE user_id = v_suspended_admin_uid;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count <> 0 THEN
      RAISE EXCEPTION 'FAIL(suspendedAdmin): must NOT reactivate own admin_users status';
    END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    INSERT INTO public.admin_users (user_id, role, status) VALUES (v_non_admin_uid, 'admin', 'active');
    RAISE EXCEPTION 'FAIL(suspendedAdmin): must NOT insert into public.admin_users';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  IF v_has_audit_logs THEN
    SELECT COUNT(*) INTO v_count FROM public.audit_logs;
    IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(suspendedAdmin): must NOT read audit_logs'; END IF;
  END IF;

  -- 6B. Non-admin UUID carrying spoofed admin email claim in JWT
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_non_admin_uid::TEXT, 'email', 'admin.phase2a@test.manifold.ng')::TEXT, true);

  IF public.is_active_admin() THEN
    RAISE EXCEPTION 'FAIL(spoofedEmail): UUID-only authorization must deny spoofed admin email claim';
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.admin_users;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL(spoofedEmail): must see 0 admin_users rows, got %', v_count;
  END IF;

  BEGIN
    INSERT INTO public.admin_users (user_id, role, status) VALUES (v_non_admin_uid, 'admin', 'active');
    RAISE EXCEPTION 'FAIL(spoofedEmail): non-admin must NOT insert into public.admin_users';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 7: authenticated active admin (intended admin ops + audit immutability)
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_admin_uid::TEXT, 'email', 'admin.phase2a@test.manifold.ng')::TEXT, true);

  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'FAIL(admin): is_active_admin() must be true for active UUID-linked admin';
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id::TEXT IN (v_car_a_pub, v_car_a_draft, v_car_b_draft);
  IF v_count <> 3 THEN RAISE EXCEPTION 'FAIL(admin): expected all 3 cars visible, got %', v_count; END IF;

  EXECUTE format('UPDATE public.cars SET is_verified = true, inspection_score = 98 WHERE id::TEXT = %L', v_car_a_draft);

  -- Active admin can manage admin_users rows cleanly within the rolled-back transaction
  UPDATE public.admin_users SET status = 'active' WHERE user_id = v_suspended_admin_uid;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL(admin): expected authorized admin to update admin_users row, got %', v_count;
  END IF;

  IF v_has_audit_logs AND v_seeded_audit THEN
    SELECT COUNT(*) INTO v_count FROM public.audit_logs WHERE id::TEXT = v_audit_id::TEXT;
    IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(admin): expected admin to read audit_logs'; END IF;

    -- Audit logs remain immutable even for admins
    BEGIN
      EXECUTE format('DELETE FROM public.audit_logs WHERE id::TEXT = %L', v_audit_id::TEXT);
      RAISE EXCEPTION 'FAIL(admin): expected audit_logs DELETE to be blocked';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END IF;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 8: service_role
  -- ============================================================================
  SET LOCAL ROLE service_role;
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  EXECUTE format('UPDATE public.cars SET views_count = views_count + 1 WHERE id::TEXT = %L', v_car_a_pub);

  IF v_has_audit_logs AND v_seeded_audit THEN
    BEGIN
      EXECUTE format('UPDATE public.audit_logs SET action = %L WHERE id::TEXT = %L', 'tampered', v_audit_id::TEXT);
      RAISE EXCEPTION 'FAIL(service_role): expected audit_logs UPDATE to be blocked by trigger';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END IF;

  IF pg_catalog.to_regclass('public.market_data_sources') IS NOT NULL THEN
    v_opt_cols := ARRAY[]::TEXT[];
    v_opt_vals := ARRAY[]::TEXT[];
    FOR v_col IN
      SELECT c.column_name FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'market_data_sources'
        AND c.column_name IN ('name', 'source_name', 'base_url', 'source_type', 'trust_level', 'is_active', 'crawl_enabled')
      ORDER BY c.ordinal_position
    LOOP
      v_opt_cols := array_append(v_opt_cols, pg_catalog.quote_ident(v_col));
      IF v_col IN ('name', 'source_name') THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('Phase2A Market Probe'));
      ELSIF v_col = 'base_url' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('https://probe.invalid/cars'));
      ELSIF v_col = 'source_type' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('marketplace'));
      ELSIF v_col = 'trust_level' THEN v_opt_vals := array_append(v_opt_vals, pg_catalog.quote_literal('unverified'));
      ELSIF v_col IN ('is_active', 'crawl_enabled') THEN v_opt_vals := array_append(v_opt_vals, 'false');
      END IF;
    END LOOP;
    IF array_length(v_opt_cols, 1) >= 2 THEN
      EXECUTE format(
        'INSERT INTO public.market_data_sources (%s) VALUES (%s)',
        pg_catalog.array_to_string(v_opt_cols, ', '),
        pg_catalog.array_to_string(v_opt_vals, ', ')
      );
    END IF;
  END IF;

  RESET ROLE;

  RAISE NOTICE 'PASS: All Phase 2A PostgreSQL RLS, grant, trigger, current_dealer_id(), commission_rules, market_data_sources & non-null admin_users assertions succeeded (rolling back fixtures).';
END $$;

ROLLBACK;
