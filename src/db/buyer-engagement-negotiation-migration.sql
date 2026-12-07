-- ============================================================================
-- MANIFOLD — BUYER ENGAGEMENT, PRIVATE FLOOR PRICING & AI NEGOTIATION MIGRATION
-- Target: Supabase PostgreSQL
--
-- DEPENDENCY ORDER (MUST be executed after):
--   1. src/db/supabase-schema.sql
--   2. src/db/dealer-approval-migration.sql
--   3. src/db/security-hardening-phase2a.sql
--   4. src/db/phase2a-server-authority-hardening.sql
--
-- PREFLIGHT (recommended read-only audit before applying):
--   src/db/buyer-engagement-preflight.sql
--
-- SECURITY & SCHEMA GUARANTEES:
--   1. Idempotent (safe to re-run without destructive data loss).
--   2. Matches live `public.cars`, `public.dealers`, and `public.buyer_inquiries`
--      identifier types dynamically (`uuid` vs `text`, `bigint` vs `numeric`).
--   3. Enforces `0 <= minimum_price <= price` in SQL while keeping `cars.minimum_price`
--      strictly excluded from `public_cars` (`security_invoker = true`) and
--      `get_public_cars()`.
--   4. Enables + FORCES RLS on all engagement and negotiation tables; restricts
--      admin policies strictly to `public.is_active_admin()` and dealer policies
--      to `public.is_approved_dealer()` + owning `(car_id, dealer_id)`.
--   5. Keeps `session_secret_hash` inaccessible via column-level grants even for
--      authenticated queries, and locks down direct client mutations (server-side
--      service_role APIs handle validated state transitions).
--   6. Enforces normalized `vehicle_negotiation_messages` (append-only) and
--      `vehicle_negotiation_offers` (with AI strictly barred from offer/approval
--      authority), plus composite `(car_id, dealer_id)` ownership foreign keys
--      and database triggers.
--   7. Preserves Phase 2A.1 `buyer_inquiries` legacy routing modes alongside
--      `'ai_negotiation'`.
-- ============================================================================

-- 0. Prerequisite Guard: fail loudly before partial changes if dependencies are missing
DO $$
DECLARE
  v_view_opts TEXT;
BEGIN
  IF pg_catalog.to_regclass('public.cars') IS NULL THEN
    RAISE EXCEPTION 'Prerequisite missing: public.cars does not exist. Apply supabase-schema.sql first.';
  END IF;
  IF pg_catalog.to_regclass('public.dealers') IS NULL THEN
    RAISE EXCEPTION 'Prerequisite missing: public.dealers does not exist. Apply supabase-schema.sql first.';
  END IF;
  IF pg_catalog.to_regclass('public.dealer_accounts') IS NULL THEN
    RAISE EXCEPTION 'Prerequisite missing: public.dealer_accounts does not exist. Apply supabase-schema.sql first.';
  END IF;
  IF pg_catalog.to_regclass('public.admin_users') IS NULL THEN
    RAISE EXCEPTION 'Prerequisite missing: public.admin_users does not exist. Apply supabase-schema.sql first.';
  END IF;
  IF pg_catalog.to_regclass('public.buyer_inquiries') IS NULL THEN
    RAISE EXCEPTION 'Prerequisite missing: public.buyer_inquiries does not exist. Apply supabase-schema.sql first.';
  END IF;
  IF pg_catalog.to_regclass('public.public_cars') IS NULL THEN
    RAISE EXCEPTION 'Prerequisite missing: public.public_cars view does not exist. Apply phase2a-server-authority-hardening.sql first.';
  END IF;

  SELECT pg_catalog.array_to_string(c.reloptions, ',')
  INTO v_view_opts
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'public_cars';

  IF COALESCE(v_view_opts, '') NOT ILIKE '%security_invoker=true%' THEN
    RAISE EXCEPTION 'Prerequisite failed: public.public_cars must be configured with security_invoker = true (apply phase2a-server-authority-hardening.sql first).';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_active_admin'
  ) THEN
    RAISE EXCEPTION 'Prerequisite missing: public.is_active_admin() does not exist. Apply security-hardening-phase2a.sql first.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'current_dealer_id'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_approved_dealer'
  ) THEN
    RAISE EXCEPTION 'Prerequisite missing: dealer helper functions current_dealer_id()/is_approved_dealer() do not exist. Apply security-hardening-phase2a.sql first.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'get_public_cars'
  ) THEN
    RAISE EXCEPTION 'Prerequisite missing: public.get_public_cars() does not exist. Apply phase2a-server-authority-hardening.sql first.';
  END IF;
END $$;

-- 1. Private Minimum Selling Price & Composite Ownership Key on `public.cars`
DO $$
DECLARE
  v_price_type TEXT;
  v_invalid_min_count BIGINT := 0;
  v_has_composite_unique BOOLEAN := false;
