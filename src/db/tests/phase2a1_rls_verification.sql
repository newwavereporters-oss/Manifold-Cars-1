-- ==============================================================================
-- MANIFOLD — Phase 2A.1 Transactional PostgreSQL RLS, Privilege & RPC Verification
-- ==============================================================================
-- Run in PostgreSQL / Supabase SQL Editor AFTER applying:
--   1. src/db/security-hardening-phase2a.sql
--   2. src/db/ai-platform-migration.sql (if using AI modules)
--   3. src/db/phase2a-server-authority-hardening.sql
--
-- Safety:
--   Wrapped in BEGIN; ... ROLLBACK; so zero test fixtures remain in the database.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_admin_uid UUID := gen_random_uuid();
  v_dealer_a_uid UUID := gen_random_uuid();
  v_dealer_b_uid UUID := gen_random_uuid();
  v_player_uid UUID := gen_random_uuid();

  v_dealer_a_id TEXT := 'dlr-2a1-a-' || replace(gen_random_uuid()::TEXT, '-', '');
  v_dealer_b_id TEXT := 'dlr-2a1-b-' || replace(gen_random_uuid()::TEXT, '-', '');
  v_car_a_pub TEXT := 'car-2a1-pub-' || replace(gen_random_uuid()::TEXT, '-', '');
  v_car_a_draft TEXT := 'car-2a1-dft-' || replace(gen_random_uuid()::TEXT, '-', '');
  v_car_b_pub TEXT := 'car-2a1-bpub-' || replace(gen_random_uuid()::TEXT, '-', '');
  v_inq_rel_a TEXT := 'inq-2a1-rel-a-' || replace(gen_random_uuid()::TEXT, '-', '');
  v_inq_hid_a TEXT := 'inq-2a1-hid-a-' || replace(gen_random_uuid()::TEXT, '-', '');

  v_count INTEGER;
  v_res JSONB;
  v_col_type TEXT;
  v_dealer_id_type TEXT;
  v_car_id_type TEXT;
  v_admin_id_type TEXT;
  v_sale_res JSONB;
