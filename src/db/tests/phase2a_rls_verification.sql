-- ==============================================================================
-- MANIFOLD — Phase 2A Transactional PostgreSQL RLS & Trigger Verification Suite
-- ==============================================================================
-- Purpose:
--   Verifies real PostgreSQL RLS policies, table grants, SECURITY DEFINER
--   functions, triggers, and cross-role isolation across:
--     1. anon
--     2. authenticated player
--     3. authenticated approved dealer A
--     4. authenticated approved dealer B (cross-dealer isolation)
--     5. authenticated editor & inspector (non-admin role escalation denial)
--     6. authenticated unlinked-email attacker (proves email fallback is gone)
--     7. authenticated active admin
--     8. service_role
--
-- Safety:
--   Wrapped completely in BEGIN; ... ROLLBACK; so ZERO test records persist.
--   Run against a STAGING / development PostgreSQL database after applying
--   src/db/security-hardening-phase2a.sql.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  -- Deterministic UUIDs inside rollback transaction
  v_player_uid       UUID := '10000000-0000-4000-8000-000000000001'::UUID;
  v_dealer_a_uid     UUID := '10000000-0000-4000-8000-000000000002'::UUID;
  v_dealer_b_uid     UUID := '10000000-0000-4000-8000-000000000003'::UUID;
  v_editor_uid       UUID := '10000000-0000-4000-8000-000000000004'::UUID;
  v_inspector_uid    UUID := '10000000-0000-4000-8000-000000000005'::UUID;
  v_admin_uid        UUID := '10000000-0000-4000-8000-000000000006'::UUID;
  v_unlinked_uid     UUID := '10000000-0000-4000-8000-000000000007'::UUID;

  v_dealer_a_id      TEXT := 'dlr-test-phase2a-a';
  v_dealer_b_id      TEXT := 'dlr-test-phase2a-b';

  v_car_a_pub        TEXT := 'car-test-phase2a-a-pub';
  v_car_a_draft      TEXT := 'car-test-phase2a-a-draft';
  v_car_a_new        TEXT := 'car-test-phase2a-a-new';
  v_car_b_draft      TEXT := 'car-test-phase2a-b-draft';

  v_media_a_pub      TEXT := 'med-test-phase2a-a-pub';
  v_media_a_draft    TEXT := 'med-test-phase2a-a-draft';
  v_img_a_pub        TEXT := 'img-test-phase2a-a-pub';
  v_img_a_draft      TEXT := 'img-test-phase2a-a-draft';

  v_verif_a_id       TEXT := 'ver-test-phase2a-a';
  v_insp_a_id        TEXT := 'ins-test-phase2a-a';
  v_viewing_a_id     TEXT := 'view-test-phase2a-a';
  v_audit_id         UUID := '20000000-0000-4000-8000-000000000001'::UUID;
  v_obj_a_pub        TEXT;
  v_obj_a_draft      TEXT;
  v_obj_b_draft      TEXT;
  v_has_storage      BOOLEAN := false;

  v_count            INTEGER;
  v_bool             BOOLEAN;
  v_sqlstate         TEXT;
  v_bypass_count     INTEGER;
  v_dealer_id_type   TEXT;