BEGIN
  SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
  INTO v_price_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
  WHERE n.nspname = 'public'
    AND cl.relname = 'cars'
    AND a.attname = 'price'
    AND NOT a.attisdropped;

  IF v_price_type IS NULL THEN
    RAISE EXCEPTION 'public.cars.price column not found.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'cars' AND c.column_name = 'minimum_price'
  ) THEN
    EXECUTE pg_catalog.format(
      'ALTER TABLE public.cars ADD COLUMN minimum_price %s',
      CASE WHEN v_price_type IN ('bigint', 'integer', 'numeric') OR v_price_type LIKE 'numeric%' THEN v_price_type ELSE 'BIGINT' END
    );
  END IF;

  EXECUTE '
    SELECT COUNT(*)
    FROM public.cars
    WHERE minimum_price IS NOT NULL
      AND (minimum_price < 0 OR (price IS NOT NULL AND minimum_price > price))
  ' INTO v_invalid_min_count;

  IF v_invalid_min_count > 0 THEN
    RAISE EXCEPTION 'Found % row(s) in public.cars where minimum_price < 0 or minimum_price > price. Resolve invalid floor prices before applying chk_cars_minimum_price_bounds.', v_invalid_min_count;
  END IF;

  ALTER TABLE public.cars DROP CONSTRAINT IF EXISTS chk_cars_minimum_price_non_negative;
  ALTER TABLE public.cars DROP CONSTRAINT IF EXISTS chk_cars_minimum_price_bounds;

  ALTER TABLE public.cars
    ADD CONSTRAINT chk_cars_minimum_price_bounds
    CHECK (minimum_price IS NULL OR (minimum_price >= 0 AND (price IS NULL OR minimum_price <= price)));

  COMMENT ON COLUMN public.cars.minimum_price IS
    'Private dealer floor price (NGN). Enforced <= price. Never projected in public_cars, get_public_cars(), audit logs, or public API payloads.';

  -- Ensure composite UNIQUE (id, dealer_id) exists on public.cars so child tables can bind (car_id, dealer_id) via FK
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
    WHERE n.nspname = 'public'
      AND cl.relname = 'cars'
      AND con.contype IN ('u', 'p')
      AND (
        SELECT array_agg(att.attname::TEXT ORDER BY ord.pos)
        FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
        JOIN pg_catalog.pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ord.attnum
      ) = ARRAY['id', 'dealer_id']::TEXT[]
  ) INTO v_has_composite_unique;

  IF NOT v_has_composite_unique THEN
    ALTER TABLE public.cars ADD CONSTRAINT uq_cars_id_dealer_id UNIQUE (id, dealer_id);
  END IF;
END $$;

-- 2. Dynamically Typed Normalized Engagement & Negotiation Tables
DO $$
DECLARE
  v_car_id_type TEXT;
  v_car_dealer_id_type TEXT;
  v_dealers_id_type TEXT;
  v_inquiry_id_type TEXT;
  v_price_type TEXT;
  v_has_legacy_messages_json BOOLEAN := false;
