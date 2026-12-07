-- ==============================================================================
-- MANIFOLD — BUYER ENGAGEMENT & NEGOTIATION POST-MIGRATION VERIFICATION SUITE
-- ==============================================================================
-- Execute in Supabase SQL Editor AFTER applying:
--   src/db/buyer-engagement-negotiation-migration.sql
--
-- Safety:
--   Wrapped in BEGIN; ... ROLLBACK; so all seeded fixtures and test mutations are
--   automatically discarded at the end of the run.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_admin_uid UUID := gen_random_uuid();
  v_editor_uid UUID := gen_random_uuid();
  v_dealer_a_uid UUID := gen_random_uuid();
  v_dealer_b_uid UUID := gen_random_uuid();
  v_player_uid UUID := gen_random_uuid();

  v_dealer_a_id TEXT := 'dlr-neg-a-' || replace(gen_random_uuid()::TEXT, '-', '');
  v_dealer_b_id TEXT := 'dlr-neg-b-' || replace(gen_random_uuid()::TEXT, '-', '');
  v_car_a_id TEXT := 'car-neg-a-' || replace(gen_random_uuid()::TEXT, '-', '');
  v_car_b_id TEXT := 'car-neg-b-' || replace(gen_random_uuid()::TEXT, '-', '');
  v_car_sold_id TEXT := 'car-neg-sold-' || replace(gen_random_uuid()::TEXT, '-', '');
  v_inq_a_id TEXT := 'inq-neg-a-' || replace(gen_random_uuid()::TEXT, '-', '');
  v_inq_b_id TEXT := 'inq-neg-b-' || replace(gen_random_uuid()::TEXT, '-', '');

  v_neg_a_id UUID := gen_random_uuid();
  v_neg_b_id UUID := gen_random_uuid();
  v_msg_a_id UUID := gen_random_uuid();
  v_offer_a_id UUID := gen_random_uuid();
  v_rev_a_id UUID := gen_random_uuid();
  v_rev_b_id UUID := gen_random_uuid();

  v_dealer_id_type TEXT;
  v_car_id_type TEXT;
  v_inq_id_type TEXT;
  v_admin_id_type TEXT;
  v_count INTEGER;
  v_secret_hash TEXT;
  v_view_opts TEXT;
  v_tbl TEXT;
  v_forced BOOLEAN;
