-- ==============================================================================
-- MANIFOLD — Phase 2A / 2A.1 Server-Authority, Rate-Limit, Sale RPC & PII Hardening
-- ==============================================================================
-- Status: PREPARED FOR DBA REVIEW (Do NOT execute automatically against live DB)
-- Execution Order: Apply AFTER src/db/security-hardening-phase2a.sql
--
-- Scope:
--   1. Distributed rate-limiting store (public.api_rate_limits) + bounded-cleanup
--      SECURITY DEFINER RPC (public.consume_rate_limit).
--   2. Server-authoritative transactional sale finalization RPC
--      (public.admin_finalize_vehicle_sale) inspecting all 6 ID/FK column types,
--      validating UUID formats, enforcing pending/completed/cancelled state
--      transitions, recording audit actor attribution, and locking car rows.
--   3. Buyer enquiry lead-routing & PII isolation (historical vehicle-linked
--      classification before default assignment, FORCE RLS, column-level UPDATE
--      grants, and BEFORE UPDATE column governance trigger).
--   4. AI telemetry & governance hardening:
--      - public.ai_usage_logs (service_role writes only; admin reads only).
--      - public.ai_search_analytics (raw rows admin-only; non-PII grouped
--        public.get_dealer_search_analytics_summary() RPC for approved dealers).
--      - public.ai_feature_settings (admin-only table access with FORCE RLS;
--        non-sensitive public.get_public_ai_feature_flags() RPC).
--   5. Security-invoker public.public_cars projection view (explicit physical
--      columns without to_jsonb(c)), public.is_car_published() helper for
--      car_media/car_images, public.get_public_cars() RPC, and complete
--      REVOKE of anon direct access to public.cars.
--
-- Non-destructive & Idempotent:
--   - Uses IF EXISTS / IF NOT EXISTS, CREATE OR REPLACE, and pg_catalog checks.
--   - Never uses DROP CASCADE, never deletes production data, and leaves all
--     Phase 2B commercial/floor-pricing schema changes untouched.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. DISTRIBUTED RATE-LIMIT STORE & ATOMIC RPC
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  request_count INTEGER NOT NULL DEFAULT 1,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reset_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_rate_limits_reset_at
  ON public.api_rate_limits (reset_at);

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_rate_limits FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.api_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.api_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_bucket_key TEXT,
  p_window_ms BIGINT,
  p_max_requests INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.clock_timestamp();
  v_window_ms BIGINT := GREATEST(1000::BIGINT, LEAST(86400000::BIGINT, COALESCE(p_window_ms, 60000)));
  v_max_requests INTEGER := GREATEST(1, LEAST(100000, COALESCE(p_max_requests, 60)));
  v_bucket_key TEXT;
  v_new_reset TIMESTAMPTZ;
  v_count INTEGER;
  v_reset_at TIMESTAMPTZ;
  v_allowed BOOLEAN;