BEGIN
  -- Detect uuid vs text columns on live schemas
  SELECT c.data_type INTO v_dealer_id_type
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'dealers' AND c.column_name = 'id';
  IF v_dealer_id_type = 'uuid' THEN
    v_dealer_a_id := gen_random_uuid()::TEXT;
    v_dealer_b_id := gen_random_uuid()::TEXT;
  END IF;

  SELECT c.data_type INTO v_car_id_type
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'cars' AND c.column_name = 'id';
  IF v_car_id_type = 'uuid' THEN
    v_car_a_pub := gen_random_uuid()::TEXT;
    v_car_a_draft := gen_random_uuid()::TEXT;
    v_car_b_pub := gen_random_uuid()::TEXT;
  END IF;

  -- Seed auth.users fixtures
  INSERT INTO auth.users (id, email)
  VALUES
    (v_admin_uid, 'admin.2a1@test.manifold.ng'),
    (v_dealer_a_uid, 'dealera.2a1@test.manifold.ng'),
    (v_dealer_b_uid, 'dealerb.2a1@test.manifold.ng'),
    (v_player_uid, 'player.2a1@test.manifold.ng');

  -- Seed admin_users
  SELECT c.data_type INTO v_admin_id_type
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'admin_users' AND c.column_name = 'id';

  IF EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'admin_users' AND c.column_name = 'email'
  ) THEN
    EXECUTE format(
      'INSERT INTO public.admin_users (id, user_id, email, role, status) VALUES (%s, $1, $2, $3, $4)',
      CASE WHEN v_admin_id_type = 'uuid' THEN 'gen_random_uuid()' ELSE quote_literal('adm-2a1-1') END
    ) USING v_admin_uid, 'admin.2a1@test.manifold.ng', 'admin', 'active';
  ELSE
    EXECUTE format(
      'INSERT INTO public.admin_users (id, user_id, role, status) VALUES (%s, $1, $2, $3)',
      CASE WHEN v_admin_id_type = 'uuid' THEN 'gen_random_uuid()' ELSE quote_literal('adm-2a1-1') END
    ) USING v_admin_uid, 'admin', 'active';
  END IF;

  -- Seed dealers & dealer_accounts
  EXECUTE format(
    'INSERT INTO public.dealers (id, %s city, state, is_verified, dealer_status)
     VALUES ($1::%s, $2, $3, $4, $5, $6)',
    CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='dealers' AND column_name='business_name')
         THEN 'business_name,' ELSE 'name,' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_dealer_a_id, 'Alpha 2A1 Motors', 'Lekki', 'Lagos', true, 'approved';

  EXECUTE format(
    'INSERT INTO public.dealers (id, %s city, state, is_verified, dealer_status)
     VALUES ($1::%s, $2, $3, $4, $5, $6)',
    CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='dealers' AND column_name='business_name')
         THEN 'business_name,' ELSE 'name,' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_dealer_b_id, 'Beta 2A1 Motors', 'Abuja', 'FCT', true, 'approved';

  EXECUTE format(
    'INSERT INTO public.dealer_accounts (user_id, dealer_id, account_status) VALUES ($1, $2::%s, $3)',
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_dealer_a_uid, v_dealer_a_id, 'active';

  EXECUTE format(
    'INSERT INTO public.dealer_accounts (user_id, dealer_id, account_status) VALUES ($1, $2::%s, $3)',
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_dealer_b_uid, v_dealer_b_id, 'active';

  -- Seed cars
  EXECUTE format(
    'INSERT INTO public.cars (id, slug, title, dealer_id, year, price, location, status)
     VALUES ($1::%s, $2, $3, $4::%s, 2024, 25000000, $5, $6)',
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_car_a_pub, '2a1-pub-a', '2024 Lexus RX 350 2A1', v_dealer_a_id, 'Lekki', 'PUBLISHED';

  EXECUTE format(
    'INSERT INTO public.cars (id, slug, title, dealer_id, year, price, location, status)
     VALUES ($1::%s, $2, $3, $4::%s, 2024, 21000000, $5, $6)',
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_car_a_draft, '2a1-dft-a', '2024 Toyota Camry Draft', v_dealer_a_id, 'Lekki', 'DRAFT';

  EXECUTE format(
    'INSERT INTO public.cars (id, slug, title, dealer_id, year, price, location, status)
     VALUES ($1::%s, $2, $3, $4::%s, 2024, 52000000, $5, $6)',
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_car_b_pub, '2a1-pub-b', '2024 Mercedes GLE 2A1', v_dealer_b_id, 'Abuja', 'PUBLISHED';

  -- Seed buyer_inquiries fixtures (released vs hidden)
  IF pg_catalog.to_regclass('public.buyer_inquiries') IS NOT NULL THEN
    INSERT INTO public.buyer_inquiries (
      id, car_id, dealer_id, full_name, phone_number, email, notes, status, routing_mode, dealer_visibility, released_to_dealer_at
    ) VALUES
      (v_inq_rel_a, v_car_a_pub, v_dealer_a_id, 'Tunde 2A1', '+2348010000001', 'tunde@example.com', 'Inspection request', 'new', 'dealer_direct', 'released', NOW()),
      (v_inq_hid_a, v_car_a_pub, v_dealer_a_id, 'Secret 2A1', '+2348010000002', 'secret@example.com', 'Concierge managed', 'new', 'manifold_concierge', 'hidden_manifold_managed', NULL);
  END IF;

  -- Seed AI search analytics fixture if table exists
  IF pg_catalog.to_regclass('public.ai_search_analytics') IS NOT NULL THEN
    INSERT INTO public.ai_search_analytics (query_text, parsed_make, parsed_model, parsed_location, zero_results)
    VALUES ('confidential buyer query 08012345678', 'Lexus', 'RX 350', 'Lekki', false);
  END IF;

  -- ============================================================================
  -- 1. STRUCTURAL CHECKS
  -- ============================================================================
  SELECT pg_catalog.array_to_string(c.reloptions, ',')
  INTO v_col_type
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'public_cars';

  IF COALESCE(v_col_type, '') NOT ILIKE '%security_invoker=true%' THEN
    RAISE EXCEPTION 'FAIL: public.public_cars must specify security_invoker = true (got %)', COALESCE(v_col_type, '<null>');
  END IF;

  -- ============================================================================
  -- 2. PERSONA: anon (blocked from cars, ai_feature_settings, ai_search_analytics, buyer_inquiries)
  -- ============================================================================
  SET LOCAL ROLE anon;
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);

  BEGIN
    PERFORM COUNT(*) FROM public.cars;
    RAISE EXCEPTION 'FAIL(anon): direct SELECT on public.cars must be denied';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  SELECT COUNT(*) INTO v_count FROM public.get_public_cars() WHERE id::TEXT IN (v_car_a_pub, v_car_a_draft);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL(anon): get_public_cars() expected 1 published car, got %', v_count;
  END IF;

  IF NOT public.is_car_published(v_car_a_pub) OR public.is_car_published(v_car_a_draft) THEN
    RAISE EXCEPTION 'FAIL(anon): is_car_published() returned incorrect visibility';
  END IF;

  IF pg_catalog.to_regclass('public.ai_feature_settings') IS NOT NULL THEN
    BEGIN
      PERFORM COUNT(*) FROM public.ai_feature_settings;
      RAISE EXCEPTION 'FAIL(anon): direct SELECT on ai_feature_settings must be denied';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    SELECT COUNT(*) INTO v_count FROM public.get_public_ai_feature_flags();
    IF v_count < 1 THEN
      RAISE EXCEPTION 'FAIL(anon): get_public_ai_feature_flags() must return public flags';
    END IF;
  END IF;

  IF pg_catalog.to_regclass('public.ai_search_analytics') IS NOT NULL THEN
    BEGIN
      PERFORM COUNT(*) FROM public.ai_search_analytics;
      RAISE EXCEPTION 'FAIL(anon): direct SELECT on ai_search_analytics must be denied';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END IF;

  IF pg_catalog.to_regclass('public.buyer_inquiries') IS NOT NULL THEN
    BEGIN
      PERFORM COUNT(*) FROM public.buyer_inquiries;
      RAISE EXCEPTION 'FAIL(anon): direct SELECT on buyer_inquiries must be denied';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END IF;

  RESET ROLE;

  -- ============================================================================
  -- 3. PERSONA: authenticated player (blocked from direct public.cars & dealer RPCs)
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_player_uid::TEXT)::TEXT, true);

  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id::TEXT IN (v_car_a_pub, v_car_a_draft, v_car_b_pub);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL(player): authenticated non-dealer/non-admin must see 0 rows in public.cars, got %', v_count;
  END IF;

  IF pg_catalog.to_regclass('public.ai_search_analytics') IS NOT NULL THEN
    BEGIN
      PERFORM * FROM public.get_dealer_search_analytics_summary();
      RAISE EXCEPTION 'FAIL(player): player must NOT execute get_dealer_search_analytics_summary()';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END IF;

  RESET ROLE;

  -- ============================================================================
  -- 4. PERSONA: approved dealer A (buyer_inquiries column lock + analytics RPC)
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_dealer_a_uid::TEXT)::TEXT, true);

  IF pg_catalog.to_regclass('public.buyer_inquiries') IS NOT NULL THEN
    SELECT COUNT(*) INTO v_count FROM public.buyer_inquiries WHERE id IN (v_inq_rel_a, v_inq_hid_a);
    IF v_count <> 1 THEN
      RAISE EXCEPTION 'FAIL(dealerA): expected 1 released inquiry only, got %', v_count;
    END IF;

    -- Allowed status update on released inquiry
    UPDATE public.buyer_inquiries SET status = 'contacted' WHERE id = v_inq_rel_a;

    -- Forbidden column update (phone_number / routing_mode) must fail
    BEGIN
      UPDATE public.buyer_inquiries SET phone_number = '+2340000000000' WHERE id = v_inq_rel_a;
      RAISE EXCEPTION 'FAIL(dealerA): dealer must be denied updating buyer PII phone_number';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END IF;

  IF pg_catalog.to_regclass('public.ai_search_analytics') IS NOT NULL THEN
    -- Raw query_text table must return 0 rows to dealer
    SELECT COUNT(*) INTO v_count FROM public.ai_search_analytics;
    IF v_count <> 0 THEN
      RAISE EXCEPTION 'FAIL(dealerA): raw ai_search_analytics must return 0 rows to dealers';
    END IF;

    -- Grouped non-PII RPC succeeds
    SELECT COUNT(*) INTO v_count FROM public.get_dealer_search_analytics_summary();
    IF v_count < 1 THEN
      RAISE EXCEPTION 'FAIL(dealerA): get_dealer_search_analytics_summary() must return grouped stats';
    END IF;
  END IF;

  RESET ROLE;

  -- ============================================================================
  -- 5. PERSONA: service_role (rate limit clamp + sale state transitions & actor)
  -- ============================================================================
  SET LOCAL ROLE service_role;
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  SELECT public.consume_rate_limit('test-2a1-bucket', 60000, 2) INTO v_res;
  IF COALESCE((v_res->>'allowed')::BOOLEAN, false) <> true THEN
    RAISE EXCEPTION 'FAIL(service_role): first rate-limit check should allow';
  END IF;

  -- Pending sale does NOT mark car SOLD
  SELECT public.admin_finalize_vehicle_sale(
    NULL,
    v_car_a_pub,
    'Pending Buyer',
    '+2348011112222',
    '',
    25000000,
    'pending',
    v_admin_uid
  ) INTO v_sale_res;

  IF (v_sale_res->'sale'->>'status') <> 'pending' THEN
    RAISE EXCEPTION 'FAIL(service_role): expected pending sale status';
  END IF;

  PERFORM 1 FROM public.cars WHERE id::TEXT = v_car_a_pub AND status = 'PUBLISHED';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FAIL(service_role): pending sale must NOT mark vehicle as SOLD';
  END IF;

  -- Cancelled sale leaves vehicle unpublished/unchanged and marks commission cancelled
  SELECT public.admin_finalize_vehicle_sale(
    NULL,
    v_car_a_pub,
    'Cancelled Buyer',
    '+2348011112223',
    '',
    25000000,
    'cancelled',
    v_admin_uid
  ) INTO v_sale_res;

  IF (v_sale_res->'commission'->>'status') <> 'cancelled' THEN
    RAISE EXCEPTION 'FAIL(service_role): cancelled sale must mark commission as cancelled';
  END IF;

  -- Completed sale marks vehicle SOLD and blocks subsequent completed sale (23505)
  SELECT public.admin_finalize_vehicle_sale(
    NULL,
    v_car_a_pub,
    'Completed Buyer',
    '+2348011112224',
    '',
    25000000,
    'completed',
    v_admin_uid
  ) INTO v_sale_res;

  PERFORM 1 FROM public.cars WHERE id::TEXT = v_car_a_pub AND status = 'SOLD';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FAIL(service_role): completed sale must mark vehicle SOLD';
  END IF;

  BEGIN
    PERFORM public.admin_finalize_vehicle_sale(
      NULL,
      v_car_a_pub,
      'Duplicate Buyer',
      '+2348011112225',
      '',
      25000000,
      'completed',
      v_admin_uid
    );
    RAISE EXCEPTION 'FAIL(service_role): duplicate completed sale on SOLD vehicle must raise unique_violation';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  RESET ROLE;

  RAISE NOTICE 'PASS: All Phase 2A.1 PostgreSQL verification assertions succeeded (rolling back fixtures).';
END $$;

ROLLBACK;