BEGIN
  -- 1. Resolve live UUID vs TEXT column types dynamically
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
    v_car_a_id := gen_random_uuid()::TEXT;
    v_car_b_id := gen_random_uuid()::TEXT;
    v_car_sold_id := gen_random_uuid()::TEXT;
  END IF;

  SELECT c.data_type INTO v_inq_id_type
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'buyer_inquiries' AND c.column_name = 'id';
  IF v_inq_id_type = 'uuid' THEN
    v_inq_a_id := gen_random_uuid()::TEXT;
    v_inq_b_id := gen_random_uuid()::TEXT;
  END IF;

  SELECT c.data_type INTO v_admin_id_type
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'admin_users' AND c.column_name = 'id';

  -- 2. Verify FORCE RLS, public_cars secrecy, and routing_mode constraint preservation
  FOREACH v_tbl IN ARRAY ARRAY[
    'phone_reveal_events',
    'vehicle_negotiations',
    'vehicle_negotiation_messages',
    'vehicle_negotiation_offers',
    'buyer_inquiries'
  ]
  LOOP
    SELECT c.relforcerowsecurity INTO v_forced
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_tbl;

    IF COALESCE(v_forced, false) <> true THEN
      RAISE EXCEPTION 'FAIL: public.% must have FORCE ROW LEVEL SECURITY enabled.', v_tbl;
    END IF;
  END LOOP;

  SELECT pg_catalog.array_to_string(c.reloptions, ',') INTO v_view_opts
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'public_cars';

  IF COALESCE(v_view_opts, '') NOT ILIKE '%security_invoker=true%' THEN
    RAISE EXCEPTION 'FAIL: public.public_cars lost security_invoker=true.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'public_cars' AND c.column_name = 'minimum_price'
  ) THEN
    RAISE EXCEPTION 'FAIL: public.public_cars must NOT expose minimum_price.';
  END IF;

  -- 3. Seed isolated auth.users, admin_users (active admin + non-admin editor), dealers, cars
  INSERT INTO auth.users (id, email)
  VALUES
    (v_admin_uid, 'admin.verify.neg@test.manifold.ng'),
    (v_editor_uid, 'editor.verify.neg@test.manifold.ng'),
    (v_dealer_a_uid, 'dealera.verify.neg@test.manifold.ng'),
    (v_dealer_b_uid, 'dealerb.verify.neg@test.manifold.ng'),
    (v_player_uid, 'buyer.verify.neg@test.manifold.ng');

  IF EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'admin_users' AND c.column_name = 'email'
  ) THEN
    EXECUTE pg_catalog.format(
      'INSERT INTO public.admin_users (id, user_id, email, role, status) VALUES (%s, $1, $2, $3, $4)',
      CASE WHEN v_admin_id_type = 'uuid' THEN 'gen_random_uuid()' ELSE quote_literal('adm-neg-1') END
    ) USING v_admin_uid, 'admin.verify.neg@test.manifold.ng', 'admin', 'active';

    EXECUTE pg_catalog.format(
      'INSERT INTO public.admin_users (id, user_id, email, role, status) VALUES (%s, $1, $2, $3, $4)',
      CASE WHEN v_admin_id_type = 'uuid' THEN 'gen_random_uuid()' ELSE quote_literal('adm-neg-ed') END
    ) USING v_editor_uid, 'editor.verify.neg@test.manifold.ng', 'editor', 'active';
  ELSE
    EXECUTE pg_catalog.format(
      'INSERT INTO public.admin_users (id, user_id, role, status) VALUES (%s, $1, $2, $3)',
      CASE WHEN v_admin_id_type = 'uuid' THEN 'gen_random_uuid()' ELSE quote_literal('adm-neg-1') END
    ) USING v_admin_uid, 'admin', 'active';

    EXECUTE pg_catalog.format(
      'INSERT INTO public.admin_users (id, user_id, role, status) VALUES (%s, $1, $2, $3)',
      CASE WHEN v_admin_id_type = 'uuid' THEN 'gen_random_uuid()' ELSE quote_literal('adm-neg-ed') END
    ) USING v_editor_uid, 'editor', 'active';
  END IF;

  EXECUTE pg_catalog.format(
    'INSERT INTO public.dealers (id, %s city, state, phone, is_verified, dealer_status) VALUES ($1::%s, $2, $3, $4, $5, true, $6)',
    CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='dealers' AND column_name='business_name')
         THEN 'business_name,' ELSE 'name,' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_dealer_a_id, 'Alpha Verify Motors', 'Lekki', 'Lagos', '+2348031234567', 'approved';

  EXECUTE pg_catalog.format(
    'INSERT INTO public.dealers (id, %s city, state, phone, is_verified, dealer_status) VALUES ($1::%s, $2, $3, $4, $5, true, $6)',
    CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='dealers' AND column_name='business_name')
         THEN 'business_name,' ELSE 'name,' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_dealer_b_id, 'Beta Verify Motors', 'Abuja', 'FCT', '+2348099988877', 'approved';

  EXECUTE pg_catalog.format(
    'INSERT INTO public.dealer_accounts (user_id, dealer_id, account_status) VALUES ($1, $2::%s, $3)',
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_dealer_a_uid, v_dealer_a_id, 'active';

  EXECUTE pg_catalog.format(
    'INSERT INTO public.dealer_accounts (user_id, dealer_id, account_status) VALUES ($1, $2::%s, $3)',
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_dealer_b_uid, v_dealer_b_id, 'active';

  EXECUTE pg_catalog.format(
    'INSERT INTO public.cars (id, slug, title, dealer_id, year, price, minimum_price, location, status)
     VALUES ($1::%s, $2, $3, $4::%s, 2024, 25000000, 22500000, $5, $6)',
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_car_a_id, 'verify-rx350-a', '2024 Lexus RX 350 Verify', v_dealer_a_id, 'Lekki', 'PUBLISHED';

  EXECUTE pg_catalog.format(
    'INSERT INTO public.cars (id, slug, title, dealer_id, year, price, minimum_price, location, status)
     VALUES ($1::%s, $2, $3, $4::%s, 2024, 52000000, 48000000, $5, $6)',
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_car_b_id, 'verify-gle-b', '2024 Mercedes GLE Verify', v_dealer_b_id, 'Abuja', 'PUBLISHED';

  EXECUTE pg_catalog.format(
    'INSERT INTO public.cars (id, slug, title, dealer_id, year, price, minimum_price, location, status)
     VALUES ($1::%s, $2, $3, $4::%s, 2022, 15000000, 14000000, $5, $6)',
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_car_sold_id, 'verify-accord-sold', '2022 Honda Accord Sold', v_dealer_a_id, 'Lekki', 'SOLD';

  -- 4. Verify minimum_price <= price constraint rejects floor > asking price
  BEGIN
    EXECUTE pg_catalog.format(
      'INSERT INTO public.cars (id, slug, title, dealer_id, year, price, minimum_price, location, status)
       VALUES ($1::%s, $2, $3, $4::%s, 2024, 20000000, 25000000, $5, $6)',
      CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
      CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
    ) USING CASE WHEN v_car_id_type = 'uuid' THEN gen_random_uuid()::TEXT ELSE 'car-bad-min-1' END,
      'bad-min-car', 'Bad Min Price', v_dealer_a_id, 'Lagos', 'DRAFT';
    RAISE EXCEPTION 'FAIL: cars.chk_cars_minimum_price_bounds must reject minimum_price > price.';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- 5. Verify buyer_inquiries routing modes preserved + seed negotiation rows as service_role
  SET LOCAL ROLE service_role;
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  EXECUTE pg_catalog.format(
    'INSERT INTO public.buyer_inquiries (id, car_id, dealer_id, full_name, phone_number, email, notes, status, routing_mode, dealer_visibility, released_to_dealer_at)
     VALUES ($1::%s, $2::%s, $3::%s, $4, $5, $6, $7, $8, $9, $10, NOW())',
    CASE WHEN v_inq_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_inq_a_id, v_car_a_id, v_dealer_a_id, 'Tunde Verify', '+2348011111111', 'tunde.verify@example.com', 'AI neg A', 'negotiating', 'ai_negotiation', 'released';

  EXECUTE pg_catalog.format(
    'INSERT INTO public.buyer_inquiries (id, car_id, dealer_id, full_name, phone_number, email, notes, status, routing_mode, dealer_visibility, released_to_dealer_at)
     VALUES ($1::%s, $2::%s, $3::%s, $4, $5, $6, $7, $8, $9, $10, NOW())',
    CASE WHEN v_inq_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_inq_b_id, v_car_b_id, v_dealer_b_id, 'Chidi Verify', '+2348022222222', 'chidi.verify@example.com', 'Legacy verify', 'new', 'legacy_dealer_direct', 'released';

  -- Ownership FK / trigger rejection tests
  BEGIN
    EXECUTE pg_catalog.format(
      'INSERT INTO public.phone_reveal_events (car_id, dealer_id, channel, event_kind, delivery_status)
       VALUES ($1::%s, $2::%s, ''phone'', ''phone_number_reveal'', ''revealed'')',
      CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
      CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
    ) USING v_car_a_id, v_dealer_b_id;
    RAISE EXCEPTION 'FAIL: phone_reveal_events must reject mismatched car_id / dealer_id.';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL; END;

  BEGIN
    EXECUTE pg_catalog.format(
      'INSERT INTO public.phone_reveal_events (car_id, dealer_id, channel, event_kind, delivery_status)
       VALUES ($1::%s, $2::%s, ''whatsapp'', ''phone_number_reveal'', ''revealed'')',
      CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
      CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
    ) USING v_car_a_id, v_dealer_a_id;
    RAISE EXCEPTION 'FAIL: phone_reveal_events must prevent whatsapp from using phone_number_reveal/revealed.';
  EXCEPTION WHEN check_violation THEN NULL; END;

  BEGIN
    EXECUTE pg_catalog.format(
      'INSERT INTO public.phone_reveal_events (car_id, dealer_id, channel, event_kind, delivery_status)
       VALUES ($1::%s, $2::%s, ''phone'', ''phone_number_reveal'', ''revealed'')',
      CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
      CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
    ) USING v_car_sold_id, v_dealer_a_id;
    RAISE EXCEPTION 'FAIL: SOLD vehicles must reject new phone_reveal_events.';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Insert valid phone reveal & whatsapp click intent events
  EXECUTE pg_catalog.format(
    'INSERT INTO public.phone_reveal_events (id, car_id, dealer_id, channel, event_kind, delivery_status, session_fingerprint, ip_hash)
     VALUES ($1, $2::%s, $3::%s, ''phone'', ''phone_number_reveal'', ''revealed'', ''hmac-fp-a'', ''hmac-ip-a''),
            ($4, $5::%s, $6::%s, ''whatsapp'', ''whatsapp_click_intent'', ''intent_only'', ''hmac-fp-b'', ''hmac-ip-b'')',
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_rev_a_id, v_car_a_id, v_dealer_a_id, v_rev_b_id, v_car_b_id, v_dealer_b_id;

  -- Insert valid negotiations A & B
  EXECUTE pg_catalog.format(
    'INSERT INTO public.vehicle_negotiations (id, car_id, dealer_id, inquiry_id, buyer_name, buyer_email, buyer_phone, asking_price, latest_offer_amount, status, session_secret_hash, ai_summary)
     VALUES ($1, $2::%s, $3::%s, $4::%s, $5, $6, $7, 25000000, 23000000, ''offer_pending'', $8, $9)',
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_inq_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_neg_a_id, v_car_a_id, v_dealer_a_id, v_inq_a_id, 'Tunde Verify', 'tunde.verify@example.com', '+2348011111111', 'secret-hash-a', 'Offer forwarded to dealer.';

  EXECUTE pg_catalog.format(
    'INSERT INTO public.vehicle_negotiations (id, car_id, dealer_id, inquiry_id, buyer_name, buyer_email, buyer_phone, asking_price, latest_offer_amount, status, session_secret_hash, ai_summary)
     VALUES ($1, $2::%s, $3::%s, $4::%s, $5, $6, $7, 52000000, 49000000, ''offer_pending'', $8, $9)',
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_inq_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_neg_b_id, v_car_b_id, v_dealer_b_id, v_inq_b_id, 'Chidi Verify', 'chidi.verify@example.com', '+2348022222222', 'secret-hash-b', 'Offer forwarded to dealer B.';

  -- Normalized messages & offers + AI offer/decision rejection check
  EXECUTE pg_catalog.format(
    'INSERT INTO public.vehicle_negotiation_messages (id, negotiation_id, car_id, dealer_id, sender_type, message_text, offer_amount)
     VALUES ($1, $2, $3::%s, $4::%s, ''buyer'', ''I offer 23m NGN'', 23000000)',
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_msg_a_id, v_neg_a_id, v_car_a_id, v_dealer_a_id;

  -- Append-only message immutability check
  BEGIN
    UPDATE public.vehicle_negotiation_messages SET message_text = 'tampered' WHERE id = v_msg_a_id;
    RAISE EXCEPTION 'FAIL: vehicle_negotiation_messages must be strictly append-only.';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- AI must be barred from creating offer/approval records
  BEGIN
    EXECUTE pg_catalog.format(
      'INSERT INTO public.vehicle_negotiation_offers (negotiation_id, car_id, dealer_id, actor_type, offer_type, amount, status)
       VALUES ($1, $2::%s, $3::%s, ''ai'', ''dealer_accept'', 23000000, ''accepted'')',
      CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
      CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
    ) USING v_neg_a_id, v_car_a_id, v_dealer_a_id;
    RAISE EXCEPTION 'FAIL: vehicle_negotiation_offers must forbid actor_type=ai.';
  EXCEPTION WHEN check_violation THEN NULL; END;

  EXECUTE pg_catalog.format(
    'INSERT INTO public.vehicle_negotiation_offers (id, negotiation_id, car_id, dealer_id, source_message_id, actor_type, offer_type, amount, status)
     VALUES ($1, $2, $3::%s, $4::%s, $5, ''buyer'', ''buyer_offer'', 23000000, ''pending'')',
    CASE WHEN v_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END,
    CASE WHEN v_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END
  ) USING v_offer_a_id, v_neg_a_id, v_car_a_id, v_dealer_a_id, v_msg_a_id;

  RESET ROLE;

  -- 6. PERSONA: anon (must have zero direct access to all engagement/negotiation tables)
  SET LOCAL ROLE anon;
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);

  FOREACH v_tbl IN ARRAY ARRAY[
    'phone_reveal_events',
    'vehicle_negotiations',
    'vehicle_negotiation_messages',
    'vehicle_negotiation_offers'
  ]
  LOOP
    BEGIN
      EXECUTE pg_catalog.format('SELECT COUNT(*) FROM public.%I', v_tbl);
      RAISE EXCEPTION 'FAIL(anon): direct SELECT on public.% must be denied.', v_tbl;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;

  RESET ROLE;

  -- 7. PERSONA: authenticated buyer/player (must see 0 rows & cannot write)
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_player_uid::TEXT)::TEXT, true);

  SELECT COUNT(*) INTO v_count FROM public.phone_reveal_events WHERE id IN (v_rev_a_id, v_rev_b_id);
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(player): phone_reveal_events leaked rows (%).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.vehicle_negotiations WHERE id IN (v_neg_a_id, v_neg_b_id);
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(player): vehicle_negotiations leaked rows (%).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.vehicle_negotiation_messages WHERE id = v_msg_a_id;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(player): vehicle_negotiation_messages leaked rows (%).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.vehicle_negotiation_offers WHERE id = v_offer_a_id;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(player): vehicle_negotiation_offers leaked rows (%).', v_count; END IF;

  RESET ROLE;

  -- 8. PERSONA: non-admin editor in admin_users (must be denied by is_active_admin())
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_editor_uid::TEXT)::TEXT, true);

  SELECT COUNT(*) INTO v_count FROM public.vehicle_negotiations WHERE id IN (v_neg_a_id, v_neg_b_id);
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(editor): non-admin role in admin_users gained access to vehicle_negotiations.'; END IF;

  SELECT COUNT(*) INTO v_count FROM public.phone_reveal_events WHERE id IN (v_rev_a_id, v_rev_b_id);
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(editor): non-admin role in admin_users gained access to phone_reveal_events.'; END IF;

  RESET ROLE;

  -- 9. PERSONA: Dealer A (sees ONLY Dealer A rows, denied session_secret_hash, denied writes)
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_dealer_a_uid::TEXT)::TEXT, true);

  SELECT COUNT(*) INTO v_count FROM public.phone_reveal_events WHERE id IN (v_rev_a_id, v_rev_b_id);
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(dealerA): expected 1 phone_reveal_event, got %.', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.vehicle_negotiations WHERE id IN (v_neg_a_id, v_neg_b_id);
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(dealerA): expected 1 vehicle_negotiation, got %.', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.vehicle_negotiation_messages WHERE negotiation_id IN (v_neg_a_id, v_neg_b_id);
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(dealerA): expected 1 negotiation message, got %.', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.vehicle_negotiation_offers WHERE negotiation_id IN (v_neg_a_id, v_neg_b_id);
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL(dealerA): expected 1 negotiation offer, got %.', v_count; END IF;

  BEGIN
    SELECT session_secret_hash INTO v_secret_hash FROM public.vehicle_negotiations WHERE id = v_neg_a_id;
    RAISE EXCEPTION 'FAIL(dealerA): reading session_secret_hash must raise insufficient_privilege.';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    UPDATE public.vehicle_negotiations SET status = 'accepted' WHERE id = v_neg_a_id;
    RAISE EXCEPTION 'FAIL(dealerA): direct authenticated UPDATE on vehicle_negotiations must be denied.';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  RESET ROLE;

  -- 10. PERSONA: Dealer B (must see 0 of Dealer A rows)
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_dealer_b_uid::TEXT)::TEXT, true);

  SELECT COUNT(*) INTO v_count FROM public.vehicle_negotiations WHERE id = v_neg_a_id;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL(dealerB): cross-dealer access leaked Dealer A negotiation.'; END IF;

  RESET ROLE;

  -- 11. PERSONA: Active Admin (reads oversight columns across dealers, denied session_secret_hash & direct writes)
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_admin_uid::TEXT)::TEXT, true);

  SELECT COUNT(*) INTO v_count FROM public.vehicle_negotiations WHERE id IN (v_neg_a_id, v_neg_b_id);
  IF v_count <> 2 THEN RAISE EXCEPTION 'FAIL(admin): active admin expected 2 negotiations, got %.', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.phone_reveal_events WHERE id IN (v_rev_a_id, v_rev_b_id);
  IF v_count <> 2 THEN RAISE EXCEPTION 'FAIL(admin): active admin expected 2 phone reveal events, got %.', v_count; END IF;

  BEGIN
    SELECT session_secret_hash INTO v_secret_hash FROM public.vehicle_negotiations WHERE id = v_neg_a_id;
    RAISE EXCEPTION 'FAIL(admin): client-side SELECT of session_secret_hash must remain denied.';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    UPDATE public.vehicle_negotiations SET agreed_price = 1 WHERE id = v_neg_a_id;
    RAISE EXCEPTION 'FAIL(admin): direct authenticated UPDATE on vehicle_negotiations must remain denied.';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  RESET ROLE;

  RAISE NOTICE 'PASS: All buyer engagement & negotiation PostgreSQL security assertions succeeded (rolling back fixtures).';
END $$;

ROLLBACK;