BEGIN
  IF p_bucket_key IS NULL OR pg_catalog.btrim(p_bucket_key) = '' THEN
    RAISE EXCEPTION 'p_bucket_key is required' USING ERRCODE = '22023';
  END IF;

  v_bucket_key := pg_catalog.left(pg_catalog.btrim(p_bucket_key), 240);
  v_new_reset := v_now + ((v_window_ms::NUMERIC / 1000.0)::TEXT || ' seconds')::INTERVAL;

  -- Bounded opportunistic pruning of expired rate-limit buckets (~5% of calls, O(100) rows)
  IF pg_catalog.random() < 0.05 THEN
    DELETE FROM public.api_rate_limits
    WHERE bucket_key IN (
      SELECT arl.bucket_key
      FROM public.api_rate_limits arl
      WHERE arl.reset_at <= v_now - INTERVAL '5 minutes'
      ORDER BY arl.reset_at ASC
      LIMIT 100
    );
  END IF;

  INSERT INTO public.api_rate_limits (
    bucket_key,
    request_count,
    window_started_at,
    reset_at,
    updated_at
  )
  VALUES (
    v_bucket_key,
    1,
    v_now,
    v_new_reset,
    v_now
  )
  ON CONFLICT (bucket_key) DO UPDATE SET
    request_count = CASE
      WHEN public.api_rate_limits.reset_at <= v_now THEN 1
      ELSE public.api_rate_limits.request_count + 1
    END,
    window_started_at = CASE
      WHEN public.api_rate_limits.reset_at <= v_now THEN v_now
      ELSE public.api_rate_limits.window_started_at
    END,
    reset_at = CASE
      WHEN public.api_rate_limits.reset_at <= v_now THEN v_new_reset
      ELSE public.api_rate_limits.reset_at
    END,
    updated_at = v_now
  RETURNING request_count, reset_at
  INTO v_count, v_reset_at;

  v_allowed := (v_count <= v_max_requests);

  RETURN pg_catalog.jsonb_build_object(
    'allowed', v_allowed,
    'request_count', v_count,
    'remaining', GREATEST(0, v_max_requests - v_count),
    'reset_at', v_reset_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_rate_limit(TEXT, BIGINT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, BIGINT, INTEGER) TO service_role;

-- ------------------------------------------------------------------------------
-- 2. TRANSACTIONAL SERVER-AUTHORITATIVE SALE FINALIZATION RPC
-- ------------------------------------------------------------------------------
-- Drop previous 7-argument signature cleanly without CASCADE to prevent overload ambiguity
DROP FUNCTION IF EXISTS public.admin_finalize_vehicle_sale(TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT);

CREATE OR REPLACE FUNCTION public.admin_finalize_vehicle_sale(
  p_sale_id TEXT,
  p_car_id TEXT,
  p_buyer_name TEXT,
  p_buyer_phone TEXT DEFAULT '',
  p_buyer_email TEXT DEFAULT '',
  p_sale_price BIGINT DEFAULT 0,
  p_status TEXT DEFAULT 'completed',
  p_actor_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_uuid_regex CONSTANT TEXT := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_jwt_role TEXT := pg_catalog.lower(
    COALESCE(
      NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
      (NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
      ''
    )
  );
  v_is_trusted_server BOOLEAN := (
    current_user IN ('postgres', 'supabase_admin', 'service_role')
    OR v_jwt_role = 'service_role'
  );
  v_actor_uid UUID;
  v_audit_user_id UUID := NULL;
  v_car public.cars%ROWTYPE;
  v_has_completed_sale BOOLEAN := false;
  v_dealer_id TEXT;
  v_sale_status TEXT;
  v_comm_status TEXT;
  v_sale_id_type TEXT;
  v_sale_car_id_type TEXT;
  v_sale_dealer_id_type TEXT;
  v_comm_id_type TEXT;
  v_comm_sale_id_type TEXT;
  v_comm_dealer_id_type TEXT;
  v_effective_sale_id TEXT;
  v_effective_comm_id TEXT;
  v_comm_pct NUMERIC := NULL;
  v_comm_fixed BIGINT := 0;
  v_comm_type TEXT := 'percentage';
  v_comm_amount BIGINT := 0;
  v_net_proceeds BIGINT := 0;
  v_rule_id TEXT := NULL;
  v_rule_name TEXT := NULL;
  v_rec RECORD;
  v_row_json JSONB;
  v_sale_id_cast TEXT;
  v_sale_car_cast TEXT;
  v_sale_dealer_cast TEXT;
  v_comm_id_cast TEXT;
  v_comm_sale_cast TEXT;
  v_comm_dealer_cast TEXT;
BEGIN
  IF NOT v_is_trusted_server THEN
    IF auth.uid() IS NULL OR NOT public.is_active_admin() THEN
      RAISE EXCEPTION 'Permission denied: active MANIFOLD administrator authorization is required to finalize sales.'
        USING ERRCODE = '42501';
    END IF;
    v_actor_uid := auth.uid();
  ELSE
    v_actor_uid := COALESCE(auth.uid(), p_actor_user_id);
  END IF;

  IF p_car_id IS NULL OR pg_catalog.btrim(p_car_id) = '' THEN
    RAISE EXCEPTION 'Vehicle ID is required.' USING ERRCODE = '22023';
  END IF;

  IF p_buyer_name IS NULL OR pg_catalog.btrim(p_buyer_name) = '' THEN
    RAISE EXCEPTION 'Buyer name is required.' USING ERRCODE = '22023';
  END IF;

  IF p_sale_price IS NULL OR p_sale_price <= 0 THEN
    RAISE EXCEPTION 'Sale price must be greater than zero.' USING ERRCODE = '22023';
  END IF;

  v_sale_status := pg_catalog.lower(COALESCE(NULLIF(pg_catalog.btrim(p_status), ''), 'completed'));
  IF v_sale_status NOT IN ('pending', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid sale status: %', v_sale_status USING ERRCODE = '22023';
  END IF;

  v_comm_status := CASE
    WHEN v_sale_status = 'cancelled' THEN 'cancelled'
    ELSE 'pending'
  END;

  -- Lock target car row to prevent duplicate or concurrent double-sales
  SELECT *
  INTO v_car
  FROM public.cars c
  WHERE c.id::TEXT = pg_catalog.btrim(p_car_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vehicle not found.' USING ERRCODE = 'P0002';
  END IF;

  IF pg_catalog.upper(COALESCE(v_car.status::TEXT, '')) = 'SOLD' THEN
    RAISE EXCEPTION 'This vehicle is already marked as SOLD.' USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.sales s
    WHERE s.car_id::TEXT = v_car.id::TEXT
      AND pg_catalog.lower(COALESCE(s.status::TEXT, '')) = 'completed'
  ) INTO v_has_completed_sale;

  IF v_has_completed_sale THEN
    RAISE EXCEPTION 'A completed sale already exists for this vehicle.' USING ERRCODE = '23505';
  END IF;

  v_dealer_id := NULLIF(pg_catalog.btrim(COALESCE(v_car.dealer_id::TEXT, '')), '');

  -- 1. Check active dealer-specific commission agreement if table exists
  IF v_dealer_id IS NOT NULL AND pg_catalog.to_regclass('public.commission_agreements') IS NOT NULL THEN
    FOR v_rec IN
      SELECT pg_catalog.to_jsonb(ca) AS doc
      FROM public.commission_agreements ca
      WHERE ca.dealer_id::TEXT = v_dealer_id
      ORDER BY
        (pg_catalog.to_jsonb(ca)->>'effective_from')::TIMESTAMPTZ DESC NULLS LAST,
        (pg_catalog.to_jsonb(ca)->>'created_at')::TIMESTAMPTZ DESC NULLS LAST
    LOOP
      v_row_json := v_rec.doc;
      IF (
        CASE
          WHEN v_row_json ? 'status' THEN pg_catalog.lower(COALESCE(v_row_json->>'status', '')) = 'active'
          ELSE COALESCE((v_row_json->>'is_active')::BOOLEAN, (v_row_json->>'active')::BOOLEAN, true)
        END
      )
      AND (
        NULLIF(v_row_json->>'effective_from', '') IS NULL
        OR (v_row_json->>'effective_from')::TIMESTAMPTZ <= v_now
      )
      AND (
        NULLIF(v_row_json->>'effective_until', '') IS NULL
        OR (v_row_json->>'effective_until')::TIMESTAMPTZ >= v_now
      ) THEN
        v_comm_pct := GREATEST(0, COALESCE(
          NULLIF(v_row_json->>'custom_percentage', '')::NUMERIC,
          NULLIF(v_row_json->>'commission_percentage', '')::NUMERIC,
          NULLIF(v_row_json->>'rate_percentage', '')::NUMERIC,
          0
        ));
        v_comm_fixed := GREATEST(0::BIGINT, COALESCE(
          NULLIF(v_row_json->>'custom_fixed_fee', '')::BIGINT,
          NULLIF(v_row_json->>'fixed_fee', '')::BIGINT,
          NULLIF(v_row_json->>'flat_fee', '')::BIGINT,
          0
        ));
        v_rule_id := v_row_json->>'id';
        v_rule_name := COALESCE(NULLIF(v_row_json->>'agreement_name', ''), 'Dealer Commission Agreement');
        EXIT;
      END IF;
    END LOOP;
  END IF;

  -- 2. Fall back to active commission_rules tier matching p_sale_price (deterministic tie-breaking)
  IF v_comm_pct IS NULL AND pg_catalog.to_regclass('public.commission_rules') IS NOT NULL THEN
    FOR v_rec IN
      SELECT pg_catalog.to_jsonb(cr) AS doc
      FROM public.commission_rules cr
      ORDER BY
        cr.min_price ASC,
        (pg_catalog.to_jsonb(cr)->>'effective_from')::TIMESTAMPTZ DESC NULLS LAST,
        (pg_catalog.to_jsonb(cr)->>'created_at')::TIMESTAMPTZ DESC NULLS LAST
    LOOP
      v_row_json := v_rec.doc;
      IF COALESCE((v_row_json->>'is_active')::BOOLEAN, (v_row_json->>'active')::BOOLEAN, true) = true
         AND pg_catalog.upper(COALESCE(NULLIF(v_row_json->>'currency', ''), 'NGN')) = 'NGN'
         AND (
           NULLIF(v_row_json->>'effective_from', '') IS NULL
           OR (v_row_json->>'effective_from')::TIMESTAMPTZ <= v_now
         )
         AND (
           NULLIF(v_row_json->>'effective_until', '') IS NULL
           OR (v_row_json->>'effective_until')::TIMESTAMPTZ >= v_now
         )
         AND p_sale_price >= COALESCE(NULLIF(v_row_json->>'min_price', '')::BIGINT, 0)
         AND (
           NULLIF(v_row_json->>'max_price', '') IS NULL
           OR p_sale_price <= (v_row_json->>'max_price')::BIGINT
         ) THEN
        v_comm_pct := GREATEST(0, COALESCE(NULLIF(v_row_json->>'commission_percentage', '')::NUMERIC, 0));
        v_comm_fixed := GREATEST(0::BIGINT, COALESCE(NULLIF(v_row_json->>'fixed_fee', '')::BIGINT, 0));
        v_rule_id := v_row_json->>'id';
        v_rule_name := COALESCE(NULLIF(v_row_json->>'name', ''), 'Commission Tier');
        EXIT;
      END IF;
    END LOOP;
  END IF;

  IF v_comm_pct IS NULL THEN
    RAISE EXCEPTION 'No active commission rule matches sale price %.', p_sale_price
      USING ERRCODE = '22023';
  END IF;

  v_comm_type := CASE WHEN v_comm_pct > 0 THEN 'percentage' ELSE 'fixed' END;
  v_comm_amount := GREATEST(
    0::BIGINT,
    pg_catalog.round((p_sale_price::NUMERIC * v_comm_pct) / 100.0)::BIGINT + COALESCE(v_comm_fixed, 0)
  );
  v_net_proceeds := GREATEST(0::BIGINT, p_sale_price - v_comm_amount);

  -- Inspect ALL 6 ID and FK column types (sales.id, sales.car_id, sales.dealer_id, commissions.id, commissions.sale_id, commissions.dealer_id)
  SELECT
    MAX(CASE WHEN table_name = 'sales' AND column_name = 'id' THEN data_type END),
    MAX(CASE WHEN table_name = 'sales' AND column_name = 'car_id' THEN data_type END),
    MAX(CASE WHEN table_name = 'sales' AND column_name = 'dealer_id' THEN data_type END),
    MAX(CASE WHEN table_name = 'commissions' AND column_name = 'id' THEN data_type END),
    MAX(CASE WHEN table_name = 'commissions' AND column_name = 'sale_id' THEN data_type END),
    MAX(CASE WHEN table_name = 'commissions' AND column_name = 'dealer_id' THEN data_type END)
  INTO
    v_sale_id_type,
    v_sale_car_id_type,
    v_sale_dealer_id_type,
    v_comm_id_type,
    v_comm_sale_id_type,
    v_comm_dealer_id_type
  FROM information_schema.columns c
  WHERE c.table_schema = 'public'
    AND c.table_name IN ('sales', 'commissions')
    AND c.column_name IN ('id', 'car_id', 'dealer_id', 'sale_id');

  -- Validate non-null legacy IDs against UUID target columns rather than silently discarding data
  IF v_sale_car_id_type = 'uuid' AND v_car.id::TEXT !~* v_uuid_regex THEN
    RAISE EXCEPTION 'Vehicle ID "%" is not a valid UUID for public.sales.car_id.', v_car.id::TEXT
      USING ERRCODE = '22P02';
  END IF;

  IF v_dealer_id IS NOT NULL AND v_sale_dealer_id_type = 'uuid' AND v_dealer_id !~* v_uuid_regex THEN
    RAISE EXCEPTION 'Dealer ID "%" is not a valid UUID for public.sales.dealer_id.', v_dealer_id
      USING ERRCODE = '22P02';
  END IF;

  IF v_dealer_id IS NOT NULL AND v_comm_dealer_id_type = 'uuid' AND v_dealer_id !~* v_uuid_regex THEN
    RAISE EXCEPTION 'Dealer ID "%" is not a valid UUID for public.commissions.dealer_id.', v_dealer_id
      USING ERRCODE = '22P02';
  END IF;

  IF v_sale_id_type = 'uuid' OR v_comm_sale_id_type = 'uuid' THEN
    v_effective_sale_id := CASE
      WHEN p_sale_id ~* v_uuid_regex THEN pg_catalog.btrim(p_sale_id)
      ELSE pg_catalog.gen_random_uuid()::TEXT
    END;
  ELSE
    v_effective_sale_id := COALESCE(
      NULLIF(pg_catalog.btrim(p_sale_id), ''),
      'sale-' || pg_catalog.gen_random_uuid()::TEXT
    );
  END IF;

  IF v_comm_id_type = 'uuid' THEN
    v_effective_comm_id := pg_catalog.gen_random_uuid()::TEXT;
  ELSE
    v_effective_comm_id := 'comm-' || v_effective_sale_id;
  END IF;

  v_sale_id_cast := CASE WHEN v_sale_id_type = 'uuid' THEN 'uuid' ELSE 'text' END;
  v_sale_car_cast := CASE WHEN v_sale_car_id_type = 'uuid' THEN 'uuid' ELSE 'text' END;
  v_sale_dealer_cast := CASE WHEN v_sale_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END;
  v_comm_id_cast := CASE WHEN v_comm_id_type = 'uuid' THEN 'uuid' ELSE 'text' END;
  v_comm_sale_cast := CASE WHEN v_comm_sale_id_type = 'uuid' THEN 'uuid' ELSE 'text' END;
  v_comm_dealer_cast := CASE WHEN v_comm_dealer_id_type = 'uuid' THEN 'uuid' ELSE 'text' END;

  EXECUTE pg_catalog.format(
    'INSERT INTO public.sales (id, car_id, dealer_id, buyer_name, buyer_phone, buyer_email, sale_price, status, sale_date, created_at)
     VALUES ($1::%s, $2::%s, $3::%s, $4, $5, $6, $7, $8, $9, $9)',
    v_sale_id_cast,
    v_sale_car_cast,
    v_sale_dealer_cast
  )
  USING
    v_effective_sale_id,
    v_car.id::TEXT,
    v_dealer_id,
    pg_catalog.btrim(p_buyer_name),
    COALESCE(pg_catalog.btrim(p_buyer_phone), ''),
    COALESCE(pg_catalog.btrim(p_buyer_email), ''),
    p_sale_price,
    v_sale_status,
    v_now;

  EXECUTE pg_catalog.format(
    'INSERT INTO public.commissions (id, sale_id, dealer_id, commission_type, commission_rate, commission_amount, currency, status, created_at)
     VALUES ($1::%s, $2::%s, $3::%s, $4, $5, $6, $7, $8, $9)',
    v_comm_id_cast,
    v_comm_sale_cast,
    v_comm_dealer_cast
  )
  USING
    v_effective_comm_id,
    v_effective_sale_id,
    v_dealer_id,
    v_comm_type,
    v_comm_pct,
    v_comm_amount,
    'NGN',
    v_comm_status,
    v_now;

  -- Only mark vehicle SOLD when sale status is completed
  IF v_sale_status = 'completed' THEN
    UPDATE public.cars
    SET status = 'SOLD',
        updated_at = v_now
    WHERE id::TEXT = v_car.id::TEXT;
  END IF;

  IF pg_catalog.to_regclass('public.audit_logs') IS NOT NULL THEN
    -- Preserve FK safety when audit_logs.user_id references public.profiles(id)
    IF v_actor_uid IS NOT NULL THEN
      IF pg_catalog.to_regclass('public.profiles') IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = v_actor_uid) THEN
          v_audit_user_id := v_actor_uid;
        END IF;
      ELSE
        v_audit_user_id := v_actor_uid;
      END IF;
    END IF;

    INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, details)
    VALUES (
      v_audit_user_id,
      'ADMIN_FINALIZE_SALE',
      'sales',
      v_effective_sale_id,
      pg_catalog.jsonb_build_object(
        'actor_user_id', v_actor_uid,
        'car_id', v_car.id::TEXT,
        'dealer_id', v_dealer_id,
        'sale_status', v_sale_status,
        'sale_price', p_sale_price,
        'commission_rate', v_comm_pct,
        'commission_amount', v_comm_amount,
        'commission_status', v_comm_status,
        'net_dealer_proceeds', v_net_proceeds,
        'rule_id', v_rule_id,
        'rule_name', v_rule_name
      )
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'sale', pg_catalog.jsonb_build_object(
      'id', v_effective_sale_id,
      'car_id', v_car.id::TEXT,
      'car_title', COALESCE(v_car.title, 'Sold Vehicle'),
      'dealer_id', v_dealer_id,
      'buyer_name', pg_catalog.btrim(p_buyer_name),
      'buyer_phone', COALESCE(pg_catalog.btrim(p_buyer_phone), ''),
      'buyer_email', COALESCE(pg_catalog.btrim(p_buyer_email), ''),
      'sale_price', p_sale_price,
      'status', v_sale_status,
      'sale_date', v_now,
      'created_at', v_now
    ),
    'commission', pg_catalog.jsonb_build_object(
      'id', v_effective_comm_id,
      'sale_id', v_effective_sale_id,
      'dealer_id', v_dealer_id,
      'commission_type', v_comm_type,
      'commission_rate', v_comm_pct,
      'commission_amount', v_comm_amount,
      'currency', 'NGN',
      'status', v_comm_status,
      'created_at', v_now
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_finalize_vehicle_sale(TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_finalize_vehicle_sale(TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, UUID) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 3. BUYER INQUIRIES LEAD ROUTING, HISTORICAL BACKFILL & COLUMN GOVERNANCE
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_buyer_inquiries_column_governance()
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
  v_new_clean JSONB;
  v_old_clean JSONB;
  v_new_status TEXT;
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RETURN NEW;
  END IF;

  v_new_json := pg_catalog.to_jsonb(NEW);
  v_new_status := pg_catalog.lower(COALESCE(NULLIF(pg_catalog.btrim(v_new_json->>'status'), ''), 'new'));

  IF v_new_status NOT IN (
    'new',
    'contacted',
    'qualified',
    'viewing_scheduled',
    'negotiating',
    'won',
    'lost',
    'closed'
  ) THEN
    RAISE EXCEPTION 'Invalid enquiry status: %', v_new_status USING ERRCODE = '22023';
  END IF;

  -- Trusted server service_role / migrations / active admins may perform full updates
  IF current_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin', 'service_role')
     OR v_jwt_role = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL AND public.is_active_admin() THEN
    RETURN NEW;
  END IF;

  v_old_json := pg_catalog.to_jsonb(OLD);
  v_new_clean := v_new_json - 'status' - 'updated_at';
  v_old_clean := v_old_json - 'status' - 'updated_at';

  IF v_new_clean IS DISTINCT FROM v_old_clean THEN
    RAISE EXCEPTION 'Permission denied: dealers may only update status and updated_at on released buyer enquiries.'
      USING ERRCODE = '42501';
  END IF;

  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_buyer_inquiries_column_governance() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_pol RECORD;
  v_has_car_id BOOLEAN := false;
BEGIN
  IF pg_catalog.to_regclass('public.buyer_inquiries') IS NULL THEN
    RETURN;
  END IF;

  -- Add columns WITHOUT default on routing_mode/dealer_visibility first so legacy NULL rows can be classified accurately
  ALTER TABLE public.buyer_inquiries
    ADD COLUMN IF NOT EXISTS dealer_id TEXT,
    ADD COLUMN IF NOT EXISTS routing_mode TEXT,
    ADD COLUMN IF NOT EXISTS dealer_visibility TEXT,
    ADD COLUMN IF NOT EXISTS released_to_dealer_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'buyer_inquiries' AND c.column_name = 'car_id'
  ) INTO v_has_car_id;

  -- Backfill dealer_id safely from cars when car_id is present
  IF v_has_car_id AND pg_catalog.to_regclass('public.cars') IS NOT NULL THEN
    UPDATE public.buyer_inquiries bi
    SET dealer_id = c.dealer_id::TEXT
    FROM public.cars c
    WHERE bi.dealer_id IS NULL
      AND bi.car_id IS NOT NULL
      AND c.id::TEXT = bi.car_id::TEXT
      AND c.dealer_id IS NOT NULL;

    -- Preserve pre-existing historical dealer-vehicle leads (only where dealer_visibility IS NULL)
    UPDATE public.buyer_inquiries bi
    SET dealer_visibility = 'released',
        routing_mode = COALESCE(NULLIF(pg_catalog.btrim(bi.routing_mode), ''), 'legacy_dealer_direct'),
        released_to_dealer_at = COALESCE(bi.released_to_dealer_at, bi.created_at, pg_catalog.now()),
        updated_at = COALESCE(bi.updated_at, bi.created_at, pg_catalog.now())
    FROM public.cars c
    WHERE bi.dealer_visibility IS NULL
      AND bi.car_id IS NOT NULL
      AND c.id::TEXT = bi.car_id::TEXT
      AND c.dealer_id IS NOT NULL;
  END IF;

  -- Classify remaining legacy unattributable/general concierge rows as hidden_manifold_managed
  UPDATE public.buyer_inquiries
  SET dealer_visibility = 'hidden_manifold_managed',
      routing_mode = COALESCE(NULLIF(pg_catalog.btrim(routing_mode), ''), 'legacy_unattributed_review'),
      updated_at = COALESCE(updated_at, created_at, pg_catalog.now())
  WHERE dealer_visibility IS NULL;

  -- Set strict defaults for all future inserts
  ALTER TABLE public.buyer_inquiries
    ALTER COLUMN routing_mode SET DEFAULT 'manifold_concierge',
    ALTER COLUMN dealer_visibility SET DEFAULT 'hidden_manifold_managed',
    ALTER COLUMN updated_at SET DEFAULT NOW();

  ALTER TABLE public.buyer_inquiries ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.buyer_inquiries FORCE ROW LEVEL SECURITY;

  FOR v_pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'buyer_inquiries'
  LOOP
    EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.buyer_inquiries', v_pol.policyname);
  END LOOP;

  -- Buyer submissions flow exclusively through rate-limited backend /api/inquiries (service_role).
  -- Column-level privileges lock down authenticated updates strictly to status & updated_at.
  REVOKE ALL ON public.buyer_inquiries FROM PUBLIC, anon, authenticated;
  GRANT SELECT ON public.buyer_inquiries TO authenticated;
  GRANT UPDATE (status, updated_at) ON public.buyer_inquiries TO authenticated;
  GRANT ALL ON public.buyer_inquiries TO service_role;

  CREATE POLICY "Admins full access inquiries" ON public.buyer_inquiries
    FOR ALL
    TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin());

  IF pg_catalog.to_regproc('public.current_dealer_id()') IS NOT NULL
     AND pg_catalog.to_regproc('public.is_approved_dealer()') IS NOT NULL THEN
    CREATE POLICY "Dealers view released inquiries for own cars" ON public.buyer_inquiries
      FOR SELECT
      TO authenticated
      USING (
        public.is_approved_dealer()
        AND public.current_dealer_id() IS NOT NULL
        AND pg_catalog.lower(COALESCE(dealer_visibility, 'hidden_manifold_managed')) = 'released'
        AND EXISTS (
          SELECT 1
          FROM public.cars c
          WHERE c.id::TEXT = buyer_inquiries.car_id::TEXT
            AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
        )
      );

    CREATE POLICY "Dealers update status on own released inquiries" ON public.buyer_inquiries
      FOR UPDATE
      TO authenticated
      USING (
        public.is_approved_dealer()
        AND public.current_dealer_id() IS NOT NULL
        AND pg_catalog.lower(COALESCE(dealer_visibility, 'hidden_manifold_managed')) = 'released'
        AND EXISTS (
          SELECT 1
          FROM public.cars c
          WHERE c.id::TEXT = buyer_inquiries.car_id::TEXT
            AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
        )
      )
      WITH CHECK (
        public.is_approved_dealer()
        AND public.current_dealer_id() IS NOT NULL
        AND pg_catalog.lower(COALESCE(dealer_visibility, 'hidden_manifold_managed')) = 'released'
        AND EXISTS (
          SELECT 1
          FROM public.cars c
          WHERE c.id::TEXT = buyer_inquiries.car_id::TEXT
            AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
        )
      );
  END IF;

  DROP TRIGGER IF EXISTS trg_enforce_buyer_inquiries_column_governance ON public.buyer_inquiries;
  CREATE TRIGGER trg_enforce_buyer_inquiries_column_governance
    BEFORE UPDATE ON public.buyer_inquiries
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_buyer_inquiries_column_governance();
END $$;

-- ------------------------------------------------------------------------------
-- 4. AI USAGE LOGS, SEARCH ANALYTICS & FEATURE SETTINGS GOVERNANCE
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  -- 4A. public.ai_usage_logs (service_role writes only; admin reads only)
  IF pg_catalog.to_regclass('public.ai_usage_logs') IS NOT NULL THEN
    ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.ai_usage_logs FORCE ROW LEVEL SECURITY;

    FOR v_pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'ai_usage_logs'
    LOOP
      EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.ai_usage_logs', v_pol.policyname);
    END LOOP;

    REVOKE ALL ON public.ai_usage_logs FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON public.ai_usage_logs TO authenticated;
    GRANT ALL ON public.ai_usage_logs TO service_role;

    CREATE POLICY "Admins read all AI usage logs" ON public.ai_usage_logs
      FOR SELECT
      TO authenticated
      USING (public.is_active_admin());
  END IF;

  -- 4B. public.ai_search_analytics (raw rows & query_text restricted strictly to active admins)
  IF pg_catalog.to_regclass('public.ai_search_analytics') IS NOT NULL THEN
    ALTER TABLE public.ai_search_analytics ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.ai_search_analytics FORCE ROW LEVEL SECURITY;

    FOR v_pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'ai_search_analytics'
    LOOP
      EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.ai_search_analytics', v_pol.policyname);
    END LOOP;

    REVOKE ALL ON public.ai_search_analytics FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON public.ai_search_analytics TO authenticated;
    GRANT ALL ON public.ai_search_analytics TO service_role;

    CREATE POLICY "Admins read all search analytics" ON public.ai_search_analytics
      FOR SELECT
      TO authenticated
      USING (public.is_active_admin());
  END IF;

  -- 4C. public.ai_feature_settings (admin-only configuration & budgets; FORCE RLS)
  IF pg_catalog.to_regclass('public.ai_feature_settings') IS NOT NULL THEN
    ALTER TABLE public.ai_feature_settings ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.ai_feature_settings FORCE ROW LEVEL SECURITY;

    FOR v_pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'ai_feature_settings'
    LOOP
      EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.ai_feature_settings', v_pol.policyname);
    END LOOP;

    REVOKE ALL ON public.ai_feature_settings FROM PUBLIC, anon, authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_feature_settings TO authenticated;
    GRANT ALL ON public.ai_feature_settings TO service_role;

    CREATE POLICY "Admins manage AI feature settings" ON public.ai_feature_settings
      FOR ALL
      TO authenticated
      USING (public.is_active_admin())
      WITH CHECK (public.is_active_admin());
  END IF;
END $$;

-- Grouped non-PII search demand summary for approved dealers (zero query_text, zero raw rows)
CREATE OR REPLACE FUNCTION public.get_dealer_search_analytics_summary()
RETURNS TABLE (
  parsed_make TEXT,
  parsed_model TEXT,
  parsed_body_type TEXT,
  parsed_location TEXT,
  parsed_condition TEXT,
  search_count BIGINT,
  zero_result_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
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
  v_is_trusted_server BOOLEAN := (
    current_user IN ('postgres', 'supabase_admin', 'service_role')
    OR v_jwt_role = 'service_role'
  );
BEGIN
  IF NOT v_is_trusted_server THEN
    IF auth.uid() IS NULL
       OR (NOT public.is_active_admin() AND NOT public.is_approved_dealer()) THEN
      RAISE EXCEPTION 'Permission denied: approved dealer or admin access required.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF pg_catalog.to_regclass('public.ai_search_analytics') IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    NULLIF(pg_catalog.btrim(sa.parsed_make), '') AS parsed_make,
    NULLIF(pg_catalog.btrim(sa.parsed_model), '') AS parsed_model,
    NULLIF(pg_catalog.btrim(sa.parsed_body_type), '') AS parsed_body_type,
    NULLIF(pg_catalog.btrim(sa.parsed_location), '') AS parsed_location,
    NULLIF(pg_catalog.btrim(sa.parsed_condition), '') AS parsed_condition,
    pg_catalog.count(*)::BIGINT AS search_count,
    pg_catalog.count(*) FILTER (WHERE COALESCE(sa.zero_results, false))::BIGINT AS zero_result_count
  FROM public.ai_search_analytics sa
  WHERE sa.created_at >= pg_catalog.now() - INTERVAL '90 days'
  GROUP BY 1, 2, 3, 4, 5
  ORDER BY search_count DESC
  LIMIT 100;
END;
$$;

REVOKE ALL ON FUNCTION public.get_dealer_search_analytics_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dealer_search_analytics_summary() TO authenticated, service_role;

-- Public non-sensitive AI feature availability projection (excludes monthly_budget_usd, model_override, updated_by, internal caps)
CREATE OR REPLACE FUNCTION public.get_public_ai_feature_flags()
RETURNS TABLE (
  module_key TEXT,
  display_name TEXT,
  description TEXT,
  enabled BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF pg_catalog.to_regclass('public.ai_feature_settings') IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    afs.module_key::TEXT,
    afs.display_name::TEXT,
    COALESCE(afs.description, '')::TEXT,
    COALESCE(afs.enabled, true)::BOOLEAN
  FROM public.ai_feature_settings afs
  ORDER BY afs.module_key ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_ai_feature_flags() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_ai_feature_flags() TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 5. SAFE PUBLIC VEHICLE ACCESS: is_car_published(), public_cars (security_invoker),
--    get_public_cars() RPC, AND COMPLETE ANON LOCKDOWN ON public.cars
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_car_published(p_car_id TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_car_id IS NULL OR pg_catalog.btrim(p_car_id) = '' OR pg_catalog.to_regclass('public.cars') IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.cars c
    WHERE c.id::TEXT = pg_catalog.btrim(p_car_id)
      AND pg_catalog.upper(COALESCE(c.status::TEXT, '')) = 'PUBLISHED'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_car_published(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_car_published(TEXT) TO anon, authenticated, service_role;

DO $$
DECLARE
  v_col RECORD;
  v_expr TEXT;
  v_select_parts TEXT[] := ARRAY[]::TEXT[];
  v_specs RECORD;
  v_view_sql TEXT;
BEGIN
  IF pg_catalog.to_regclass('public.cars') IS NULL THEN
    RETURN;
  END IF;

  -- Update car_media & car_images public read policies to use public.is_car_published()
  -- so anon/authenticated public readers never require direct SELECT on public.cars
  IF pg_catalog.to_regclass('public.car_media') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Public read car media" ON public.car_media;
    DROP POLICY IF EXISTS "Public read published car media" ON public.car_media;
    CREATE POLICY "Public read car media" ON public.car_media
      FOR SELECT
      TO anon, authenticated
      USING (
        COALESCE(NULLIF(pg_catalog.lower(pg_catalog.btrim(status::TEXT)), ''), 'published') = 'published'
        AND (car_id IS NULL OR public.is_car_published(car_id::TEXT))
      );
  END IF;

  IF pg_catalog.to_regclass('public.car_images') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Public read car images" ON public.car_images;
    DROP POLICY IF EXISTS "Public read published car images" ON public.car_images;
    CREATE POLICY "Public read car images" ON public.car_images
      FOR SELECT
      TO anon, authenticated
      USING (
        car_id IS NULL OR public.is_car_published(car_id::TEXT)
      );
  END IF;

  -- Drop old view first (column definitions stay strictly public)
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_views v
    WHERE v.schemaname = 'public' AND v.viewname = 'public_cars'
  ) THEN
    DROP VIEW public.public_cars;
  END IF;

  -- Dynamically build explicit column list WITHOUT to_jsonb(c) so private columns are never referenced
  FOR v_specs IN
    SELECT * FROM (VALUES
      ( 1, 'id', 'text'),
      ( 2, 'slug', 'text'),
      ( 3, 'title', 'text'),
      ( 4, 'year', 'integer'),
      ( 5, 'brand_id', 'text'),
      ( 6, 'make', 'text'),
      ( 7, 'model', 'text'),
      ( 8, 'variant', 'text'),
      ( 9, 'trim', 'text'),
      (10, 'type_id', 'text'),
      (11, 'body_type', 'text'),
      (12, 'condition', 'text'),
      (13, 'price', 'numeric'),
      (14, 'previous_price', 'numeric'),
      (15, 'original_price', 'numeric'),
      (16, 'is_price_reduced', 'boolean'),
      (17, 'currency', 'text'),
      (18, 'location', 'text'),
      (19, 'state', 'text'),
      (20, 'mileage', 'integer'),
      (21, 'transmission', 'text'),
      (22, 'fuel_type', 'text'),
      (23, 'drive_type', 'text'),
      (24, 'engine', 'text'),
      (25, 'horsepower', 'integer'),
      (26, 'exterior_color', 'text'),
      (27, 'interior_color', 'text'),
      (28, 'seats', 'integer'),
      (29, 'doors', 'integer'),
      (30, 'is_featured', 'boolean'),
      (31, 'status', 'text'),
      (32, 'views_count', 'integer'),
      (33, 'description', 'text'),
      (34, 'features', 'jsonb'),
      (35, 'youtube_video_id', 'text'),
      (36, 'youtube_url', 'text'),
      (37, 'youtube_thumbnail_url', 'text'),
      (38, 'video_title', 'text'),
      (39, 'video_duration', 'text'),
      (40, 'video_type', 'text'),
      (41, 'video_presenter', 'text'),
      (42, 'gallery_image_1_url', 'text'),
      (43, 'gallery_image_2_url', 'text'),
      (44, 'is_verified', 'boolean'),
      (45, 'inspection_score', 'integer'),
      (46, 'verified_date', 'text'),
      (47, 'verified_by', 'text'),
      (48, 'dealer_id', 'text'),
      (49, 'dealer_name', 'text'),
      (50, 'dealer_city', 'text'),
      (51, 'dealer_state', 'text'),
      (52, 'short_summary', 'text'),
      (53, 'selling_highlights', 'jsonb'),
      (54, 'seo_title', 'text'),
      (55, 'seo_meta_description', 'text'),
      (56, 'ai_generated_at', 'timestamptz'),
      (57, 'created_at', 'timestamptz'),
      (58, 'updated_at', 'timestamptz')
    ) AS t(ord, col_name, fallback_type)
    ORDER BY ord
  LOOP
    SELECT c.column_name
    INTO v_col
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'cars'
      AND c.column_name = v_specs.col_name;

    IF FOUND THEN
      v_expr := pg_catalog.format('c.%I', v_specs.col_name);
    ELSE
      IF v_specs.col_name = 'is_price_reduced' THEN
        v_expr := 'false::boolean AS is_price_reduced';
      ELSIF v_specs.col_name = 'selling_highlights' THEN
        v_expr := '''[]''::jsonb AS selling_highlights';
      ELSE
        v_expr := pg_catalog.format('NULL::%s AS %I', v_specs.fallback_type, v_specs.col_name);
      END IF;
    END IF;

    v_select_parts := array_append(v_select_parts, '      ' || v_expr);
  END LOOP;

  v_view_sql :=
    'CREATE VIEW public.public_cars WITH (security_invoker = true) AS' || E'\n' ||
    '    SELECT' || E'\n' ||
    pg_catalog.array_to_string(v_select_parts, E',\n') || E'\n' ||
    '    FROM public.cars c' || E'\n' ||
    '    WHERE pg_catalog.upper(COALESCE(c.status::TEXT, '''')) = ''PUBLISHED''';

  EXECUTE v_view_sql;

  REVOKE ALL ON public.public_cars FROM PUBLIC;
  GRANT SELECT ON public.public_cars TO anon, authenticated, service_role;

  -- Lock down direct public.cars reads so anon cannot query future Phase 2B private commercial columns directly
  REVOKE ALL ON public.cars FROM PUBLIC, anon;
  DROP POLICY IF EXISTS "Public read published cars" ON public.cars;
END $$;

-- Safe SECURITY DEFINER RPC for public catalog callers (anon & authenticated buyers)
-- so direct table SELECT on public.cars stays revoked while public published columns remain accessible
CREATE OR REPLACE FUNCTION public.get_public_cars()
RETURNS SETOF public.public_cars
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT pc.*
  FROM public.public_cars pc
  ORDER BY pc.created_at DESC NULLS LAST;
$$;

REVOKE ALL ON FUNCTION public.get_public_cars() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_cars() TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- ==============================================================================
-- VERIFICATION QUERIES (Read-only inspection after manual apply)
-- ==============================================================================
-- 1. Confirm hardened functions & SECURITY DEFINER attributes:
--    SELECT proname, prosecdef, proconfig, pg_catalog.pg_get_function_identity_arguments(oid) AS args
--    FROM pg_proc
--    WHERE pronamespace = 'public'::regnamespace
--      AND proname IN (
--        'consume_rate_limit',
--        'admin_finalize_vehicle_sale',
--        'enforce_buyer_inquiries_column_governance',
--        'get_dealer_search_analytics_summary',
--        'get_public_ai_feature_flags',
--        'is_car_published',
--        'get_public_cars'
--      )
--    ORDER BY proname;
--
-- 2. Confirm active RLS policies & FORCE RLS status:
--    SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
--    FROM pg_class c
--    JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public'
--      AND c.relname IN ('cars', 'buyer_inquiries', 'ai_usage_logs', 'ai_search_analytics', 'ai_feature_settings', 'api_rate_limits')
--    ORDER BY c.relname;
--
-- 3. Confirm public_cars view uses security_invoker and excludes commercial fields:
--    SELECT c.relname, c.reloptions
--    FROM pg_class c
--    JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public' AND c.relname = 'public_cars';
--
--    SELECT column_name FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'public_cars'
--    ORDER BY ordinal_position;
--
-- ==============================================================================
-- ROLLBACK NOTES (If rollback is required before Phase 2B):
-- ==============================================================================
--   DROP FUNCTION IF EXISTS public.get_public_cars();
--   DROP VIEW IF EXISTS public.public_cars;
--   DROP FUNCTION IF EXISTS public.is_car_published(TEXT);
--   DROP FUNCTION IF EXISTS public.get_public_ai_feature_flags();
--   DROP FUNCTION IF EXISTS public.get_dealer_search_analytics_summary();
--   DROP TRIGGER IF EXISTS trg_enforce_buyer_inquiries_column_governance ON public.buyer_inquiries;
--   DROP FUNCTION IF EXISTS public.enforce_buyer_inquiries_column_governance();
--   DROP FUNCTION IF EXISTS public.admin_finalize_vehicle_sale(TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, UUID);
--   DROP FUNCTION IF EXISTS public.consume_rate_limit(TEXT, BIGINT, INTEGER);
--   DROP TABLE IF EXISTS public.api_rate_limits;
--   -- Re-apply previous RLS policies from src/db/security-hardening-phase2a.sql if needed.
-- ==============================================================================