BEGIN
  SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
  INTO v_car_id_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
  WHERE n.nspname = 'public' AND cl.relname = 'cars' AND a.attname = 'id' AND NOT a.attisdropped;

  SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
  INTO v_car_dealer_id_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
  WHERE n.nspname = 'public' AND cl.relname = 'cars' AND a.attname = 'dealer_id' AND NOT a.attisdropped;

  SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
  INTO v_dealers_id_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
  WHERE n.nspname = 'public' AND cl.relname = 'dealers' AND a.attname = 'id' AND NOT a.attisdropped;

  SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
  INTO v_inquiry_id_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
  WHERE n.nspname = 'public' AND cl.relname = 'buyer_inquiries' AND a.attname = 'id' AND NOT a.attisdropped;

  SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
  INTO v_price_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
  WHERE n.nspname = 'public' AND cl.relname = 'cars' AND a.attname = 'price' AND NOT a.attisdropped;

  IF v_car_id_type IS NULL OR v_car_dealer_id_type IS NULL OR v_dealers_id_type IS NULL OR v_inquiry_id_type IS NULL THEN
    RAISE EXCEPTION 'Unable to resolve column types for cars.id, cars.dealer_id, dealers.id, or buyer_inquiries.id.';
  END IF;

  IF v_price_type NOT IN ('bigint', 'integer') AND v_price_type NOT LIKE 'numeric%' THEN
    v_price_type := 'BIGINT';
  END IF;

  -- 2A. public.phone_reveal_events
  IF pg_catalog.to_regclass('public.phone_reveal_events') IS NULL THEN
    EXECUTE pg_catalog.format($sql$
      CREATE TABLE public.phone_reveal_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        car_id %s NOT NULL,
        dealer_id %s NOT NULL,
        channel TEXT NOT NULL CHECK (channel IN ('phone', 'whatsapp')),
        event_kind TEXT NOT NULL CHECK (event_kind IN ('phone_number_reveal', 'whatsapp_click_intent')),
        delivery_status TEXT NOT NULL CHECK (delivery_status IN ('revealed', 'intent_only')),
        viewer_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
        session_fingerprint TEXT,
        ip_hash TEXT,
        user_agent TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_phone_reveal_events_channel_kind_consistency CHECK (
          (channel = 'phone' AND event_kind = 'phone_number_reveal' AND delivery_status = 'revealed')
          OR (channel = 'whatsapp' AND event_kind = 'whatsapp_click_intent' AND delivery_status = 'intent_only')
        ),
        CONSTRAINT fk_phone_reveal_events_car_owner
          FOREIGN KEY (car_id, dealer_id) REFERENCES public.cars(id, dealer_id) ON UPDATE CASCADE ON DELETE CASCADE
      )
    $sql$, v_car_id_type, v_car_dealer_id_type);
  ELSE
    -- Upgrade pre-existing draft table idempotently
    ALTER TABLE public.phone_reveal_events
      ADD COLUMN IF NOT EXISTS event_kind TEXT,
      ADD COLUMN IF NOT EXISTS delivery_status TEXT;

    UPDATE public.phone_reveal_events
    SET
      event_kind = CASE WHEN channel = 'whatsapp' THEN 'whatsapp_click_intent' ELSE 'phone_number_reveal' END,
      delivery_status = CASE WHEN channel = 'whatsapp' THEN 'intent_only' ELSE 'revealed' END
    WHERE event_kind IS NULL OR delivery_status IS NULL;

    ALTER TABLE public.phone_reveal_events
      ALTER COLUMN event_kind SET NOT NULL,
      ALTER COLUMN delivery_status SET NOT NULL;

    ALTER TABLE public.phone_reveal_events DROP CONSTRAINT IF EXISTS chk_phone_reveal_events_event_kind;
    ALTER TABLE public.phone_reveal_events ADD CONSTRAINT chk_phone_reveal_events_event_kind
      CHECK (event_kind IN ('phone_number_reveal', 'whatsapp_click_intent'));

    ALTER TABLE public.phone_reveal_events DROP CONSTRAINT IF EXISTS chk_phone_reveal_events_delivery_status;
    ALTER TABLE public.phone_reveal_events ADD CONSTRAINT chk_phone_reveal_events_delivery_status
      CHECK (delivery_status IN ('revealed', 'intent_only'));

    ALTER TABLE public.phone_reveal_events DROP CONSTRAINT IF EXISTS chk_phone_reveal_events_channel_kind_consistency;
    ALTER TABLE public.phone_reveal_events ADD CONSTRAINT chk_phone_reveal_events_channel_kind_consistency
      CHECK (
        (channel = 'phone' AND event_kind = 'phone_number_reveal' AND delivery_status = 'revealed')
        OR (channel = 'whatsapp' AND event_kind = 'whatsapp_click_intent' AND delivery_status = 'intent_only')
      );

    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint
      WHERE conname = 'fk_phone_reveal_events_car_owner'
        AND conrelid = 'public.phone_reveal_events'::regclass
    ) THEN
      ALTER TABLE public.phone_reveal_events
        ADD CONSTRAINT fk_phone_reveal_events_car_owner
        FOREIGN KEY (car_id, dealer_id) REFERENCES public.cars(id, dealer_id) ON UPDATE CASCADE ON DELETE CASCADE;
    END IF;
  END IF;

  IF v_car_dealer_id_type = v_dealers_id_type AND NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'fk_phone_reveal_events_dealer'
      AND conrelid = 'public.phone_reveal_events'::regclass
  ) THEN
    ALTER TABLE public.phone_reveal_events
      ADD CONSTRAINT fk_phone_reveal_events_dealer
      FOREIGN KEY (dealer_id) REFERENCES public.dealers(id) ON UPDATE CASCADE ON DELETE CASCADE;
  END IF;

  CREATE INDEX IF NOT EXISTS idx_phone_reveal_events_car_id
    ON public.phone_reveal_events(car_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_phone_reveal_events_dealer_id
    ON public.phone_reveal_events(dealer_id, created_at DESC);

  COMMENT ON TABLE public.phone_reveal_events IS
    'Audit log for buyer phone number reveals (delivery_status=revealed) and outbound WhatsApp click intent (delivery_status=intent_only). Does not certify off-platform delivery.';

  -- 2B. public.vehicle_negotiations (normalized header; no messages_json blob)
  IF pg_catalog.to_regclass('public.vehicle_negotiations') IS NULL THEN
    EXECUTE pg_catalog.format($sql$
      CREATE TABLE public.vehicle_negotiations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        car_id %s NOT NULL,
        dealer_id %s NOT NULL,
        inquiry_id %s REFERENCES public.buyer_inquiries(id) ON DELETE SET NULL,
        buyer_name TEXT NOT NULL,
        buyer_email TEXT NOT NULL,
        buyer_phone TEXT DEFAULT '',
        asking_price %s NOT NULL CHECK (asking_price > 0),
        latest_offer_amount %s CHECK (latest_offer_amount IS NULL OR latest_offer_amount > 0),
        dealer_counter_amount %s CHECK (dealer_counter_amount IS NULL OR dealer_counter_amount > 0),
        agreed_price %s CHECK (agreed_price IS NULL OR agreed_price > 0),
        status TEXT NOT NULL DEFAULT 'active'
          CHECK (status IN ('active', 'offer_pending', 'countered', 'accepted', 'rejected', 'closed')),
        session_secret_hash TEXT NOT NULL,
        ai_summary TEXT,
        dealer_decision_note TEXT,
        decided_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
        decided_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT fk_vehicle_negotiations_car_owner
          FOREIGN KEY (car_id, dealer_id) REFERENCES public.cars(id, dealer_id) ON UPDATE CASCADE ON DELETE CASCADE
      )
    $sql$,
      v_car_id_type,
      v_car_dealer_id_type,
      v_inquiry_id_type,
      v_price_type,
      v_price_type,
      v_price_type,
      v_price_type
    );
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint
      WHERE conname = 'fk_vehicle_negotiations_car_owner'
        AND conrelid = 'public.vehicle_negotiations'::regclass
    ) THEN
      ALTER TABLE public.vehicle_negotiations
        ADD CONSTRAINT fk_vehicle_negotiations_car_owner
        FOREIGN KEY (car_id, dealer_id) REFERENCES public.cars(id, dealer_id) ON UPDATE CASCADE ON DELETE CASCADE;
    END IF;
  END IF;

  IF v_car_dealer_id_type = v_dealers_id_type AND NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'fk_vehicle_negotiations_dealer'
      AND conrelid = 'public.vehicle_negotiations'::regclass
  ) THEN
    ALTER TABLE public.vehicle_negotiations
      ADD CONSTRAINT fk_vehicle_negotiations_dealer
      FOREIGN KEY (dealer_id) REFERENCES public.dealers(id) ON UPDATE CASCADE ON DELETE CASCADE;
  END IF;

  CREATE INDEX IF NOT EXISTS idx_vehicle_negotiations_dealer_id
    ON public.vehicle_negotiations(dealer_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_vehicle_negotiations_car_id
    ON public.vehicle_negotiations(car_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_vehicle_negotiations_inquiry_id
    ON public.vehicle_negotiations(inquiry_id);

  -- 2C. public.vehicle_negotiation_messages (normalized append-only transcript)
  IF pg_catalog.to_regclass('public.vehicle_negotiation_messages') IS NULL THEN
    EXECUTE pg_catalog.format($sql$
      CREATE TABLE public.vehicle_negotiation_messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        negotiation_id UUID NOT NULL REFERENCES public.vehicle_negotiations(id) ON DELETE CASCADE,
        car_id %s NOT NULL,
        dealer_id %s NOT NULL,
        sender_type TEXT NOT NULL CHECK (sender_type IN ('buyer', 'ai', 'dealer', 'admin', 'system')),
        sender_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
        message_text TEXT NOT NULL CHECK (pg_catalog.length(pg_catalog.btrim(message_text)) > 0),
        offer_amount %s CHECK (offer_amount IS NULL OR offer_amount > 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT fk_neg_messages_car_owner
          FOREIGN KEY (car_id, dealer_id) REFERENCES public.cars(id, dealer_id) ON UPDATE CASCADE ON DELETE CASCADE
      )
    $sql$, v_car_id_type, v_car_dealer_id_type, v_price_type);
  END IF;

  CREATE INDEX IF NOT EXISTS idx_vehicle_neg_messages_neg_created
    ON public.vehicle_negotiation_messages(negotiation_id, created_at ASC);
  CREATE INDEX IF NOT EXISTS idx_vehicle_neg_messages_dealer_id
    ON public.vehicle_negotiation_messages(dealer_id, created_at DESC);

  -- 2D. public.vehicle_negotiation_offers (structured offer / counter / dealer decision ledger)
  -- Strictly excludes 'ai' from actor_type so AI can never submit/approve/commit offers or sales.
  IF pg_catalog.to_regclass('public.vehicle_negotiation_offers') IS NULL THEN
    EXECUTE pg_catalog.format($sql$
      CREATE TABLE public.vehicle_negotiation_offers (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        negotiation_id UUID NOT NULL REFERENCES public.vehicle_negotiations(id) ON DELETE CASCADE,
        car_id %s NOT NULL,
        dealer_id %s NOT NULL,
        source_message_id UUID REFERENCES public.vehicle_negotiation_messages(id) ON DELETE SET NULL,
        actor_type TEXT NOT NULL CHECK (actor_type IN ('buyer', 'dealer', 'admin')),
        actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
        offer_type TEXT NOT NULL CHECK (
          offer_type IN ('buyer_offer', 'dealer_counter', 'dealer_accept', 'dealer_reject', 'buyer_withdraw')
        ),
        amount %s CHECK (amount IS NULL OR amount > 0),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (
          status IN ('pending', 'countered', 'accepted', 'rejected', 'superseded', 'withdrawn', 'expired')
        ),
        note TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        resolved_at TIMESTAMPTZ,
        CONSTRAINT chk_neg_offers_actor_action_consistency CHECK (
          (actor_type = 'buyer' AND offer_type IN ('buyer_offer', 'buyer_withdraw'))
          OR (actor_type IN ('dealer', 'admin') AND offer_type IN ('dealer_counter', 'dealer_accept', 'dealer_reject'))
        ),
        CONSTRAINT fk_neg_offers_car_owner
          FOREIGN KEY (car_id, dealer_id) REFERENCES public.cars(id, dealer_id) ON UPDATE CASCADE ON DELETE CASCADE
      )
    $sql$, v_car_id_type, v_car_dealer_id_type, v_price_type);
  END IF;

  CREATE INDEX IF NOT EXISTS idx_vehicle_neg_offers_neg_created
    ON public.vehicle_negotiation_offers(negotiation_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_vehicle_neg_offers_dealer_id
    ON public.vehicle_negotiation_offers(dealer_id, created_at DESC);

  -- 2E. If an un-applied draft created vehicle_negotiations.messages_json earlier, migrate rows out and remove JSON blob
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'vehicle_negotiations'
      AND c.column_name = 'messages_json'
  ) INTO v_has_legacy_messages_json;

  IF v_has_legacy_messages_json THEN
    INSERT INTO public.vehicle_negotiation_messages (
      id, negotiation_id, car_id, dealer_id, sender_type, message_text, offer_amount, created_at
    )
    SELECT
      CASE
        WHEN (m.elem->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN (m.elem->>'id')::UUID
        ELSE gen_random_uuid()
      END,
      vn.id,
      vn.car_id,
      vn.dealer_id,
      CASE
        WHEN (m.elem->>'sender') IN ('buyer', 'ai', 'dealer', 'admin', 'system') THEN (m.elem->>'sender')
        ELSE 'system'
      END,
      COALESCE(NULLIF(pg_catalog.btrim(m.elem->>'text'), ''), '[migrated message]'),
      CASE
        WHEN (m.elem->>'offerAmount') ~ '^[0-9]+$' AND (m.elem->>'offerAmount')::BIGINT > 0
        THEN (m.elem->>'offerAmount')::BIGINT
        ELSE NULL
      END,
      COALESCE(NULLIF(m.elem->>'createdAt', '')::TIMESTAMPTZ, vn.created_at, NOW())
    FROM public.vehicle_negotiations vn
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(vn.messages_json, '[]'::jsonb)) AS m(elem)
    ON CONFLICT (id) DO NOTHING;

    ALTER TABLE public.vehicle_negotiations DROP COLUMN IF EXISTS messages_json;
  END IF;
END $$;

-- 3. Ownership Verification, SOLD Guard, and Immutability Trigger Functions
CREATE OR REPLACE FUNCTION public.enforce_vehicle_engagement_ownership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_car_dealer_id TEXT;
  v_car_status TEXT;
  v_caller_role TEXT;
BEGIN
  IF NEW.car_id IS NULL THEN
    RAISE EXCEPTION 'car_id is required and cannot be null.' USING ERRCODE = '23502';
  END IF;

  SELECT c.dealer_id::TEXT, pg_catalog.upper(COALESCE(c.status::TEXT, ''))
  INTO v_car_dealer_id, v_car_status
  FROM public.cars c
  WHERE c.id::TEXT = NEW.car_id::TEXT;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target vehicle % does not exist.', NEW.car_id USING ERRCODE = '23503';
  END IF;

  IF v_car_dealer_id IS NULL OR pg_catalog.btrim(v_car_dealer_id) = '' THEN
    RAISE EXCEPTION 'Target vehicle % has no assigned owning dealership.', NEW.car_id USING ERRCODE = '23514';
  END IF;

  IF NEW.dealer_id IS NULL OR pg_catalog.btrim(NEW.dealer_id::TEXT) <> pg_catalog.btrim(v_car_dealer_id) THEN
    RAISE EXCEPTION 'Ownership mismatch: dealer_id (%) does not match vehicle owner (%).', NEW.dealer_id, v_car_dealer_id
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' AND v_car_status = 'SOLD' THEN
    RAISE EXCEPTION 'Vehicle % is already SOLD; new engagement or negotiation sessions are disabled.', NEW.car_id
      USING ERRCODE = '42501';
  END IF;

  IF TG_TABLE_NAME = 'vehicle_negotiations' AND TG_OP = 'UPDATE' THEN
    v_caller_role := COALESCE(
      NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
      NULLIF((pg_catalog.current_setting('request.jwt.claims', true)::jsonb ->> 'role'), ''),
      CURRENT_USER
    );

    IF v_caller_role NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Direct updates to vehicle_negotiations are restricted to server-side authorization.'
        USING ERRCODE = '42501';
    END IF;

    IF OLD.id IS DISTINCT FROM NEW.id
      OR OLD.car_id IS DISTINCT FROM NEW.car_id
      OR OLD.dealer_id IS DISTINCT FROM NEW.dealer_id
      OR OLD.inquiry_id IS DISTINCT FROM NEW.inquiry_id
      OR OLD.buyer_name IS DISTINCT FROM NEW.buyer_name
      OR OLD.buyer_email IS DISTINCT FROM NEW.buyer_email
      OR OLD.buyer_phone IS DISTINCT FROM NEW.buyer_phone
      OR OLD.asking_price IS DISTINCT FROM NEW.asking_price
      OR OLD.session_secret_hash IS DISTINCT FROM NEW.session_secret_hash
      OR OLD.created_at IS DISTINCT FROM NEW.created_at
    THEN
      RAISE EXCEPTION 'Immutable negotiation session metadata cannot be altered after creation.'
        USING ERRCODE = '42501';
    END IF;

    NEW.updated_at := pg_catalog.now();
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_vehicle_engagement_ownership() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_negotiation_child_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_parent_car_id TEXT;
  v_parent_dealer_id TEXT;
  v_caller_role TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT vn.car_id::TEXT, vn.dealer_id::TEXT
    INTO v_parent_car_id, v_parent_dealer_id
    FROM public.vehicle_negotiations vn
    WHERE vn.id = NEW.negotiation_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Parent negotiation % does not exist.', NEW.negotiation_id USING ERRCODE = '23503';
    END IF;

    IF NEW.car_id::TEXT <> v_parent_car_id OR NEW.dealer_id::TEXT <> v_parent_dealer_id THEN
      RAISE EXCEPTION 'Negotiation child record ownership does not match parent negotiation.'
        USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'vehicle_negotiation_messages' THEN
    IF TG_OP = 'DELETE' THEN
      -- Permit CASCADE deletion only when parent negotiation row is already deleted
      IF NOT EXISTS (
        SELECT 1 FROM public.vehicle_negotiations vn WHERE vn.id = OLD.negotiation_id
      ) THEN
        RETURN OLD;
      END IF;
    END IF;

    RAISE EXCEPTION 'vehicle_negotiation_messages is append-only; conversation history cannot be modified or deleted.'
      USING ERRCODE = '42501';
  END IF;

  IF TG_TABLE_NAME = 'vehicle_negotiation_offers' THEN
    v_caller_role := COALESCE(
      NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
      NULLIF((pg_catalog.current_setting('request.jwt.claims', true)::jsonb ->> 'role'), ''),
      CURRENT_USER
    );

    IF TG_OP = 'DELETE' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.vehicle_negotiations vn WHERE vn.id = OLD.negotiation_id
      ) THEN
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'vehicle_negotiation_offers rows cannot be deleted directly.' USING ERRCODE = '42501';
    END IF;

    IF v_caller_role NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Direct offer updates are restricted to server-side workflows.' USING ERRCODE = '42501';
    END IF;

    IF OLD.id IS DISTINCT FROM NEW.id
      OR OLD.negotiation_id IS DISTINCT FROM NEW.negotiation_id
      OR OLD.car_id IS DISTINCT FROM NEW.car_id
      OR OLD.dealer_id IS DISTINCT FROM NEW.dealer_id
      OR OLD.actor_type IS DISTINCT FROM NEW.actor_type
      OR OLD.offer_type IS DISTINCT FROM NEW.offer_type
      OR OLD.amount IS DISTINCT FROM NEW.amount
      OR OLD.created_at IS DISTINCT FROM NEW.created_at
    THEN
      RAISE EXCEPTION 'Offer core fields (actor_type, offer_type, amount, ownership) are immutable.'
        USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_negotiation_child_integrity() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_enforce_phone_reveal_ownership ON public.phone_reveal_events;
CREATE TRIGGER trg_enforce_phone_reveal_ownership
  BEFORE INSERT OR UPDATE ON public.phone_reveal_events
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_vehicle_engagement_ownership();

DROP TRIGGER IF EXISTS trg_enforce_vehicle_negotiation_ownership ON public.vehicle_negotiations;
CREATE TRIGGER trg_enforce_vehicle_negotiation_ownership
  BEFORE INSERT OR UPDATE ON public.vehicle_negotiations
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_vehicle_engagement_ownership();

DROP TRIGGER IF EXISTS trg_enforce_negotiation_message_integrity ON public.vehicle_negotiation_messages;
CREATE TRIGGER trg_enforce_negotiation_message_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON public.vehicle_negotiation_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_negotiation_child_integrity();

DROP TRIGGER IF EXISTS trg_enforce_negotiation_offer_integrity ON public.vehicle_negotiation_offers;
CREATE TRIGGER trg_enforce_negotiation_offer_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON public.vehicle_negotiation_offers
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_negotiation_child_integrity();

-- 4. FORCE RLS, Column-Scoped Privileges & Strict Policies Across All 4 Tables
DO $$
DECLARE
  v_pol RECORD;
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'phone_reveal_events',
    'vehicle_negotiations',
    'vehicle_negotiation_messages',
    'vehicle_negotiation_offers'
  ]
  LOOP
    EXECUTE pg_catalog.format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE pg_catalog.format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', v_tbl);

    FOR v_pol IN
      SELECT policyname
      FROM pg_catalog.pg_policies
      WHERE schemaname = 'public' AND tablename = v_tbl
    LOOP
      EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', v_pol.policyname, v_tbl);
    END LOOP;

    EXECUTE pg_catalog.format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', v_tbl);
    EXECUTE pg_catalog.format('GRANT ALL ON public.%I TO service_role', v_tbl);
  END LOOP;