BEGIN
  -- ----------------------------------------------------------------------------
  -- 0. Verify no unsafe USING (true) SELECT/UPDATE/DELETE/ALL policies remain
  -- ----------------------------------------------------------------------------
  SELECT COUNT(*) INTO v_bypass_count
  FROM pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename IN (
      'admin_users', 'dealers', 'profiles', 'vehicle_verifications',
      'vehicle_inspections', 'viewings', 'favorites', 'saved_searches',
      'audit_logs', 'cars', 'car_media', 'car_images'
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

  -- Check dealer id column type (UUID vs TEXT compatibility)
  SELECT c.data_type INTO v_dealer_id_type
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'dealers' AND c.column_name = 'id';

  IF v_dealer_id_type = 'uuid' THEN
    v_dealer_a_id := '30000000-0000-4000-8000-00000000000a';
    v_dealer_b_id := '30000000-0000-4000-8000-00000000000b';
  END IF;

  -- ----------------------------------------------------------------------------
  -- 1. Seed ephemeral test personas & fixtures (rolled back at end)
  -- ----------------------------------------------------------------------------
  INSERT INTO auth.users (id, email, aud, role, encrypted_password, email_confirmed_at, created_at, updated_at)
  VALUES
    (v_player_uid,    'player.phase2a@test.manifold.ng',    'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_dealer_a_uid,  'dealera.phase2a@test.manifold.ng',   'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_dealer_b_uid,  'dealerb.phase2a@test.manifold.ng',   'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_editor_uid,    'editor.phase2a@test.manifold.ng',    'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_inspector_uid, 'inspector.phase2a@test.manifold.ng', 'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_admin_uid,     'admin.phase2a@test.manifold.ng',     'authenticated', 'authenticated', '', NOW(), NOW(), NOW()),
    (v_unlinked_uid,  'unlinked.phase2a@test.manifold.ng',  'authenticated', 'authenticated', '', NOW(), NOW(), NOW())
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, email, full_name, phone)
  VALUES
    (v_player_uid,   'player.phase2a@test.manifold.ng',   'Phase2A Player',   '+2348000000001'),
    (v_dealer_a_uid, 'dealera.phase2a@test.manifold.ng',  'Phase2A Dealer A', '+2348000000002'),
    (v_dealer_b_uid, 'dealerb.phase2a@test.manifold.ng',  'Phase2A Dealer B', '+2348000000003'),
    (v_admin_uid,    'admin.phase2a@test.manifold.ng',    'Phase2A Admin',    '+2348000000006')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.admin_users (user_id, email, name, role, status)
  VALUES
    (v_editor_uid,    'editor.phase2a@test.manifold.ng',    'Phase2A Editor',    'editor',    'active'),
    (v_inspector_uid, 'inspector.phase2a@test.manifold.ng', 'Phase2A Inspector', 'inspector', 'active'),
    (v_admin_uid,     'admin.phase2a@test.manifold.ng',     'Phase2A Admin',     'admin',     'active'),
    (NULL,            'unlinked.phase2a@test.manifold.ng',  'Unlinked Admin',    'admin',     'active')
  ON CONFLICT (email) DO NOTHING;

  EXECUTE format(
    'INSERT INTO public.dealers (id, name, slug, city, state, phone, email, address, is_verified, dealer_status)
     VALUES (%L, %L, %L, %L, %L, %L, %L, %L, true, %L),
            (%L, %L, %L, %L, %L, %L, %L, %L, true, %L)
     ON CONFLICT (id) DO NOTHING',
    v_dealer_a_id, 'Phase2A Motors A', 'phase2a-motors-a', 'Lekki', 'Lagos', '+2348091111111', 'pii-a@dealer.ng', '14 Admiralty Way', 'approved',
    v_dealer_b_id, 'Phase2A Motors B', 'phase2a-motors-b', 'Ikeja', 'Lagos', '+2348092222222', 'pii-b@dealer.ng', '22 Allen Ave', 'approved'
  );

  EXECUTE format(
    'INSERT INTO public.dealer_accounts (user_id, dealer_id, account_status, onboarding_status)
     VALUES (%L, %L, %L, %L), (%L, %L, %L, %L)
     ON CONFLICT DO NOTHING',
    v_dealer_a_uid, v_dealer_a_id, 'active', 'completed',
    v_dealer_b_uid, v_dealer_b_id, 'active', 'completed'
  );

  INSERT INTO public.cars (id, slug, title, dealer_id, year, price, location, status, is_verified, is_featured, views_count)
  VALUES
    (v_car_a_pub,   'phase2a-a-pub',   'Phase2A Published A', v_dealer_a_id, 2024, 55000000, 'Lekki', 'PUBLISHED', true,  false, 12),
    (v_car_a_draft, 'phase2a-a-draft', 'Phase2A Draft A',     v_dealer_a_id, 2024, 45000000, 'Lekki', 'DRAFT',     false, false, 0),
    (v_car_b_draft, 'phase2a-b-draft', 'Phase2A Draft B',     v_dealer_b_id, 2024, 48000000, 'Ikeja', 'DRAFT',     false, false, 0)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.car_media (id, car_id, media_type, video_type, title, youtube_url, youtube_video_id, status)
  VALUES
    (v_media_a_pub,   v_car_a_pub,   'youtube_video', 'full_review', 'Pub Video',   'https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ', 'published'),
    (v_media_a_draft, v_car_a_draft, 'youtube_video', 'full_review', 'Draft Video', 'https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ', 'published')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.car_images (id, car_id, image_url, position, is_primary)
  VALUES
    (v_img_a_pub,   v_car_a_pub,   'https://example.invalid/pub.webp',   1, true),
    (v_img_a_draft, v_car_a_draft, 'https://example.invalid/draft.webp', 1, true)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.vehicle_verifications (id, car_id, inspection_score)
  VALUES (v_verif_a_id, v_car_a_draft, 94)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.vehicle_inspections (id, car_id, inspector_name, overall_score)
  VALUES (v_insp_a_id, v_car_a_draft, 'MANIFOLD QA', 94)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.viewings (id, car_id, viewing_date, location)
  VALUES (v_viewing_a_id, v_car_a_pub, NOW() + INTERVAL '2 days', 'Lekki Phase 1')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.favorites (user_id, car_id)
  VALUES (v_player_uid, v_car_a_pub)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.saved_searches (user_id, name, criteria)
  VALUES (v_player_uid, 'Player Search', '{"make":"Lexus"}'::jsonb);

  INSERT INTO public.audit_logs (id, user_id, action, entity_type, entity_id, details)
  VALUES (v_audit_id, v_admin_uid, 'phase2a_test', 'car', v_car_a_pub, '{"test":true}'::jsonb)
  ON CONFLICT (id) DO NOTHING;

  v_obj_a_pub   := v_dealer_a_id || '/' || v_car_a_pub || '/1-test.webp';
  v_obj_a_draft := v_dealer_a_id || '/' || v_car_a_draft || '/1-test.webp';
  v_obj_b_draft := v_dealer_b_id || '/' || v_car_b_draft || '/1-test.webp';

  IF pg_catalog.to_regclass('storage.objects') IS NOT NULL
     AND EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'vehicle-images') THEN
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

  -- Must be denied direct access to private/PII tables & admin helper
  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.dealers;
    RAISE EXCEPTION 'FAIL(anon): expected permission denied on public.dealers';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.admin_users;
    RAISE EXCEPTION 'FAIL(anon): expected permission denied on public.admin_users';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.profiles;
    RAISE EXCEPTION 'FAIL(anon): expected permission denied on public.profiles';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.audit_logs;
    RAISE EXCEPTION 'FAIL(anon): expected permission denied on public.audit_logs';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    SELECT public.is_active_admin() INTO v_bool;
    RAISE EXCEPTION 'FAIL(anon): expected permission denied on public.is_active_admin()';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Non-PII public_dealers works for anon
  SELECT COUNT(*) INTO v_count FROM public.public_dealers WHERE id::TEXT = v_dealer_a_id;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL(anon): expected public_dealers to return approved test dealer';
  END IF;

  -- Cars / Media / Images: sees PUBLISHED only, never DRAFT
  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id IN (v_car_a_pub, v_car_a_draft, v_car_b_draft);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL(anon): expected 1 published car visible, got %', v_count;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.car_media WHERE id IN (v_media_a_pub, v_media_a_draft);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL(anon): expected 1 published car_media row visible, got %', v_count;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.car_images WHERE id IN (v_img_a_pub, v_img_a_draft);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL(anon): expected 1 published car_images row visible, got %', v_count;
  END IF;

  IF v_has_storage THEN
    SELECT COUNT(*) INTO v_count FROM storage.objects WHERE bucket_id = 'vehicle-images' AND name IN (v_obj_a_pub, v_obj_a_draft, v_obj_b_draft);
    IF v_count <> 1 THEN
      RAISE EXCEPTION 'FAIL(anon): expected 1 published storage object visible, got %', v_count;
    END IF;
  END IF;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 2: authenticated player
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_player_uid::TEXT, 'email', 'player.phase2a@test.manifold.ng')::TEXT, true);

  IF public.is_active_admin() THEN
    RAISE EXCEPTION 'FAIL(player): is_active_admin() must be false';
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.dealers;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(player): expected 0 dealer rows, got %', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.admin_users;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(player): expected 0 admin_users rows, got %', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.audit_logs;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(player): expected 0 audit_logs rows, got %', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id IN (v_car_a_pub, v_car_a_draft, v_car_b_draft);
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(player): expected 1 published car, got %', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.profiles WHERE id = v_dealer_a_uid;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(player): must not read another user profile'; END IF;

  SELECT COUNT(*) INTO v_count FROM public.favorites WHERE user_id = v_player_uid;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(player): must read own favorites'; END IF;

  BEGIN
    INSERT INTO public.cars (id, slug, title, dealer_id, year, price, location, status)
    VALUES ('car-player-illegal', 'car-player-illegal', 'Illegal', v_dealer_a_id, 2024, 1000000, 'Lekki', 'DRAFT');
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

  SELECT COUNT(*) INTO v_count FROM public.dealers WHERE id::TEXT IN (v_dealer_a_id, v_dealer_b_id);
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(dealerA): expected only own dealer row (1), got %', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id IN (v_car_a_pub, v_car_a_draft, v_car_b_draft);
  IF v_count <> 2 THEN RAISE EXCEPTION 'FAIL(dealerA): expected own published + draft (2), got %', v_count; END IF;

  -- Legitimate insert / update / delete of own car
  INSERT INTO public.cars (id, slug, title, dealer_id, year, price, location, status)
  VALUES (v_car_a_new, 'phase2a-a-new', 'Phase2A New A', v_dealer_a_id, 2024, 60000000, 'Lekki', 'DRAFT');

  UPDATE public.cars SET price = 61000000 WHERE id = v_car_a_new;

  -- Legitimate dealer CRUD on own car_media & car_images
  INSERT INTO public.car_media (id, car_id, media_type, video_type, title, youtube_url, youtube_video_id, status)
  VALUES ('med-a-new', v_car_a_new, 'youtube_video', 'walkaround', 'Walkaround', 'https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ', 'draft');
  UPDATE public.car_media SET title = 'Updated Walkaround' WHERE id = 'med-a-new';
  DELETE FROM public.car_media WHERE id = 'med-a-new';

  INSERT INTO public.car_images (id, car_id, image_url, position, is_primary)
  VALUES ('img-a-new', v_car_a_new, 'https://example.invalid/new.webp', 1, true);
  UPDATE public.car_images SET position = 2 WHERE id = 'img-a-new';
  DELETE FROM public.car_images WHERE id = 'img-a-new';

  DELETE FROM public.cars WHERE id = v_car_a_new;

  -- Forbidden admin-controlled field tampering on UPDATE
  BEGIN
    UPDATE public.cars SET is_verified = true WHERE id = v_car_a_draft;
    RAISE EXCEPTION 'FAIL(dealerA): dealer must be blocked from changing is_verified';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    UPDATE public.cars SET is_featured = true WHERE id = v_car_a_draft;
    RAISE EXCEPTION 'FAIL(dealerA): dealer must be blocked from changing is_featured';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    UPDATE public.cars SET inspection_score = 99 WHERE id = v_car_a_draft;
    RAISE EXCEPTION 'FAIL(dealerA): dealer must be blocked from changing inspection_score';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    UPDATE public.cars SET views_count = 999 WHERE id = v_car_a_draft;
    RAISE EXCEPTION 'FAIL(dealerA): dealer must be blocked from changing views_count';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    UPDATE public.cars SET dealer_id = v_dealer_b_id WHERE id = v_car_a_draft;
    RAISE EXCEPTION 'FAIL(dealerA): dealer must be blocked from reassigning dealer_id';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Dealer reads own vehicle verifications / inspections / viewings
  SELECT COUNT(*) INTO v_count FROM public.vehicle_verifications WHERE id = v_verif_a_id;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(dealerA): expected own vehicle verification'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.vehicle_inspections WHERE id = v_insp_a_id;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(dealerA): expected own vehicle inspection'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.viewings WHERE id = v_viewing_a_id;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(dealerA): expected own vehicle viewing'; END IF;

  IF v_has_storage THEN
    SELECT COUNT(*) INTO v_count FROM storage.objects WHERE bucket_id = 'vehicle-images' AND name IN (v_obj_a_pub, v_obj_a_draft, v_obj_b_draft);
    IF v_count <> 2 THEN RAISE EXCEPTION 'FAIL(dealerA): expected own 2 storage objects, got %', v_count; END IF;
  END IF;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 4: authenticated approved dealer B (cross-dealer isolation)
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_dealer_b_uid::TEXT, 'email', 'dealerb.phase2a@test.manifold.ng')::TEXT, true);

  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id = v_car_a_draft;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(dealerB): must NOT see dealer A draft car'; END IF;

  SELECT COUNT(*) INTO v_count FROM public.car_media WHERE id = v_media_a_draft;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(dealerB): must NOT see dealer A draft car_media'; END IF;

  SELECT COUNT(*) INTO v_count FROM public.car_images WHERE id = v_img_a_draft;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(dealerB): must NOT see dealer A draft car_images'; END IF;

  SELECT COUNT(*) INTO v_count FROM public.vehicle_verifications WHERE id = v_verif_a_id;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(dealerB): must NOT see dealer A verification'; END IF;

  UPDATE public.cars SET title = 'Hijacked' WHERE id = v_car_a_pub;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(dealerB): cross-dealer UPDATE on cars affected % rows', v_count; END IF;

  BEGIN
    INSERT INTO public.car_images (id, car_id, image_url, position, is_primary)
    VALUES ('img-b-hijack', v_car_a_pub, 'https://example.invalid/hijack.webp', 2, false);
    RAISE EXCEPTION 'FAIL(dealerB): must NOT insert car_images for dealer A vehicle';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 5: editor & inspector (cannot escalate to is_active_admin)
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_editor_uid::TEXT, 'email', 'editor.phase2a@test.manifold.ng')::TEXT, true);
  IF public.is_active_admin() THEN RAISE EXCEPTION 'FAIL(editor): is_active_admin() must be false'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.audit_logs;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(editor): must NOT read audit_logs'; END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_inspector_uid::TEXT, 'email', 'inspector.phase2a@test.manifold.ng')::TEXT, true);
  IF public.is_active_admin() THEN RAISE EXCEPTION 'FAIL(inspector): is_active_admin() must be false'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id = v_car_a_draft;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(inspector): must NOT see dealer draft cars as admin'; END IF;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 6: unlinked email attacker (admin_users.user_id IS NULL denied!)
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_unlinked_uid::TEXT, 'email', 'unlinked.phase2a@test.manifold.ng')::TEXT, true);

  IF public.is_active_admin() THEN
    RAISE EXCEPTION 'FAIL(unlinked): UUID-only authorization must deny unlinked email match';
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.admin_users WHERE email = 'unlinked.phase2a@test.manifold.ng';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL(unlinked): Self read admin authorization must not return user_id IS NULL row';
  END IF;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 7: authenticated active admin
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_admin_uid::TEXT, 'email', 'admin.phase2a@test.manifold.ng')::TEXT, true);

  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'FAIL(admin): is_active_admin() must be true for active UUID-linked admin';
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.cars WHERE id IN (v_car_a_pub, v_car_a_draft, v_car_b_draft);
  IF v_count <> 3 THEN RAISE EXCEPTION 'FAIL(admin): expected all 3 cars visible, got %', v_count; END IF;

  UPDATE public.cars SET is_verified = true, inspection_score = 98 WHERE id = v_car_a_draft;

  SELECT COUNT(*) INTO v_count FROM public.audit_logs WHERE id = v_audit_id;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(admin): expected admin to read audit_logs'; END IF;

  -- Audit logs remain immutable even for admins
  BEGIN
    DELETE FROM public.audit_logs WHERE id = v_audit_id;
    RAISE EXCEPTION 'FAIL(admin): expected audit_logs DELETE to be blocked';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  RESET ROLE;

  -- ============================================================================
  -- PERSONA 8: service_role
  -- ============================================================================
  SET LOCAL ROLE service_role;
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  UPDATE public.cars SET views_count = views_count + 1 WHERE id = v_car_a_pub;

  BEGIN
    UPDATE public.audit_logs SET action = 'tampered' WHERE id = v_audit_id;
    RAISE EXCEPTION 'FAIL(service_role): expected audit_logs UPDATE to be blocked by trigger';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  RESET ROLE;

  RAISE NOTICE 'PASS: All Phase 2A PostgreSQL RLS, grant, trigger & UUID-only admin assertions succeeded (rolling back fixtures).';
END $$;

ROLLBACK;