END $$;

-- Explicit SELECT-only client grants (authenticated NEVER writes directly; session_secret_hash NEVER readable)
GRANT SELECT ON public.phone_reveal_events TO authenticated;
GRANT SELECT (
  id,
  car_id,
  dealer_id,
  inquiry_id,
  buyer_name,
  buyer_email,
  buyer_phone,
  asking_price,
  latest_offer_amount,
  dealer_counter_amount,
  agreed_price,
  status,
  ai_summary,
  dealer_decision_note,
  decided_by_user_id,
  decided_at,
  created_at,
  updated_at
) ON public.vehicle_negotiations TO authenticated;
GRANT SELECT ON public.vehicle_negotiation_messages TO authenticated;
GRANT SELECT ON public.vehicle_negotiation_offers TO authenticated;

-- 4A. phone_reveal_events policies
CREATE POLICY "Active admins read phone reveal events"
  ON public.phone_reveal_events
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

CREATE POLICY "Approved dealers read own phone reveal events"
  ON public.phone_reveal_events
  FOR SELECT
  TO authenticated
  USING (
    public.is_approved_dealer()
    AND public.current_dealer_id() IS NOT NULL
    AND phone_reveal_events.dealer_id::TEXT = public.current_dealer_id()::TEXT
    AND EXISTS (
      SELECT 1
      FROM public.cars c
      WHERE c.id::TEXT = phone_reveal_events.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );

-- 4B. vehicle_negotiations policies
CREATE POLICY "Active admins read vehicle negotiations"
  ON public.vehicle_negotiations
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

CREATE POLICY "Approved dealers read own vehicle negotiations"
  ON public.vehicle_negotiations
  FOR SELECT
  TO authenticated
  USING (
    public.is_approved_dealer()
    AND public.current_dealer_id() IS NOT NULL
    AND vehicle_negotiations.dealer_id::TEXT = public.current_dealer_id()::TEXT
    AND EXISTS (
      SELECT 1
      FROM public.cars c
      WHERE c.id::TEXT = vehicle_negotiations.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );

-- 4C. vehicle_negotiation_messages policies
CREATE POLICY "Active admins read negotiation messages"
  ON public.vehicle_negotiation_messages
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

CREATE POLICY "Approved dealers read own negotiation messages"
  ON public.vehicle_negotiation_messages
  FOR SELECT
  TO authenticated
  USING (
    public.is_approved_dealer()
    AND public.current_dealer_id() IS NOT NULL
    AND vehicle_negotiation_messages.dealer_id::TEXT = public.current_dealer_id()::TEXT
    AND EXISTS (
      SELECT 1
      FROM public.cars c
      WHERE c.id::TEXT = vehicle_negotiation_messages.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );

-- 4D. vehicle_negotiation_offers policies
CREATE POLICY "Active admins read negotiation offers"
  ON public.vehicle_negotiation_offers
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

CREATE POLICY "Approved dealers read own negotiation offers"
  ON public.vehicle_negotiation_offers
  FOR SELECT
  TO authenticated
  USING (
    public.is_approved_dealer()
    AND public.current_dealer_id() IS NOT NULL
    AND vehicle_negotiation_offers.dealer_id::TEXT = public.current_dealer_id()::TEXT
    AND EXISTS (
      SELECT 1
      FROM public.cars c
      WHERE c.id::TEXT = vehicle_negotiation_offers.car_id::TEXT
        AND c.dealer_id::TEXT = public.current_dealer_id()::TEXT
    )
  );

-- 5. Update `buyer_inquiries` routing_mode constraint while preserving Phase 2A.1 modes
DO $$
DECLARE
  v_allowed_modes TEXT[] := ARRAY[
    'manifold_concierge',
    'dealer_direct',
    'ai_negotiation',
    'legacy_dealer_direct',
    'legacy_unattributed_review'
  ]::TEXT[];
  v_extra_mode RECORD;
BEGIN
  IF pg_catalog.to_regclass('public.buyer_inquiries') IS NULL THEN
    RETURN;
  END IF;

  -- Preserve any unexpected valid historical mode already stored in live rows
  FOR v_extra_mode IN
    SELECT DISTINCT routing_mode
    FROM public.buyer_inquiries
    WHERE routing_mode IS NOT NULL
      AND NOT (routing_mode = ANY(v_allowed_modes))
  LOOP
    v_allowed_modes := array_append(v_allowed_modes, v_extra_mode.routing_mode);
  END LOOP;

  ALTER TABLE public.buyer_inquiries DROP CONSTRAINT IF EXISTS chk_buyer_inquiries_routing_mode;
  EXECUTE pg_catalog.format(
    'ALTER TABLE public.buyer_inquiries ADD CONSTRAINT chk_buyer_inquiries_routing_mode CHECK (routing_mode IN (%s))',
    (
      SELECT pg_catalog.string_agg(pg_catalog.quote_literal(val), ', ')
      FROM pg_catalog.unnest(v_allowed_modes) AS val
    )
  );
END $$;

-- 6. Post-Migration Security Sanity Checks (abort transaction if any Phase 2A.1 safeguard regressed)
DO $$
DECLARE
  v_has_min_in_view BOOLEAN;
  v_has_min_in_rpc BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'public_cars'
      AND c.column_name = 'minimum_price'
  ) INTO v_has_min_in_view;

  IF v_has_min_in_view THEN
    RAISE EXCEPTION 'Security regression: public.public_cars must NEVER include minimum_price.';
  END IF;

  SELECT (pg_catalog.pg_get_function_result(p.oid) ILIKE '%minimum_price%')
  INTO v_has_min_in_rpc
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'get_public_cars';

  IF COALESCE(v_has_min_in_rpc, false) THEN
    RAISE EXCEPTION 'Security regression: public.get_public_cars() must NEVER return minimum_price.';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- RECOVERY & ROLLBACK GUIDANCE (manual execution only if rollback is needed)
-- ============================================================================
-- Note: Dropping tables discards recorded negotiation transcripts/events.
--       Prefer restoring a point-in-time backup if production traffic already ran.
--
-- Manual Schema Rollback Steps:
--   DROP TRIGGER IF EXISTS trg_enforce_negotiation_offer_integrity ON public.vehicle_negotiation_offers;
--   DROP TRIGGER IF EXISTS trg_enforce_negotiation_message_integrity ON public.vehicle_negotiation_messages;
--   DROP TRIGGER IF EXISTS trg_enforce_vehicle_negotiation_ownership ON public.vehicle_negotiations;
--   DROP TRIGGER IF EXISTS trg_enforce_phone_reveal_ownership ON public.phone_reveal_events;
--   DROP FUNCTION IF EXISTS public.enforce_negotiation_child_integrity();
--   DROP FUNCTION IF EXISTS public.enforce_vehicle_engagement_ownership();
--   DROP TABLE IF EXISTS public.vehicle_negotiation_offers;
--   DROP TABLE IF EXISTS public.vehicle_negotiation_messages;
--   DROP TABLE IF EXISTS public.vehicle_negotiations;
--   DROP TABLE IF EXISTS public.phone_reveal_events;
--   ALTER TABLE public.cars DROP CONSTRAINT IF EXISTS chk_cars_minimum_price_bounds;
--   ALTER TABLE public.cars DROP CONSTRAINT IF EXISTS uq_cars_id_dealer_id;
--   ALTER TABLE public.cars DROP COLUMN IF EXISTS minimum_price;
--   NOTIFY pgrst, 'reload schema';
-- ============================================================================
