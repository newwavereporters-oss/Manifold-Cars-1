-- ==============================================================================
-- MANIFOLD — BUYER ENGAGEMENT & AI NEGOTIATION READ-ONLY PREFLIGHT INSPECTION
-- ==============================================================================
-- Safety Guarantee:
--   STRICTLY READ-ONLY (SELECT statements and PostgreSQL catalog inspections only).
--   Zero table writes, zero schema modifications, zero temporary tables,
--   zero privilege assignments, zero function invocations that modify state.
--
-- Purpose:
--   Run in the Supabase SQL Editor BEFORE applying:
--     src/db/buyer-engagement-negotiation-migration.sql
--
-- Sections:
--   A.  Prerequisites (per-function-OID overload audit) — PASS / FAIL / REVIEW
--   B.  Existing data integrity & monetary type safety — PASS / FAIL / REVIEW
--   C.  Identifier, PK/UNIQUE, and foreign-key compatibility
--   D.  Public data isolation & effective proacl/relacl boundary checks
--   E.  RLS, FORCE RLS, and database role/column privileges
--   F.  Function and trigger security (per-OID)
--   G.  Existing object conflicts & deep structural/security compatibility
--   H.  Comprehensive migration readiness summary & verdict
-- ==============================================================================

-- ==============================================================================
-- SECTION A: PREREQUISITES (PASS / FAIL / REVIEW)
-- Separates prerequisite core / Phase 2A / 2A.1 objects from objects that will
-- be newly introduced by buyer-engagement-negotiation-migration.sql (Section G).
-- Evaluates each function overload independently by exact pg_proc.oid so
-- security attributes from different overloads are never blended together.
-- ==============================================================================
WITH view_meta AS (
  SELECT
    c.oid AS view_oid,
    c.relname,
    pg_catalog.array_to_string(c.reloptions, ',') AS reloptions_text,
    pg_catalog.pg_get_viewdef(c.oid, true) AS view_definition,
    EXISTS (
      SELECT 1 FROM information_schema.columns col
      WHERE col.table_schema = 'public'
        AND col.table_name = c.relname
        AND col.column_name IN ('minimum_price', 'phone', 'email', 'address', 'cac_registration_number')
    ) AS has_sensitive_col,
    EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS acl
      LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
      WHERE acl.grantee = 0
         OR (r.rolname IN ('anon', 'authenticated') AND (acl.privilege_type <> 'SELECT' OR acl.is_grantable))
    ) AS has_unsafe_view_privilege,
    (
      EXISTS (
        SELECT 1
        FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS acl
        JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
        WHERE r.rolname = 'anon' AND acl.privilege_type = 'SELECT'
      )
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS acl
        JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
        WHERE r.rolname = 'authenticated' AND acl.privilege_type = 'SELECT'
      )
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS acl
        JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
        WHERE r.rolname = 'service_role' AND acl.privilege_type = 'SELECT'
      )
    ) AS has_expected_view_select
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'v'
    AND c.relname IN ('public_cars', 'public_dealers')
),
fn_overloads AS (
  SELECT
    p.oid AS function_oid,
    p.proname,
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_arguments,
    pg_catalog.pg_get_function_result(p.oid) AS return_signature,
    p.pronargs,
    p.prosecdef AS is_security_definer,
    EXISTS (
      SELECT 1
      FROM pg_catalog.unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) AS cfg
      WHERE cfg ~* '^search_path='
    ) AS has_locked_search_path,
    (p.prosrc IS NOT NULL) AS source_readable,
    p.prosrc AS source_body,
    CASE
      WHEN p.prokind IN ('f', 'p') THEN pg_catalog.pg_get_functiondef(p.oid)
      ELSE NULL
    END AS function_def,
    EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
      WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
    ) AS has_public_execute,
    EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
      JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
      WHERE r.rolname = 'anon' AND acl.privilege_type = 'EXECUTE'
    ) AS has_anon_execute,
    EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
      JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
      WHERE r.rolname = 'authenticated' AND acl.privilege_type = 'EXECUTE'
    ) AS has_authenticated_execute,
    EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
      JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
      WHERE r.rolname = 'service_role' AND acl.privilege_type = 'EXECUTE'
    ) AS has_service_role_execute
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'is_active_admin',
      'current_dealer_id',
      'is_approved_dealer',
      'is_car_published',
      'get_public_cars',
      'enforce_buyer_inquiries_column_governance'
    )
),
prereq_list AS (
  SELECT * FROM (VALUES
    ( 1, 'cars', 'table', 'required_core'),
    ( 2, 'dealers', 'table', 'required_core'),
    ( 3, 'dealer_accounts', 'table', 'required_core'),
    ( 4, 'admin_users', 'table', 'required_core'),
    ( 5, 'buyer_inquiries', 'table', 'required_core'),
    ( 6, 'public_cars', 'view', 'required_phase2a1'),
    ( 7, 'public_dealers', 'view', 'companion_phase2a'),
    ( 8, 'is_active_admin', 'function', 'required_phase2a'),
    ( 9, 'current_dealer_id', 'function', 'required_phase2a'),
    (10, 'is_approved_dealer', 'function', 'required_phase2a'),
    (11, 'is_car_published', 'function', 'companion_phase2a1'),
    (12, 'get_public_cars', 'function', 'required_phase2a1'),
    (13, 'enforce_buyer_inquiries_column_governance', 'function', 'companion_phase2a1')
  ) AS t(sort_order, object_name, expected_kind, requirement_tier)
),
prereq_rows AS (
  SELECT
    p.sort_order,
    p.object_name,
    p.expected_kind,
    p.requirement_tier,
    f.function_oid,
    f.identity_arguments,
    f.return_signature,
    f.is_security_definer,
    f.has_locked_search_path,
    f.has_public_execute,
    f.has_anon_execute,
    f.has_authenticated_execute,
    f.has_service_role_execute,
    f.source_readable,
    f.source_body,
    f.pronargs,
    COUNT(f.function_oid) OVER (PARTITION BY p.object_name) AS overload_count
  FROM prereq_list p
  LEFT JOIN fn_overloads f
    ON p.expected_kind = 'function'
   AND f.proname = p.object_name
)
SELECT
  'A_PREREQUISITES' AS section,
  pr.object_name,
  pr.expected_kind,
  pr.requirement_tier,
  pr.function_oid,
  pr.identity_arguments,
  pr.overload_count,
  CASE
    WHEN pr.expected_kind IN ('table', 'view') THEN (pg_catalog.to_regclass('public.' || pr.object_name) IS NOT NULL)
    ELSE (pr.function_oid IS NOT NULL)
  END AS exists_in_public,
  CASE
    WHEN pr.expected_kind = 'table' AND pg_catalog.to_regclass('public.' || pr.object_name) IS NULL THEN 'FAIL'
    WHEN pr.expected_kind = 'table' THEN 'PASS'
    WHEN pr.object_name = 'public_cars' THEN
      CASE
        WHEN pg_catalog.to_regclass('public.public_cars') IS NULL THEN 'FAIL'
        WHEN COALESCE((SELECT reloptions_text FROM view_meta WHERE relname = 'public_cars'), '') NOT ILIKE '%security_invoker=true%' THEN 'FAIL'
        WHEN COALESCE((SELECT has_sensitive_col FROM view_meta WHERE relname = 'public_cars'), false) THEN 'FAIL'
        WHEN (SELECT view_definition FROM view_meta WHERE relname = 'public_cars') IS NULL THEN 'REVIEW'
        WHEN (SELECT view_definition FROM view_meta WHERE relname = 'public_cars') ~* 'minimum_price|to_jsonb' THEN 'FAIL'
        WHEN COALESCE((SELECT has_unsafe_view_privilege FROM view_meta WHERE relname = 'public_cars'), false) THEN 'FAIL'
        WHEN NOT COALESCE((SELECT has_expected_view_select FROM view_meta WHERE relname = 'public_cars'), false) THEN 'REVIEW'
        ELSE 'PASS'
      END
    WHEN pr.object_name = 'public_dealers' THEN
      CASE
        WHEN pg_catalog.to_regclass('public.public_dealers') IS NULL THEN 'REVIEW'
        WHEN COALESCE((SELECT has_sensitive_col FROM view_meta WHERE relname = 'public_dealers'), false) THEN 'FAIL'
        WHEN (SELECT view_definition FROM view_meta WHERE relname = 'public_dealers') IS NULL THEN 'REVIEW'
        WHEN (SELECT view_definition FROM view_meta WHERE relname = 'public_dealers') ~* '\y(phone|email|address|cac_registration_number)\y|to_jsonb' THEN 'FAIL'
        WHEN COALESCE((SELECT has_unsafe_view_privilege FROM view_meta WHERE relname = 'public_dealers'), false) THEN 'FAIL'
        ELSE 'PASS'
      END
    WHEN pr.expected_kind = 'function' THEN
      CASE
        WHEN pr.function_oid IS NULL THEN
          CASE WHEN pr.requirement_tier LIKE 'required%' THEN 'FAIL' ELSE 'REVIEW' END
        WHEN NOT pr.source_readable THEN 'REVIEW'
        WHEN pr.object_name IN ('is_active_admin', 'current_dealer_id', 'is_approved_dealer', 'is_car_published', 'get_public_cars')
             AND (NOT pr.is_security_definer OR NOT pr.has_locked_search_path) THEN 'FAIL'
        WHEN pr.object_name = 'enforce_buyer_inquiries_column_governance'
             AND NOT pr.has_locked_search_path THEN 'FAIL'
        WHEN pr.object_name = 'is_active_admin'
             AND (pr.source_body ~* 'jwt_email|user_metadata' OR pr.source_body !~* 'super_admin') THEN 'FAIL'
        WHEN pr.object_name IN ('is_active_admin', 'current_dealer_id', 'is_approved_dealer', 'enforce_buyer_inquiries_column_governance')
             AND (pr.has_public_execute OR pr.has_anon_execute) THEN 'FAIL'
        WHEN pr.object_name = 'get_public_cars'
             AND (
               pr.source_body ~* 'minimum_price'
               OR pr.return_signature ~* 'minimum_price'
               OR pr.source_body ~* 'to_jsonb'
               OR pr.source_body ~* 'from\s+public\.cars\y'
               OR pr.has_public_execute
             ) THEN 'FAIL'
        WHEN pr.overload_count > 1 THEN 'REVIEW'
        WHEN pr.object_name IN ('is_active_admin', 'current_dealer_id', 'is_approved_dealer', 'get_public_cars')
             AND pr.pronargs <> 0 THEN 'FAIL'
        WHEN pr.object_name = 'get_public_cars'
             AND (NOT pr.has_anon_execute OR NOT pr.has_authenticated_execute OR NOT pr.has_service_role_execute) THEN 'REVIEW'
        ELSE 'PASS'
      END
    ELSE 'REVIEW'
  END AS status,
  CASE
    WHEN pr.expected_kind = 'table' AND pg_catalog.to_regclass('public.' || pr.object_name) IS NULL
      THEN 'Required base table missing from public schema.'
    WHEN pr.expected_kind = 'table'
      THEN 'Base table present.'
    WHEN pr.object_name = 'public_cars' AND pg_catalog.to_regclass('public.public_cars') IS NULL
      THEN 'Required Phase 2A.1 view public.public_cars is missing.'
    WHEN pr.object_name = 'public_cars' AND COALESCE((SELECT reloptions_text FROM view_meta WHERE relname = 'public_cars'), '') NOT ILIKE '%security_invoker=true%'
      THEN 'public.public_cars exists without security_invoker = true.'
    WHEN pr.object_name = 'public_cars' AND COALESCE((SELECT has_unsafe_view_privilege FROM view_meta WHERE relname = 'public_cars'), false)
      THEN 'public.public_cars has unsafe PUBLIC, non-SELECT, or grantable view privileges.'
    WHEN pr.object_name = 'public_cars' AND NOT COALESCE((SELECT has_expected_view_select FROM view_meta WHERE relname = 'public_cars'), false)
      THEN 'public.public_cars is missing expected SELECT privilege for anon, authenticated, or service_role.'
    WHEN pr.object_name = 'public_cars'
      THEN 'public.public_cars present with security_invoker = true, explicit SELECT privileges, and non-commercial column set.'
    WHEN pr.object_name = 'public_dealers' AND pg_catalog.to_regclass('public.public_dealers') IS NULL
      THEN 'Companion Phase 2A view public.public_dealers not found (not blocking DDL, but required by public directory).'
    WHEN pr.object_name = 'public_dealers' AND COALESCE((SELECT has_sensitive_col FROM view_meta WHERE relname = 'public_dealers'), false)
      THEN 'public.public_dealers exposes PII columns.'
    WHEN pr.object_name = 'public_dealers' AND COALESCE((SELECT has_unsafe_view_privilege FROM view_meta WHERE relname = 'public_dealers'), false)
      THEN 'public.public_dealers has unsafe PUBLIC or non-SELECT view privileges.'
    WHEN pr.object_name = 'public_dealers'
      THEN 'public.public_dealers present without PII columns or unsafe view privileges.'
    WHEN pr.function_oid IS NULL
      THEN CASE WHEN pr.requirement_tier LIKE 'required%' THEN 'Required security helper function missing.' ELSE 'Optional/companion Phase 2A.1 helper function not found.' END
    WHEN NOT pr.source_readable
      THEN 'Function source body unreadable to current session; inspect permissions before certifying.'
    WHEN pr.object_name IN ('is_active_admin', 'current_dealer_id', 'is_approved_dealer', 'is_car_published', 'get_public_cars')
         AND (NOT pr.is_security_definer OR NOT pr.has_locked_search_path)
      THEN 'This exact overload OID lacks SECURITY DEFINER or search_path lock in proconfig.'
    WHEN pr.object_name = 'enforce_buyer_inquiries_column_governance' AND NOT pr.has_locked_search_path
      THEN 'This exact overload OID lacks search_path lock in proconfig.'
    WHEN pr.object_name = 'is_active_admin' AND (pr.source_body ~* 'jwt_email|user_metadata' OR pr.source_body !~* 'super_admin')
      THEN 'This exact is_active_admin overload fails strict UUID/role allowlist hardening.'
    WHEN pr.object_name IN ('is_active_admin', 'current_dealer_id', 'is_approved_dealer', 'enforce_buyer_inquiries_column_governance')
         AND (pr.has_public_execute OR pr.has_anon_execute)
      THEN 'This exact overload OID still allows PUBLIC or anon EXECUTE.'
    WHEN pr.object_name = 'get_public_cars'
         AND (pr.source_body ~* 'minimum_price' OR pr.return_signature ~* 'minimum_price' OR pr.source_body ~* 'to_jsonb' OR pr.source_body ~* 'from\s+public\.cars\y')
      THEN 'This exact get_public_cars overload leaks minimum_price or reads base public.cars directly.'
    WHEN pr.object_name = 'get_public_cars' AND pr.has_public_execute
      THEN 'This exact get_public_cars overload still permits effective PUBLIC EXECUTE.'
    WHEN pr.overload_count > 1
      THEN 'Multiple function overloads exist; review and remove non-canonical overloads to prevent ambiguity.'
    WHEN pr.object_name IN ('is_active_admin', 'current_dealer_id', 'is_approved_dealer', 'get_public_cars') AND pr.pronargs <> 0
      THEN 'Unexpected argument signature on zero-argument prerequisite function.'
    WHEN pr.object_name = 'get_public_cars'
         AND (NOT pr.has_anon_execute OR NOT pr.has_authenticated_execute OR NOT pr.has_service_role_execute)
      THEN 'get_public_cars() is missing an expected explicit EXECUTE privilege for anon, authenticated, or service_role.'
    ELSE 'Single overload verified on exact OID: security attributes and execute privileges passed.'
  END AS detail
FROM prereq_rows pr
ORDER BY pr.sort_order, pr.identity_arguments NULLS FIRST, pr.function_oid NULLS FIRST;

-- ==============================================================================
-- SECTION B: EXISTING DATA INTEGRITY & MONETARY TYPE SAFETY (PASS / FAIL / REVIEW)
-- Validates cars.price column type and row values BEFORE comparing minimum_price,
-- avoids floating-point acceptance, and handles scientific/whitespace/NaN safely.
-- ==============================================================================

-- B1. public.cars dealer attribution, advertised price type, and advertised price integrity
WITH price_col_meta AS (
  SELECT
    (
      SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
      WHERE n.nspname = 'public' AND cl.relname = 'cars' AND a.attname = 'price' AND NOT a.attisdropped
    ) AS price_format_type
),
car_prices AS (
  SELECT
    pcm.price_format_type,
    c.id,
    c.dealer_id,
    NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'), '') AS price_trimmed,
    ((pg_catalog.to_jsonb(c) ->> 'price') IS NOT NULL) AS price_raw_non_null,
    CASE
      WHEN NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'), '') IS NOT NULL
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$'
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') !~* 'e[+-]?[0-9]{4,}'
      THEN (pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'))::NUMERIC
      ELSE NULL
    END AS price_num
  FROM price_col_meta pcm
  LEFT JOIN public.cars c ON true
)
SELECT
  'B1_CARS_ATTRIBUTION_AND_PRICE' AS section,
  MAX(cp.price_format_type) AS advertised_price_type,
  (
    MAX(cp.price_format_type) IN ('bigint', 'integer')
    OR MAX(cp.price_format_type) LIKE 'numeric%'
  ) AS advertised_price_is_exact_monetary_type,
  COUNT(*) FILTER (WHERE cp.id IS NOT NULL) AS total_cars,
  COUNT(*) FILTER (WHERE cp.id IS NOT NULL AND (cp.dealer_id IS NULL OR pg_catalog.btrim(cp.dealer_id::TEXT) = '')) AS cars_missing_dealer_id,
  COUNT(*) FILTER (
    WHERE cp.id IS NOT NULL
      AND cp.dealer_id IS NOT NULL
      AND pg_catalog.btrim(cp.dealer_id::TEXT) <> ''
      AND NOT EXISTS (
        SELECT 1 FROM public.dealers d WHERE d.id::TEXT = cp.dealer_id::TEXT
      )
  ) AS cars_with_orphan_dealer_id,
  COUNT(*) FILTER (WHERE cp.id IS NOT NULL AND NOT cp.price_raw_non_null) AS cars_with_null_price,
  COUNT(*) FILTER (WHERE cp.id IS NOT NULL AND cp.price_raw_non_null AND cp.price_num IS NULL) AS cars_with_non_numeric_price,
  COUNT(*) FILTER (WHERE cp.id IS NOT NULL AND cp.price_num IS NOT NULL AND cp.price_num < 0) AS cars_with_negative_price,
  CASE
    WHEN MAX(cp.price_format_type) IS NULL THEN 'FAIL'
    WHEN NOT (MAX(cp.price_format_type) IN ('bigint', 'integer') OR MAX(cp.price_format_type) LIKE 'numeric%') THEN 'FAIL'
    WHEN COUNT(*) FILTER (WHERE cp.id IS NOT NULL AND cp.price_raw_non_null AND cp.price_num IS NULL) > 0 THEN 'FAIL'
    WHEN COUNT(*) FILTER (WHERE cp.id IS NOT NULL AND cp.price_num IS NOT NULL AND cp.price_num < 0) > 0 THEN 'FAIL'
    WHEN COUNT(*) FILTER (
      WHERE cp.id IS NOT NULL
        AND cp.dealer_id IS NOT NULL
        AND pg_catalog.btrim(cp.dealer_id::TEXT) <> ''
        AND NOT EXISTS (SELECT 1 FROM public.dealers d WHERE d.id::TEXT = cp.dealer_id::TEXT)
    ) > 0 THEN 'FAIL'
    WHEN COUNT(*) FILTER (WHERE cp.id IS NOT NULL AND (cp.dealer_id IS NULL OR pg_catalog.btrim(cp.dealer_id::TEXT) = '')) > 0
      OR COUNT(*) FILTER (WHERE cp.id IS NOT NULL AND NOT cp.price_raw_non_null) > 0 THEN 'REVIEW'
    ELSE 'PASS'
  END AS status
FROM car_prices cp;

-- B2. Sample public.cars rows needing attribution or price remediation (max 50)
WITH parsed_cars AS (
  SELECT
    c.id,
    c.slug,
    c.status AS listing_status,
    c.dealer_id,
    (pg_catalog.to_jsonb(c) ->> 'price') AS price_raw,
    CASE
      WHEN NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'), '') IS NOT NULL
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$'
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') !~* 'e[+-]?[0-9]{4,}'
      THEN (pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'))::NUMERIC
      ELSE NULL
    END AS price_num,
    c.created_at
  FROM public.cars c
)
SELECT
  'B2_CARS_OFFENDING_SAMPLES' AS section,
  pc.id,
  pc.slug,
  pc.listing_status,
  pc.dealer_id,
  pc.price_raw AS price,
  CASE
    WHEN pc.price_raw IS NOT NULL AND pc.price_num IS NULL THEN 'NON_NUMERIC_ADVERTISED_PRICE'
    WHEN pc.price_num IS NOT NULL AND pc.price_num < 0 THEN 'NEGATIVE_ADVERTISED_PRICE'
    WHEN pc.price_raw IS NULL THEN 'NULL_ADVERTISED_PRICE'
    WHEN pc.dealer_id IS NULL OR pg_catalog.btrim(pc.dealer_id::TEXT) = '' THEN 'MISSING_DEALER_ID'
    ELSE 'ORPHAN_DEALER_ID'
  END AS issue_type
FROM parsed_cars pc
WHERE pc.dealer_id IS NULL
   OR pg_catalog.btrim(pc.dealer_id::TEXT) = ''
   OR NOT EXISTS (SELECT 1 FROM public.dealers d WHERE d.id::TEXT = pc.dealer_id::TEXT)
   OR pc.price_raw IS NULL
   OR pc.price_num IS NULL
   OR pc.price_num < 0
ORDER BY pc.created_at DESC NULLS LAST
LIMIT 50;

-- B3. Conditional validation of public.cars.minimum_price & monetary type alignment
-- Only scans public.cars rows when minimum_price already exists; validates price first.
WITH col_check AS (
  SELECT
    EXISTS (
      SELECT 1
      FROM information_schema.columns col
      WHERE col.table_schema = 'public'
        AND col.table_name = 'cars'
        AND col.column_name = 'minimum_price'
    ) AS has_minimum_price,
    (
      SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
      WHERE n.nspname = 'public' AND cl.relname = 'cars' AND a.attname = 'minimum_price' AND NOT a.attisdropped
    ) AS minimum_price_format_type,
    (
      SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
      WHERE n.nspname = 'public' AND cl.relname = 'cars' AND a.attname = 'price' AND NOT a.attisdropped
    ) AS price_format_type
),
col_expected AS (
  SELECT
    cc.*,
    CASE
      WHEN cc.price_format_type IN ('bigint', 'integer') OR cc.price_format_type LIKE 'numeric%'
      THEN cc.price_format_type
      ELSE 'bigint'
    END AS intended_monetary_type
  FROM col_check cc
),
parsed_rows AS (
  SELECT
    ce.has_minimum_price,
    ce.minimum_price_format_type,
    ce.price_format_type,
    ce.intended_monetary_type,
    c.id,
    (pg_catalog.to_jsonb(c) ->> 'price') AS price_raw,
    CASE
      WHEN NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'), '') IS NOT NULL
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$'
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') !~* 'e[+-]?[0-9]{4,}'
      THEN (pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'))::NUMERIC
      ELSE NULL
    END AS price_num,
    (pg_catalog.to_jsonb(c) ->> 'minimum_price') AS min_raw,
    CASE
      WHEN NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'minimum_price'), '') IS NOT NULL
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'minimum_price') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$'
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'minimum_price') !~* 'e[+-]?[0-9]{4,}'
      THEN (pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'minimum_price'))::NUMERIC
      ELSE NULL
    END AS min_num
  FROM col_expected ce
  LEFT JOIN public.cars c
    ON ce.has_minimum_price = true
)
SELECT
  'B3_MINIMUM_PRICE_INTEGRITY' AS section,
  BOOL_OR(has_minimum_price) AS minimum_price_column_exists,
  MAX(price_format_type) AS advertised_price_type,
  MAX(minimum_price_format_type) AS minimum_price_type,
  MAX(intended_monetary_type) AS migration_intended_monetary_type,
  (
    NOT BOOL_OR(has_minimum_price)
    OR MAX(minimum_price_format_type) IN ('bigint', 'integer')
    OR MAX(minimum_price_format_type) LIKE 'numeric%'
  ) AS is_exact_monetary_type,
  (
    NOT BOOL_OR(has_minimum_price)
    OR MAX(minimum_price_format_type) = MAX(intended_monetary_type)
  ) AS matches_intended_migration_type,
  COUNT(*) FILTER (WHERE has_minimum_price AND id IS NOT NULL) AS evaluated_car_rows,
  COUNT(*) FILTER (WHERE has_minimum_price AND min_raw IS NOT NULL AND min_num IS NULL) AS non_numeric_minimum_price_rows,
  COUNT(*) FILTER (WHERE has_minimum_price AND min_num IS NOT NULL AND min_num < 0) AS negative_minimum_price_rows,
  COUNT(*) FILTER (WHERE has_minimum_price AND min_raw IS NOT NULL AND (price_raw IS NULL OR price_num IS NULL OR price_num < 0)) AS min_set_with_invalid_or_null_advertised_price_rows,
  COUNT(*) FILTER (
    WHERE has_minimum_price
      AND min_num IS NOT NULL
      AND price_num IS NOT NULL
      AND price_num >= 0
      AND min_num > price_num
  ) AS min_exceeds_advertised_price_rows,
  CASE
    WHEN NOT (MAX(price_format_type) IN ('bigint', 'integer') OR MAX(price_format_type) LIKE 'numeric%') THEN 'FAIL'
    WHEN NOT BOOL_OR(has_minimum_price) THEN 'PASS'
    WHEN NOT (MAX(minimum_price_format_type) IN ('bigint', 'integer') OR MAX(minimum_price_format_type) LIKE 'numeric%') THEN 'FAIL'
    WHEN COUNT(*) FILTER (
      WHERE (min_raw IS NOT NULL AND min_num IS NULL)
         OR (min_num IS NOT NULL AND min_num < 0)
         OR (min_raw IS NOT NULL AND (price_raw IS NULL OR price_num IS NULL OR price_num < 0))
         OR (min_num IS NOT NULL AND price_num IS NOT NULL AND price_num >= 0 AND min_num > price_num)
    ) > 0 THEN 'FAIL'
    WHEN MAX(minimum_price_format_type) <> MAX(intended_monetary_type) THEN 'REVIEW'
    ELSE 'PASS'
  END AS status,
  CASE
    WHEN NOT (MAX(price_format_type) IN ('bigint', 'integer') OR MAX(price_format_type) LIKE 'numeric%')
      THEN 'cars.price uses an invalid or floating-point type (' || COALESCE(MAX(price_format_type), '<NULL>') || '); expected bigint, integer, or numeric.'
    WHEN NOT BOOL_OR(has_minimum_price)
      THEN 'cars.minimum_price does not exist yet; row scan skipped cleanly and migration will add type ' || MAX(intended_monetary_type) || '.'
    WHEN NOT (MAX(minimum_price_format_type) IN ('bigint', 'integer') OR MAX(minimum_price_format_type) LIKE 'numeric%')
      THEN 'cars.minimum_price uses an invalid or floating-point type (' || COALESCE(MAX(minimum_price_format_type), '<NULL>') || '); expected ' || MAX(intended_monetary_type) || '.'
    WHEN COUNT(*) FILTER (
      WHERE (min_raw IS NOT NULL AND min_num IS NULL)
         OR (min_num IS NOT NULL AND min_num < 0)
         OR (min_raw IS NOT NULL AND (price_raw IS NULL OR price_num IS NULL OR price_num < 0))
         OR (min_num IS NOT NULL AND price_num IS NOT NULL AND price_num >= 0 AND min_num > price_num)
    ) > 0
      THEN 'Existing cars.minimum_price violations detected; fix offending rows before adding chk_cars_minimum_price_bounds.'
    WHEN MAX(minimum_price_format_type) <> MAX(intended_monetary_type)
      THEN 'cars.minimum_price type (' || MAX(minimum_price_format_type) || ') differs from intended migration type (' || MAX(intended_monetary_type) || '); review range/precision alignment.'
    ELSE 'All existing cars.minimum_price values satisfy 0 <= minimum_price <= price and exact monetary type matches migration.'
  END AS detail
FROM parsed_rows;

-- B3b. Offending public.cars.minimum_price sample rows (returns 0 rows cleanly when column absent)
WITH col_check AS (
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns col
    WHERE col.table_schema = 'public'
      AND col.table_name = 'cars'
      AND col.column_name = 'minimum_price'
  ) AS has_minimum_price
),
parsed_rows AS (
  SELECT
    c.id,
    c.slug,
    c.status AS listing_status,
    c.created_at,
    (pg_catalog.to_jsonb(c) ->> 'price') AS price_raw,
    CASE
      WHEN NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'), '') IS NOT NULL
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$'
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') !~* 'e[+-]?[0-9]{4,}'
      THEN (pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'))::NUMERIC
      ELSE NULL
    END AS price_num,
    (pg_catalog.to_jsonb(c) ->> 'minimum_price') AS min_raw,
    CASE
      WHEN NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'minimum_price'), '') IS NOT NULL
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'minimum_price') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$'
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'minimum_price') !~* 'e[+-]?[0-9]{4,}'
      THEN (pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'minimum_price'))::NUMERIC
      ELSE NULL
    END AS min_num
  FROM col_check
  JOIN public.cars c
    ON col_check.has_minimum_price = true
)
SELECT
  'B3B_MINIMUM_PRICE_OFFENDING_ROWS' AS section,
  pr.id,
  pr.slug,
  pr.listing_status,
  pr.price_raw AS advertised_price_raw,
  pr.min_raw AS minimum_price_raw,
  CASE
    WHEN pr.min_num IS NULL THEN 'NON_NUMERIC_MINIMUM_PRICE'
    WHEN pr.min_num < 0 THEN 'NEGATIVE_MINIMUM_PRICE'
    WHEN pr.price_raw IS NULL THEN 'NULL_ADVERTISED_PRICE_WITH_MINIMUM_PRICE'
    WHEN pr.price_num IS NULL THEN 'NON_NUMERIC_ADVERTISED_PRICE_WITH_MINIMUM_PRICE'
    WHEN pr.price_num < 0 THEN 'NEGATIVE_ADVERTISED_PRICE_WITH_MINIMUM_PRICE'
    WHEN pr.min_num > pr.price_num THEN 'MINIMUM_EXCEEDS_ADVERTISED_PRICE'
    ELSE 'UNKNOWN'
  END AS violation_reason
FROM parsed_rows pr
WHERE pr.min_raw IS NOT NULL
  AND (
    pr.min_num IS NULL
    OR pr.min_num < 0
    OR pr.price_raw IS NULL
    OR pr.price_num IS NULL
    OR pr.price_num < 0
    OR pr.min_num > pr.price_num
  )
ORDER BY pr.created_at DESC NULLS LAST
LIMIT 50;

-- B4. public.buyer_inquiries routing modes, visibility, and car/dealer reference integrity
SELECT
  'B4_INQUIRIES_ROUTING_DISTRIBUTION' AS section,
  COALESCE(bi.routing_mode, '<NULL>') AS routing_mode,
  COALESCE(bi.dealer_visibility, '<NULL>') AS dealer_visibility,
  COUNT(*) AS row_count,
  CASE
    WHEN bi.routing_mode IS NOT NULL
      AND bi.routing_mode NOT IN (
        'manifold_concierge',
        'dealer_direct',
        'ai_negotiation',
        'legacy_dealer_direct',
        'legacy_unattributed_review'
      ) THEN 'REVIEW'
    WHEN bi.routing_mode IS NULL OR bi.dealer_visibility IS NULL THEN 'REVIEW'
    ELSE 'PASS'
  END AS status
FROM public.buyer_inquiries bi
GROUP BY COALESCE(bi.routing_mode, '<NULL>'), COALESCE(bi.dealer_visibility, '<NULL>'), bi.routing_mode, bi.dealer_visibility
ORDER BY row_count DESC, routing_mode;

SELECT
  'B5_INQUIRIES_INTEGRITY' AS section,
  COUNT(*) AS total_inquiries,
  COUNT(*) FILTER (
    WHERE bi.car_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.cars c WHERE c.id::TEXT = bi.car_id::TEXT)
  ) AS inquiries_with_missing_car,
  COUNT(*) FILTER (
    WHERE bi.car_id IS NOT NULL
      AND bi.dealer_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.cars c
        WHERE c.id::TEXT = bi.car_id::TEXT
          AND c.dealer_id IS NOT NULL
          AND c.dealer_id::TEXT <> bi.dealer_id::TEXT
      )
  ) AS inquiries_with_mismatched_dealer_id,
  CASE
    WHEN COUNT(*) FILTER (
      WHERE bi.car_id IS NOT NULL
        AND bi.dealer_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.cars c
          WHERE c.id::TEXT = bi.car_id::TEXT
            AND c.dealer_id IS NOT NULL
            AND c.dealer_id::TEXT <> bi.dealer_id::TEXT
        )
    ) > 0 THEN 'FAIL'
    WHEN COUNT(*) FILTER (
      WHERE bi.car_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM public.cars c WHERE c.id::TEXT = bi.car_id::TEXT)
    ) > 0 THEN 'REVIEW'
    ELSE 'PASS'
  END AS status
FROM public.buyer_inquiries bi;

-- ==============================================================================
-- SECTION C: IDENTIFIER AND FOREIGN-KEY COMPATIBILITY
-- ==============================================================================

-- C1. Exact live column types on prerequisite and engagement tables
SELECT
  'C1_IDENTIFIER_AND_COLUMN_TYPES' AS section,
  c.table_name,
  c.column_name,
  c.data_type,
  c.udt_name,
  c.is_nullable,
  c.column_default
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND (
    (c.table_name = 'cars' AND c.column_name IN ('id', 'dealer_id', 'price', 'minimum_price', 'status'))
    OR (c.table_name = 'dealers' AND c.column_name IN ('id', 'phone', 'email', 'dealer_status', 'is_verified'))
    OR (c.table_name = 'dealer_accounts' AND c.column_name IN ('user_id', 'dealer_id', 'account_status'))
    OR (c.table_name = 'admin_users' AND c.column_name IN ('id', 'user_id', 'role', 'status'))
    OR (c.table_name = 'buyer_inquiries' AND c.column_name IN ('id', 'car_id', 'dealer_id', 'routing_mode', 'dealer_visibility', 'status'))
    OR (c.table_name IN ('phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers'))
  )
ORDER BY c.table_name, c.ordinal_position;

-- C2. Cross-table FK type pairing & cars(id) PK/UNIQUE verification
WITH key_types AS (
  SELECT
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'cars' AND a.attname = 'id') AS cars_id_type,
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'cars' AND a.attname = 'dealer_id') AS cars_dealer_id_type,
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'cars' AND a.attname = 'price') AS cars_price_type,
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'dealers' AND a.attname = 'id') AS dealers_id_type,
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'dealer_accounts' AND a.attname = 'dealer_id') AS dealer_accounts_dealer_id_type,
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'buyer_inquiries' AND a.attname = 'id') AS buyer_inquiries_id_type,
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'buyer_inquiries' AND a.attname = 'car_id') AS buyer_inquiries_car_id_type,
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'buyer_inquiries' AND a.attname = 'dealer_id') AS buyer_inquiries_dealer_id_type,
    EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint con
      JOIN pg_catalog.pg_class cl2 ON cl2.oid = con.conrelid
      JOIN pg_catalog.pg_namespace n2 ON n2.oid = cl2.relnamespace
      WHERE n2.nspname = 'public' AND cl2.relname = 'cars' AND con.contype IN ('p', 'u')
        AND (
          SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
          FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
          JOIN pg_catalog.pg_attribute att ON att.attrelid = cl2.oid AND att.attnum = ord.attnum
        ) = ARRAY['id']::TEXT[]
    ) AS cars_id_has_unique_or_pk,
    EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint con
      JOIN pg_catalog.pg_class cl2 ON cl2.oid = con.conrelid
      JOIN pg_catalog.pg_namespace n2 ON n2.oid = cl2.relnamespace
      WHERE n2.nspname = 'public' AND cl2.relname = 'buyer_inquiries' AND con.contype IN ('p', 'u')
        AND (
          SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
          FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
          JOIN pg_catalog.pg_attribute att ON att.attrelid = cl2.oid AND att.attnum = ord.attnum
        ) = ARRAY['id']::TEXT[]
    ) AS buyer_inquiries_id_has_unique_or_pk
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
  WHERE n.nspname = 'public'
    AND NOT a.attisdropped
    AND cl.relname IN ('cars', 'dealers', 'dealer_accounts', 'buyer_inquiries')
    AND a.attname IN ('id', 'dealer_id', 'car_id', 'price')
)
SELECT
  'C2_FK_TYPE_PAIRING_CHECK' AS section,
  cars_id_type,
  cars_dealer_id_type,
  dealers_id_type,
  dealer_accounts_dealer_id_type,
  buyer_inquiries_id_type,
  buyer_inquiries_car_id_type,
  buyer_inquiries_dealer_id_type,
  cars_price_type,
  cars_id_has_unique_or_pk,
  buyer_inquiries_id_has_unique_or_pk,
  CASE
    WHEN cars_id_type IS NULL OR cars_dealer_id_type IS NULL OR dealers_id_type IS NULL OR buyer_inquiries_id_type IS NULL THEN 'FAIL'
    WHEN NOT cars_id_has_unique_or_pk OR NOT buyer_inquiries_id_has_unique_or_pk THEN 'FAIL'
    WHEN NOT (cars_price_type IN ('bigint', 'integer') OR cars_price_type LIKE 'numeric%') THEN 'FAIL'
    WHEN buyer_inquiries_car_id_type IS NOT NULL AND buyer_inquiries_car_id_type <> cars_id_type THEN 'FAIL'
    WHEN cars_dealer_id_type <> dealers_id_type
      OR (dealer_accounts_dealer_id_type IS NOT NULL AND dealer_accounts_dealer_id_type <> dealers_id_type)
      OR (buyer_inquiries_dealer_id_type IS NOT NULL AND buyer_inquiries_dealer_id_type <> dealers_id_type) THEN 'REVIEW'
    ELSE 'PASS'
  END AS compatibility_status,
  CASE
    WHEN cars_id_type IS NULL OR cars_dealer_id_type IS NULL OR dealers_id_type IS NULL OR buyer_inquiries_id_type IS NULL
      THEN 'One or more required FK target columns are missing.'
    WHEN NOT cars_id_has_unique_or_pk OR NOT buyer_inquiries_id_has_unique_or_pk
      THEN 'Missing PRIMARY KEY or UNIQUE constraint on cars(id) or buyer_inquiries(id).'
    WHEN NOT (cars_price_type IN ('bigint', 'integer') OR cars_price_type LIKE 'numeric%')
      THEN 'cars.price type (' || COALESCE(cars_price_type, '<NULL>') || ') is not an exact monetary type (bigint, integer, numeric).'
    WHEN buyer_inquiries_car_id_type IS NOT NULL AND buyer_inquiries_car_id_type <> cars_id_type
      THEN 'buyer_inquiries.car_id type differs from cars.id; verify join/cast compatibility.'
    WHEN cars_dealer_id_type <> dealers_id_type
      THEN 'cars.dealer_id type differs from dealers.id; migration will skip optional direct FK to dealers(id) while keeping composite (car_id, dealer_id) FK on cars.'
    WHEN (dealer_accounts_dealer_id_type IS NOT NULL AND dealer_accounts_dealer_id_type <> dealers_id_type)
      OR (buyer_inquiries_dealer_id_type IS NOT NULL AND buyer_inquiries_dealer_id_type <> dealers_id_type)
      THEN 'dealer_id column type mismatch detected across dealer_accounts or buyer_inquiries vs dealers.id.'
    ELSE 'All core identifier and monetary types match cleanly for dynamic FK generation.'
  END AS detail
FROM key_types;

-- C3. Existing Primary Keys, Unique, Foreign Key, and CHECK constraints
SELECT
  'C3_EXISTING_CONSTRAINTS' AS section,
  cl.relname AS table_name,
  con.conname AS constraint_name,
  CASE con.contype
    WHEN 'p' THEN 'PRIMARY KEY'
    WHEN 'u' THEN 'UNIQUE'
    WHEN 'f' THEN 'FOREIGN KEY'
    WHEN 'c' THEN 'CHECK'
    ELSE con.contype::TEXT
  END AS constraint_type,
  pg_catalog.pg_get_constraintdef(con.oid) AS definition
FROM pg_catalog.pg_constraint con
JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
WHERE n.nspname = 'public'
  AND cl.relname IN (
    'cars',
    'dealers',
    'dealer_accounts',
    'admin_users',
    'buyer_inquiries',
    'phone_reveal_events',
    'vehicle_negotiations',
    'vehicle_negotiation_messages',
    'vehicle_negotiation_offers'
  )
ORDER BY cl.relname, con.contype, con.conname;

-- C4. Existing Indexes
SELECT
  'C4_EXISTING_INDEXES' AS section,
  i.tablename AS table_name,
  i.indexname AS index_name,
  i.indexdef AS index_definition
FROM pg_catalog.pg_indexes i
WHERE i.schemaname = 'public'
  AND i.tablename IN (
    'cars',
    'dealers',
    'dealer_accounts',
    'admin_users',
    'buyer_inquiries',
    'phone_reveal_events',
    'vehicle_negotiations',
    'vehicle_negotiation_messages',
    'vehicle_negotiation_offers'
  )
ORDER BY i.tablename, i.indexname;

-- ==============================================================================
-- SECTION D: PUBLIC DATA ISOLATION
-- Verifies public_cars view options/SQL, get_public_cars() exact OID/proacl
-- definition & return structure, public_dealers non-PII boundary, and grants.
-- ==============================================================================
WITH public_view_audit AS (
  SELECT
    c.oid AS view_oid,
    c.relname AS object_name,
    pg_catalog.array_to_string(c.reloptions, ',') AS view_options,
    pg_catalog.pg_get_viewdef(c.oid, true) AS view_definition,
    (
      SELECT COUNT(*)
      FROM information_schema.columns col
      WHERE col.table_schema = 'public'
        AND col.table_name = c.relname
        AND col.column_name IN ('minimum_price', 'phone', 'email', 'address', 'cac_registration_number')
    ) AS sensitive_column_count
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'v'
    AND c.relname IN ('public_cars', 'public_dealers')
)
SELECT
  'D1_PUBLIC_VIEWS_ISOLATION' AS section,
  view_oid,
  object_name,
  view_options,
  sensitive_column_count,
  (view_definition ~* 'minimum_price|to_jsonb') AS view_sql_mentions_minimum_price_or_jsonb,
  CASE
    WHEN view_definition IS NULL THEN 'REVIEW'
    WHEN object_name = 'public_cars' AND (
      COALESCE(view_options, '') NOT ILIKE '%security_invoker=true%'
      OR sensitive_column_count > 0
      OR (view_definition ~* 'minimum_price|to_jsonb')
    ) THEN 'FAIL'
    WHEN object_name = 'public_dealers' AND (
      sensitive_column_count > 0
      OR (view_definition ~* '\y(phone|email|address|cac_registration_number)\y|to_jsonb')
    ) THEN 'FAIL'
    ELSE 'PASS'
  END AS status,
  view_definition
FROM public_view_audit
ORDER BY object_name;

SELECT
  'D2_PUBLIC_CARS_EXPOSED_COLUMNS' AS section,
  c.ordinal_position,
  c.column_name,
  c.data_type
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name = 'public_cars'
ORDER BY c.ordinal_position;

-- D3. Deep inspection of every public.get_public_cars overload by exact OID
SELECT
  'D3_GET_PUBLIC_CARS_DEEP_AUDIT' AS section,
  p.oid AS function_oid,
  p.proname AS function_name,
  pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_arguments,
  pg_catalog.pg_get_function_result(p.oid) AS return_signature,
  p.prosecdef AS is_security_definer,
  p.proconfig AS function_config,
  (p.prosrc IS NOT NULL) AS source_readable,
  (p.prosrc ~* 'minimum_price') AS body_mentions_minimum_price,
  (p.prosrc ~* 'to_jsonb') AS body_uses_to_jsonb,
  (p.prosrc ~* 'public\.public_cars\y') AS body_queries_public_cars_view,
  (p.prosrc ~* 'from\s+public\.cars\y') AS body_queries_base_cars_directly,
  CASE
    WHEN p.prosrc IS NULL THEN 'REVIEW'
    WHEN (p.prosrc ~* 'minimum_price')
      OR (pg_catalog.pg_get_function_result(p.oid) ~* 'minimum_price')
      OR (p.prosrc ~* 'to_jsonb')
      OR (p.prosrc ~* 'from\s+public\.cars\y')
      OR NOT p.prosecdef
      OR NOT EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) AS cfg
        WHERE cfg ~* '^search_path='
      )
      THEN 'FAIL'
    WHEN NOT (p.prosrc ~* 'public\.public_cars\y') THEN 'REVIEW'
    WHEN EXISTS (
      SELECT 1 FROM information_schema.columns col
      WHERE col.table_schema = 'public' AND col.table_name = 'public_cars' AND col.column_name = 'minimum_price'
    ) THEN 'FAIL'
    ELSE 'PASS'
  END AS status,
  CASE
    WHEN p.prokind IN ('f', 'p') THEN pg_catalog.pg_get_functiondef(p.oid)
    ELSE NULL
  END AS function_definition
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'get_public_cars'
ORDER BY p.oid;

-- D4. Public view (relacl) & get_public_cars() exact-OID proacl permission audit
-- Evaluates effective PUBLIC, anon, authenticated, service_role, and any custom role
-- directly from pg_class.relacl and pg_proc.proacl without blindly labelling PASS.
WITH target_views AS (
  SELECT
    c.oid AS object_oid,
    c.relname AS object_name,
    c.relacl,
    c.relowner
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'v'
    AND c.relname IN ('public_cars', 'public_dealers')
),
view_acl AS (
  SELECT
    tv.object_oid,
    tv.object_name,
    CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r.rolname, acl.grantee::TEXT) END AS grantee_role,
    acl.privilege_type,
    acl.is_grantable,
    (tv.relacl IS NULL) AS uses_default_acl
  FROM target_views tv
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(tv.relacl, pg_catalog.acldefault('r', tv.relowner))) AS acl
  LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
),
target_rpcs AS (
  SELECT
    p.oid AS object_oid,
    p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')' AS object_signature,
    p.proacl,
    p.proowner
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'get_public_cars'
),
rpc_acl AS (
  SELECT
    tr.object_oid,
    tr.object_signature,
    CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r.rolname, acl.grantee::TEXT) END AS grantee_role,
    acl.privilege_type,
    acl.is_grantable,
    (tr.proacl IS NULL) AS uses_default_acl
  FROM target_rpcs tr
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(tr.proacl, pg_catalog.acldefault('f', tr.proowner))) AS acl
  LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
),
expected_roles AS (
  SELECT role_name FROM (VALUES ('PUBLIC'), ('anon'), ('authenticated'), ('service_role')) AS r(role_name)
)
SELECT
  'D4_PUBLIC_VIEW_AND_RPC_GRANTS' AS section,
  'view'::TEXT AS object_kind,
  tv.object_oid,
  tv.object_name::TEXT AS object_name,
  er.role_name::TEXT AS grantee_role,
  COALESCE(pg_catalog.string_agg(va.privilege_type, ', ' ORDER BY va.privilege_type), '<NONE>')::TEXT AS effective_privileges,
  COALESCE(BOOL_OR(va.is_grantable), false) AS has_grant_option,
  BOOL_OR(tv.relacl IS NULL) AS uses_default_pg_acl,
  CASE
    WHEN er.role_name = 'PUBLIC' AND COUNT(va.privilege_type) > 0
      THEN 'FAIL_UNSAFE_PUBLIC_VIEW_PRIVILEGE'
    WHEN er.role_name = 'PUBLIC' AND COUNT(va.privilege_type) = 0
      THEN 'PASS'
    WHEN er.role_name IN ('anon', 'authenticated', 'service_role') AND COUNT(va.privilege_type) = 0
      THEN 'REVIEW_MISSING_EXPECTED_SELECT'
    WHEN er.role_name IN ('anon', 'authenticated') AND BOOL_OR(va.privilege_type <> 'SELECT')
      THEN 'FAIL_NON_SELECT_ON_PUBLIC_VIEW'
    WHEN er.role_name IN ('anon', 'authenticated') AND BOOL_OR(va.is_grantable)
      THEN 'FAIL_UNSAFE_GRANT_OPTION'
    WHEN er.role_name IN ('anon', 'authenticated', 'service_role') AND BOOL_AND(va.privilege_type = 'SELECT')
      THEN 'PASS'
    ELSE 'REVIEW_CUSTOM_OR_OWNER_ROLE_PRIVILEGE'
  END AS status,
  CASE
    WHEN er.role_name = 'PUBLIC' AND COUNT(va.privilege_type) > 0
      THEN 'Unsafe: PUBLIC holds effective privileges directly on public view; restrict explicitly to SELECT on anon, authenticated, and service_role.'
    WHEN er.role_name = 'PUBLIC' AND COUNT(va.privilege_type) = 0
      THEN 'Expected: PUBLIC access is absent on pg_class.relacl.'
    WHEN er.role_name IN ('anon', 'authenticated', 'service_role') AND COUNT(va.privilege_type) = 0
      THEN 'Review: expected SELECT privilege on public view is missing for ' || er.role_name || '.'
    WHEN er.role_name IN ('anon', 'authenticated') AND BOOL_OR(va.privilege_type <> 'SELECT')
      THEN 'Unsafe: non-SELECT privilege assigned on public view.'
    WHEN er.role_name IN ('anon', 'authenticated') AND BOOL_OR(va.is_grantable)
      THEN 'Unsafe: client role holds delegated permission option on public view.'
    WHEN er.role_name IN ('anon', 'authenticated', 'service_role')
      THEN 'Expected: read-only SELECT privilege verified on relacl for ' || er.role_name || '.'
    ELSE 'Owner or non-standard role privilege; confirm expected administrative ownership.'
  END AS assessment_explanation
FROM target_views tv
CROSS JOIN expected_roles er
LEFT JOIN view_acl va
  ON va.object_oid = tv.object_oid
 AND va.grantee_role = er.role_name
GROUP BY tv.object_oid, tv.object_name, er.role_name
UNION ALL
SELECT
  'D4_PUBLIC_VIEW_AND_RPC_GRANTS' AS section,
  'view'::TEXT AS object_kind,
  va.object_oid,
  va.object_name::TEXT AS object_name,
  va.grantee_role::TEXT AS grantee_role,
  pg_catalog.string_agg(va.privilege_type, ', ' ORDER BY va.privilege_type)::TEXT AS effective_privileges,
  BOOL_OR(va.is_grantable) AS has_grant_option,
  BOOL_OR(va.uses_default_acl) AS uses_default_pg_acl,
  'REVIEW_CUSTOM_OR_OWNER_ROLE_PRIVILEGE' AS status,
  'Owner or non-standard role entry in pg_class.relacl on public view; confirm expected database owner role.' AS assessment_explanation
FROM view_acl va
WHERE va.grantee_role NOT IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
GROUP BY va.object_oid, va.object_name, va.grantee_role
UNION ALL
SELECT
  'D4_PUBLIC_VIEW_AND_RPC_GRANTS' AS section,
  'function'::TEXT AS object_kind,
  tr.object_oid,
  tr.object_signature::TEXT AS object_name,
  er.role_name::TEXT AS grantee_role,
  COALESCE(pg_catalog.string_agg(ra.privilege_type, ', ' ORDER BY ra.privilege_type), '<NONE>')::TEXT AS effective_privileges,
  COALESCE(BOOL_OR(ra.is_grantable), false) AS has_grant_option,
  BOOL_OR(tr.proacl IS NULL) AS uses_default_pg_acl,
  CASE
    WHEN er.role_name = 'PUBLIC' AND COUNT(ra.privilege_type) > 0
      THEN 'FAIL_UNSAFE_PUBLIC_EXECUTE'
    WHEN er.role_name = 'PUBLIC' AND COUNT(ra.privilege_type) = 0
      THEN 'PASS'
    WHEN er.role_name IN ('anon', 'authenticated', 'service_role') AND COUNT(ra.privilege_type) = 0
      THEN 'REVIEW_MISSING_EXPECTED_EXECUTE'
    WHEN er.role_name IN ('anon', 'authenticated') AND BOOL_OR(ra.is_grantable)
      THEN 'FAIL_UNSAFE_GRANT_OPTION'
    WHEN er.role_name IN ('anon', 'authenticated', 'service_role') AND BOOL_AND(ra.privilege_type = 'EXECUTE')
      THEN 'PASS'
    ELSE 'REVIEW_CUSTOM_OR_OWNER_ROLE_PRIVILEGE'
  END AS status,
  CASE
    WHEN er.role_name = 'PUBLIC' AND COUNT(ra.privilege_type) > 0
      THEN 'Unsafe: PUBLIC holds effective EXECUTE via pg_proc.proacl (or un-restricted default ACL). Restrict explicitly to anon, authenticated, and service_role.'
    WHEN er.role_name = 'PUBLIC' AND COUNT(ra.privilege_type) = 0
      THEN 'Expected: PUBLIC EXECUTE is absent on pg_proc.proacl.'
    WHEN er.role_name IN ('anon', 'authenticated', 'service_role') AND COUNT(ra.privilege_type) = 0
      THEN 'Review: expected EXECUTE permission is missing for ' || er.role_name || '.'
    WHEN er.role_name IN ('anon', 'authenticated') AND BOOL_OR(ra.is_grantable)
      THEN 'Unsafe: client role holds delegated permission option on get_public_cars().'
    WHEN er.role_name IN ('anon', 'authenticated', 'service_role')
      THEN 'Expected: EXECUTE permission verified on exact OID proacl for ' || er.role_name || '.'
    ELSE 'Owner or non-standard role privilege on exact OID; confirm expected ownership.'
  END AS assessment_explanation
FROM target_rpcs tr
CROSS JOIN expected_roles er
LEFT JOIN rpc_acl ra
  ON ra.object_oid = tr.object_oid
 AND ra.grantee_role = er.role_name
GROUP BY tr.object_oid, tr.object_signature, er.role_name
UNION ALL
SELECT
  'D4_PUBLIC_VIEW_AND_RPC_GRANTS' AS section,
  'function'::TEXT AS object_kind,
  ra.object_oid,
  ra.object_signature::TEXT AS object_name,
  ra.grantee_role::TEXT AS grantee_role,
  pg_catalog.string_agg(ra.privilege_type, ', ' ORDER BY ra.privilege_type)::TEXT AS effective_privileges,
  BOOL_OR(ra.is_grantable) AS has_grant_option,
  BOOL_OR(ra.uses_default_acl) AS uses_default_pg_acl,
  'REVIEW_CUSTOM_OR_OWNER_ROLE_PRIVILEGE' AS status,
  'Non-standard or owner role entry in pg_proc.proacl for exact OID; verify expected database owner role.' AS assessment_explanation
FROM rpc_acl ra
WHERE ra.grantee_role NOT IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
GROUP BY ra.object_oid, ra.object_signature, ra.grantee_role
ORDER BY object_kind, object_name, grantee_role;

-- ==============================================================================
-- SECTION E: RLS AND DATABASE GRANTS
-- Inspects RLS / FORCE RLS, pg_policies, table grants (PUBLIC, anon,
-- authenticated, service_role), raw relacl entries, and column-level privileges.
-- ==============================================================================

-- E1. RLS and FORCE RLS state across audited & engagement tables
SELECT
  'E1_RLS_STATE' AS section,
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced,
  CASE
    WHEN NOT c.relrowsecurity THEN 'FAIL'
    WHEN c.relname IN ('buyer_inquiries', 'phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
         AND NOT c.relforcerowsecurity THEN 'FAIL'
    ELSE 'PASS'
  END AS status
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname IN (
    'cars',
    'dealers',
    'dealer_accounts',
    'admin_users',
    'buyer_inquiries',
    'phone_reveal_events',
    'vehicle_negotiations',
    'vehicle_negotiation_messages',
    'vehicle_negotiation_offers'
  )
ORDER BY c.relname;

-- E2. Active RLS policies (highlights overly broad true predicates or anon/public policies)
SELECT
  'E2_RLS_POLICIES' AS section,
  p.tablename AS table_name,
  p.policyname,
  p.permissive,
  p.roles,
  p.cmd,
  p.qual,
  p.with_check,
  CASE
    WHEN p.tablename IN ('cars', 'dealers', 'dealer_accounts', 'admin_users', 'buyer_inquiries', 'phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
         AND ('anon' = ANY(p.roles) OR 'public' = ANY(p.roles)) THEN 'FAIL'
    WHEN COALESCE(pg_catalog.btrim(p.qual), '') IN ('true', '(true)')
         OR COALESCE(pg_catalog.btrim(p.with_check), '') IN ('true', '(true)') THEN 'FAIL'
    ELSE 'PASS'
  END AS policy_assessment
FROM pg_catalog.pg_policies p
WHERE p.schemaname = 'public'
  AND p.tablename IN (
    'cars',
    'dealers',
    'dealer_accounts',
    'admin_users',
    'buyer_inquiries',
    'phone_reveal_events',
    'vehicle_negotiations',
    'vehicle_negotiation_messages',
    'vehicle_negotiation_offers'
  )
ORDER BY p.tablename, p.policyname;

-- E3. Table-level privileges for PUBLIC, anon, authenticated, and service_role
SELECT
  'E3_TABLE_GRANTS' AS section,
  g.table_name,
  g.grantee,
  pg_catalog.string_agg(g.privilege_type, ', ' ORDER BY g.privilege_type) AS granted_privileges,
  BOOL_OR(g.is_grantable = 'YES') AS has_grant_option,
  CASE
    WHEN g.grantee IN ('PUBLIC', 'anon')
         AND g.table_name IN ('cars', 'buyer_inquiries', 'dealers', 'dealer_accounts', 'admin_users', 'phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
      THEN 'FAIL_BROAD_PUBLIC_OR_ANON_GRANT'
    WHEN g.grantee = 'authenticated'
         AND g.table_name IN ('admin_users', 'dealer_accounts', 'phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
         AND BOOL_OR(g.privilege_type <> 'SELECT')
      THEN 'FAIL_OVERBROAD_AUTH_WRITE_PRIVILEGE'
    WHEN g.grantee = 'authenticated'
         AND g.table_name = 'buyer_inquiries'
         AND BOOL_OR(g.privilege_type <> 'SELECT')
      THEN 'REVIEW_VERIFY_COLUMN_SCOPE'
    WHEN g.grantee = 'service_role'
      THEN 'EXPECTED_SERVER_ROLE'
    ELSE 'PASS_OR_EXPECTED'
  END AS privilege_assessment
FROM information_schema.role_table_grants g
WHERE g.table_schema = 'public'
  AND g.grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
  AND g.table_name IN (
    'cars',
    'buyer_inquiries',
    'dealers',
    'dealer_accounts',
    'admin_users',
    'phone_reveal_events',
    'vehicle_negotiations',
    'vehicle_negotiation_messages',
    'vehicle_negotiation_offers'
  )
GROUP BY g.table_name, g.grantee
ORDER BY g.table_name, g.grantee;

-- E4. Raw pg_class.relacl breakdown (catches default/PUBLIC ACL entries reliably)
SELECT
  'E4_RAW_TABLE_ACL' AS section,
  cl.relname AS table_name,
  CASE
    WHEN acl.grantee = 0 THEN 'PUBLIC'
    ELSE COALESCE(r.rolname, acl.grantee::TEXT)
  END AS grantee_role,
  pg_catalog.string_agg(acl.privilege_type, ', ' ORDER BY acl.privilege_type) AS acl_privileges
FROM pg_catalog.pg_class cl
JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(cl.relacl, pg_catalog.acldefault('r', cl.relowner))) AS acl
LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
WHERE n.nspname = 'public'
  AND cl.relkind = 'r'
  AND cl.relname IN (
    'cars',
    'buyer_inquiries',
    'dealers',
    'dealer_accounts',
    'admin_users',
    'phone_reveal_events',
    'vehicle_negotiations',
    'vehicle_negotiation_messages',
    'vehicle_negotiation_offers'
  )
GROUP BY cl.relname, acl.grantee, r.rolname
ORDER BY cl.relname, grantee_role;

-- E5. Column-level privileges (SELECT and modification privileges on buyer_inquiries, cars, and engagement tables)
SELECT
  'E5_COLUMN_PRIVILEGES' AS section,
  cp.table_name,
  cp.grantee,
  cp.privilege_type,
  pg_catalog.string_agg(cp.column_name, ', ' ORDER BY cp.column_name) AS granted_columns,
  CASE
    WHEN cp.table_name = 'buyer_inquiries'
         AND cp.grantee = 'authenticated'
         AND cp.privilege_type <> 'SELECT'
         AND BOOL_OR(cp.column_name NOT IN ('status', 'updated_at'))
      THEN 'FAIL_OVERBROAD_COLUMN_WRITE_PRIVILEGE'
    WHEN cp.table_name = 'vehicle_negotiations'
         AND cp.grantee = 'authenticated'
         AND BOOL_OR(cp.column_name = 'session_secret_hash')
      THEN 'FAIL_SESSION_SECRET_HASH_EXPOSED'
    WHEN cp.grantee IN ('PUBLIC', 'anon')
         AND cp.table_name IN ('cars', 'buyer_inquiries', 'dealers', 'dealer_accounts', 'admin_users', 'phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
      THEN 'FAIL_PUBLIC_OR_ANON_COLUMN_PRIVILEGE'
    ELSE 'EXPECTED'
  END AS assessment
FROM information_schema.column_privileges cp
WHERE cp.table_schema = 'public'
  AND cp.grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
  AND cp.table_name IN (
    'cars',
    'buyer_inquiries',
    'dealers',
    'dealer_accounts',
    'admin_users',
    'phone_reveal_events',
    'vehicle_negotiations',
    'vehicle_negotiation_messages',
    'vehicle_negotiation_offers'
  )
GROUP BY cp.table_name, cp.grantee, cp.privilege_type
ORDER BY cp.table_name, cp.grantee, cp.privilege_type;

-- ==============================================================================
-- SECTION F: FUNCTION AND TRIGGER SECURITY
-- Inspects full definitions, exact OID, arguments, return types, SECURITY DEFINER,
-- config/search_path, per-OID execute permissions, and attached triggers.
-- ==============================================================================

-- F1. Critical function definitions and security attributes (per-OID)
WITH target_procs AS (
  SELECT
    p.oid,
    p.proname AS function_name,
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_arguments,
    pg_catalog.pg_get_function_result(p.oid) AS return_type,
    l.lanname AS language_name,
    p.prosecdef AS is_security_definer,
    p.provolatile AS volatility,
    p.proconfig AS config_settings,
    EXISTS (
      SELECT 1
      FROM pg_catalog.unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) AS cfg
      WHERE cfg ~* '^search_path='
    ) AS has_locked_search_path,
    CASE
      WHEN p.prokind IN ('f', 'p') THEN pg_catalog.pg_get_functiondef(p.oid)
      ELSE NULL
    END AS function_definition,
    p.prosrc AS source_body,
    p.proacl,
    p.proowner
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_catalog.pg_language l ON l.oid = p.prolang
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'get_public_cars',
      'is_active_admin',
      'current_dealer_id',
      'is_approved_dealer',
      'is_car_published',
      'enforce_buyer_inquiries_column_governance',
      'enforce_cars_column_governance',
      'enforce_vehicle_engagement_ownership',
      'enforce_negotiation_child_integrity'
    )
)
SELECT
  'F1_FUNCTION_DEFINITIONS' AS section,
  tp.oid AS function_oid,
  tp.function_name,
  tp.identity_arguments,
  tp.return_type,
  tp.language_name,
  tp.is_security_definer,
  tp.has_locked_search_path,
  tp.volatility,
  tp.config_settings,
  (
    SELECT pg_catalog.string_agg(
      CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r.rolname, acl.grantee::TEXT) END
      || ':' || acl.privilege_type,
      ', ' ORDER BY CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r.rolname, acl.grantee::TEXT) END
    )
    FROM pg_catalog.aclexplode(COALESCE(tp.proacl, pg_catalog.acldefault('f', tp.proowner))) AS acl
    LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
  ) AS execute_permissions,
  CASE
    WHEN tp.source_body IS NULL THEN 'REVIEW_UNREADABLE_SOURCE'
    WHEN NOT tp.is_security_definer AND tp.function_name IN ('get_public_cars', 'is_active_admin', 'current_dealer_id', 'is_approved_dealer', 'is_car_published')
      THEN 'FAIL_MISSING_SECURITY_DEFINER'
    WHEN NOT tp.has_locked_search_path
      THEN 'FAIL_UNPINNED_SEARCH_PATH'
    WHEN tp.function_name = 'is_active_admin' AND (tp.source_body ~* 'jwt_email|user_metadata' OR tp.source_body !~* 'super_admin')
      THEN 'FAIL_WEAK_ADMIN_AUTH_LOGIC'
    WHEN tp.function_name = 'get_public_cars' AND (tp.source_body ~* 'minimum_price' OR tp.return_type ~* 'minimum_price' OR tp.source_body ~* 'to_jsonb' OR tp.source_body ~* 'from\s+public\.cars\y')
      THEN 'FAIL_MINIMUM_PRICE_OR_BASE_CAR_LEAK'
    WHEN tp.function_name = 'get_public_cars' AND EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(COALESCE(tp.proacl, pg_catalog.acldefault('f', tp.proowner))) AS acl
      WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
    )
      THEN 'FAIL_UNSAFE_PUBLIC_EXECUTE'
    WHEN tp.function_name IN ('is_active_admin', 'current_dealer_id', 'is_approved_dealer', 'enforce_buyer_inquiries_column_governance', 'enforce_vehicle_engagement_ownership', 'enforce_negotiation_child_integrity') AND EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(COALESCE(tp.proacl, pg_catalog.acldefault('f', tp.proowner))) AS acl
      LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
      WHERE acl.grantee = 0 OR r.rolname = 'anon'
    )
      THEN 'FAIL_OVERBROAD_EXECUTE_PERMISSION'
    ELSE 'PASS'
  END AS security_status,
  tp.function_definition
FROM target_procs tp
ORDER BY tp.function_name, tp.identity_arguments, tp.oid;

-- F2. Routine privileges from information_schema (cross-check against pg_proc ACL)
SELECT
  'F2_ROUTINE_EXECUTE_GRANTS' AS section,
  rp.routine_name,
  rp.specific_name,
  rp.grantee,
  rp.privilege_type
FROM information_schema.routine_privileges rp
WHERE rp.routine_schema = 'public'
  AND rp.routine_name IN (
    'get_public_cars',
    'is_active_admin',
    'current_dealer_id',
    'is_approved_dealer',
    'is_car_published',
    'enforce_buyer_inquiries_column_governance',
    'enforce_cars_column_governance',
    'enforce_vehicle_engagement_ownership',
    'enforce_negotiation_child_integrity'
  )
ORDER BY rp.routine_name, rp.specific_name, rp.grantee;

-- F3. Existing Triggers on audited & engagement tables
SELECT
  'F3_EXISTING_TRIGGERS' AS section,
  cl.relname AS table_name,
  tg.tgname AS trigger_name,
  tg.tgenabled AS enabled_mode,
  p.oid AS trigger_function_oid,
  p.proname AS trigger_function,
  pg_catalog.pg_get_function_identity_arguments(p.oid) AS trigger_fn_args,
  p.prosecdef AS fn_security_definer,
  p.proconfig AS fn_config,
  pg_catalog.pg_get_triggerdef(tg.oid, true) AS trigger_definition
FROM pg_catalog.pg_trigger tg
JOIN pg_catalog.pg_class cl ON cl.oid = tg.tgrelid
JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
JOIN pg_catalog.pg_proc p ON p.oid = tg.tgfoid
WHERE n.nspname = 'public'
  AND NOT tg.tgisinternal
  AND cl.relname IN (
    'cars',
    'dealers',
    'dealer_accounts',
    'admin_users',
    'buyer_inquiries',
    'phone_reveal_events',
    'vehicle_negotiations',
    'vehicle_negotiation_messages',
    'vehicle_negotiation_offers'
  )
ORDER BY cl.relname, tg.tgname;

-- ==============================================================================
-- SECTION G: EXISTING OBJECT CONFLICTS & DEEP STRUCTURAL/SECURITY COMPATIBILITY
-- Inspects migration-created objects and, for any pre-existing engagement table,
-- audits columns, exact types, nullability, PK/FK/composite ownership/UNIQUE/CHECK
-- constraints, indexes, triggers, RLS, FORCE RLS, policies, and privileges.
-- ==============================================================================

-- G1. Overview of migration-created objects vs pre-existing live database objects
WITH base_types AS (
  SELECT
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'cars' AND a.attname = 'id') AS car_id_type,
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'cars' AND a.attname = 'dealer_id') AS car_dealer_id_type,
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'buyer_inquiries' AND a.attname = 'id') AS inquiry_id_type,
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'cars' AND a.attname = 'price') AS price_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
  WHERE n.nspname = 'public'
    AND NOT a.attisdropped
    AND cl.relname IN ('cars', 'buyer_inquiries')
    AND a.attname IN ('id', 'dealer_id', 'price')
),
migration_objects AS (
  SELECT * FROM (VALUES
    ( 1, 'phone_reveal_events', 'table'),
    ( 2, 'vehicle_negotiations', 'table'),
    ( 3, 'vehicle_negotiation_messages', 'table'),
    ( 4, 'vehicle_negotiation_offers', 'table'),
    ( 5, 'cars.minimum_price', 'column'),
    ( 6, 'vehicle_negotiations.messages_json', 'legacy_column_to_retire'),
    ( 7, 'cars.uq_cars_id_dealer_id', 'constraint'),
    ( 8, 'cars.chk_cars_minimum_price_bounds', 'constraint'),
    ( 9, 'cars.chk_cars_minimum_price_non_negative', 'legacy_constraint'),
    (10, 'buyer_inquiries.chk_buyer_inquiries_routing_mode', 'constraint'),
    (11, 'enforce_vehicle_engagement_ownership', 'function'),
    (12, 'enforce_negotiation_child_integrity', 'function')
  ) AS t(sort_order, target_name, target_kind)
)
SELECT
  'G1_MIGRATION_OBJECT_CONFLICT_CHECK' AS section,
  mo.target_name,
  mo.target_kind,
  CASE
    WHEN mo.target_kind = 'table' THEN (pg_catalog.to_regclass('public.' || mo.target_name) IS NOT NULL)
    WHEN mo.target_kind IN ('column', 'legacy_column_to_retire') THEN EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public'
        AND (c.table_name || '.' || c.column_name) = mo.target_name
    )
    WHEN mo.target_kind IN ('constraint', 'legacy_constraint') THEN EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint con
      JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
      WHERE n.nspname = 'public'
        AND (cl.relname || '.' || con.conname) = mo.target_name
    )
    WHEN mo.target_kind = 'function' THEN EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname = mo.target_name
    )
    ELSE false
  END AS already_exists,
  CASE
    WHEN mo.target_kind = 'table' AND pg_catalog.to_regclass('public.' || mo.target_name) IS NULL
      THEN 'NOT_PRESENT_READY_FOR_CREATION'
    WHEN mo.target_kind = 'table' AND EXISTS (
      SELECT 1
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
      CROSS JOIN base_types bt
      WHERE n.nspname = 'public' AND cl.relname = mo.target_name AND NOT a.attisdropped
        AND (
          (a.attname = 'car_id' AND pg_catalog.format_type(a.atttypid, a.atttypmod) <> bt.car_id_type)
          OR (a.attname = 'dealer_id' AND pg_catalog.format_type(a.atttypid, a.atttypmod) <> bt.car_dealer_id_type)
          OR (mo.target_name = 'vehicle_negotiations' AND a.attname = 'inquiry_id' AND pg_catalog.format_type(a.atttypid, a.atttypmod) <> bt.inquiry_id_type)
        )
    )
      THEN 'CONFLICT_IDENTIFIER_TYPE_MISMATCH'
    WHEN mo.target_kind = 'table'
      THEN 'EXISTS_AUDIT_REQUIRED_IN_G2_G3_G4'
    WHEN mo.target_kind = 'column'
         AND EXISTS (
           SELECT 1 FROM information_schema.columns c
           WHERE c.table_schema = 'public' AND (c.table_name || '.' || c.column_name) = mo.target_name
         )
      THEN 'EXISTS_REVIEW_COLUMN_AND_DATA'
    WHEN mo.target_kind = 'legacy_column_to_retire'
         AND EXISTS (
           SELECT 1 FROM information_schema.columns c
           WHERE c.table_schema = 'public' AND (c.table_name || '.' || c.column_name) = mo.target_name
         )
      THEN 'EXISTS_WILL_MIGRATE_TO_MESSAGES_TABLE'
    WHEN mo.target_kind IN ('constraint', 'legacy_constraint')
         AND EXISTS (
           SELECT 1
           FROM pg_catalog.pg_constraint con
           JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
           JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
           WHERE n.nspname = 'public' AND (cl.relname || '.' || con.conname) = mo.target_name
         )
      THEN 'EXISTS_WILL_RECONCILE_OR_REPLACE'
    WHEN mo.target_kind = 'function'
         AND EXISTS (
           SELECT 1 FROM pg_catalog.pg_proc p
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname = mo.target_name
         )
      THEN 'EXISTS_WILL_REPLACE'
    ELSE 'NOT_PRESENT_NO_CONFLICT'
  END AS conflict_assessment
FROM migration_objects mo
ORDER BY mo.sort_order;

-- G2. Pre-existing engagement tables: required columns, exact format_type, and nullability
-- Returns 0 rows cleanly when none of the 4 engagement tables pre-exist.
WITH base_types AS (
  SELECT
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'cars' AND a.attname = 'id') AS car_id_type,
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'cars' AND a.attname = 'dealer_id') AS car_dealer_id_type,
    MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'buyer_inquiries' AND a.attname = 'id') AS inquiry_id_type,
    CASE
      WHEN MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'cars' AND a.attname = 'price') IN ('bigint', 'integer')
        OR MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'cars' AND a.attname = 'price') LIKE 'numeric%'
      THEN MAX(pg_catalog.format_type(a.atttypid, a.atttypmod)) FILTER (WHERE cl.relname = 'cars' AND a.attname = 'price')
      ELSE 'bigint'
    END AS monetary_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
  WHERE n.nspname = 'public'
    AND NOT a.attisdropped
    AND cl.relname IN ('cars', 'buyer_inquiries')
    AND a.attname IN ('id', 'dealer_id', 'price')
),
expected_columns AS (
  SELECT
    t.table_name,
    t.column_name,
    CASE t.type_key
      WHEN 'car_id' THEN bt.car_id_type
      WHEN 'dealer_id' THEN bt.car_dealer_id_type
      WHEN 'inquiry_id' THEN bt.inquiry_id_type
      WHEN 'monetary' THEN bt.monetary_type
      ELSE t.type_key
    END AS expected_type,
    t.expected_not_null
  FROM base_types bt
  CROSS JOIN (VALUES
    -- phone_reveal_events
    ('phone_reveal_events', 'id', 'uuid', true),
    ('phone_reveal_events', 'car_id', 'car_id', true),
    ('phone_reveal_events', 'dealer_id', 'dealer_id', true),
    ('phone_reveal_events', 'channel', 'text', true),
    ('phone_reveal_events', 'event_kind', 'text', true),
    ('phone_reveal_events', 'delivery_status', 'text', true),
    ('phone_reveal_events', 'viewer_user_id', 'uuid', false),
    ('phone_reveal_events', 'session_fingerprint', 'text', false),
    ('phone_reveal_events', 'ip_hash', 'text', false),
    ('phone_reveal_events', 'user_agent', 'text', false),
    ('phone_reveal_events', 'created_at', 'timestamp with time zone', true),
    -- vehicle_negotiations
    ('vehicle_negotiations', 'id', 'uuid', true),
    ('vehicle_negotiations', 'car_id', 'car_id', true),
    ('vehicle_negotiations', 'dealer_id', 'dealer_id', true),
    ('vehicle_negotiations', 'inquiry_id', 'inquiry_id', false),
    ('vehicle_negotiations', 'buyer_name', 'text', true),
    ('vehicle_negotiations', 'buyer_email', 'text', true),
    ('vehicle_negotiations', 'buyer_phone', 'text', false),
    ('vehicle_negotiations', 'asking_price', 'monetary', true),
    ('vehicle_negotiations', 'latest_offer_amount', 'monetary', false),
    ('vehicle_negotiations', 'dealer_counter_amount', 'monetary', false),
    ('vehicle_negotiations', 'agreed_price', 'monetary', false),
    ('vehicle_negotiations', 'status', 'text', true),
    ('vehicle_negotiations', 'session_secret_hash', 'text', true),
    ('vehicle_negotiations', 'ai_summary', 'text', false),
    ('vehicle_negotiations', 'dealer_decision_note', 'text', false),
    ('vehicle_negotiations', 'decided_by_user_id', 'uuid', false),
    ('vehicle_negotiations', 'decided_at', 'timestamp with time zone', false),
    ('vehicle_negotiations', 'created_at', 'timestamp with time zone', true),
    ('vehicle_negotiations', 'updated_at', 'timestamp with time zone', true),
    -- vehicle_negotiation_messages
    ('vehicle_negotiation_messages', 'id', 'uuid', true),
    ('vehicle_negotiation_messages', 'negotiation_id', 'uuid', true),
    ('vehicle_negotiation_messages', 'car_id', 'car_id', true),
    ('vehicle_negotiation_messages', 'dealer_id', 'dealer_id', true),
    ('vehicle_negotiation_messages', 'sender_type', 'text', true),
    ('vehicle_negotiation_messages', 'sender_user_id', 'uuid', false),
    ('vehicle_negotiation_messages', 'message_text', 'text', true),
    ('vehicle_negotiation_messages', 'offer_amount', 'monetary', false),
    ('vehicle_negotiation_messages', 'created_at', 'timestamp with time zone', true),
    -- vehicle_negotiation_offers
    ('vehicle_negotiation_offers', 'id', 'uuid', true),
    ('vehicle_negotiation_offers', 'negotiation_id', 'uuid', true),
    ('vehicle_negotiation_offers', 'car_id', 'car_id', true),
    ('vehicle_negotiation_offers', 'dealer_id', 'dealer_id', true),
    ('vehicle_negotiation_offers', 'source_message_id', 'uuid', false),
    ('vehicle_negotiation_offers', 'actor_type', 'text', true),
    ('vehicle_negotiation_offers', 'actor_user_id', 'uuid', false),
    ('vehicle_negotiation_offers', 'offer_type', 'text', true),
    ('vehicle_negotiation_offers', 'amount', 'monetary', false),
    ('vehicle_negotiation_offers', 'status', 'text', true),
    ('vehicle_negotiation_offers', 'note', 'text', false),
    ('vehicle_negotiation_offers', 'created_at', 'timestamp with time zone', true),
    ('vehicle_negotiation_offers', 'resolved_at', 'timestamp with time zone', false)
  ) AS t(table_name, column_name, type_key, expected_not_null)
  WHERE pg_catalog.to_regclass('public.' || t.table_name) IS NOT NULL
),
actual_columns AS (
  SELECT
    cl.relname AS table_name,
    a.attname AS column_name,
    pg_catalog.format_type(a.atttypid, a.atttypmod) AS actual_type,
    a.attnotnull AS actual_not_null
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
  WHERE n.nspname = 'public'
    AND cl.relkind = 'r'
    AND a.attnum > 0
    AND NOT a.attisdropped
    AND cl.relname IN ('phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
)
SELECT
  'G2_EXISTING_ENGAGEMENT_TABLE_COLUMNS' AS section,
  ec.table_name,
  ec.column_name,
  ec.expected_type,
  ac.actual_type,
  ec.expected_not_null,
  ac.actual_not_null,
  CASE
    WHEN ac.column_name IS NULL
      AND ec.table_name = 'phone_reveal_events'
      AND ec.column_name IN ('event_kind', 'delivery_status')
      THEN 'REVIEW_UPGRADEABLE_BY_MIGRATION'
    WHEN ac.column_name IS NULL THEN 'FAIL_MISSING_COLUMN'
    WHEN ac.actual_type <> ec.expected_type THEN 'FAIL_TYPE_MISMATCH'
    WHEN ec.expected_not_null AND NOT ac.actual_not_null THEN 'FAIL_NULLABILITY_TOO_PERMISSIVE'
    WHEN NOT ec.expected_not_null AND ac.actual_not_null THEN 'REVIEW_UNEXPECTED_NOT_NULL'
    ELSE 'PASS'
  END AS compatibility_status
FROM expected_columns ec
LEFT JOIN actual_columns ac
  ON ac.table_name = ec.table_name
 AND ac.column_name = ec.column_name
UNION ALL
SELECT
  'G2_EXISTING_ENGAGEMENT_TABLE_COLUMNS' AS section,
  ac.table_name,
  ac.column_name,
  '<RETIRE_LEGACY_JSONB>'::TEXT AS expected_type,
  ac.actual_type,
  false AS expected_not_null,
  ac.actual_not_null,
  'REVIEW_LEGACY_BLOB_TO_BE_MIGRATED'::TEXT AS compatibility_status
FROM actual_columns ac
WHERE ac.table_name = 'vehicle_negotiations'
  AND ac.column_name = 'messages_json'
ORDER BY table_name, column_name;

-- G3. Pre-existing engagement tables & cars composite key: PK, UNIQUE, FKs, CHECKs, Indexes, Triggers
WITH existing_tables AS (
  SELECT cl.oid AS relid, cl.relname AS table_name
  FROM pg_catalog.pg_class cl
  JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
  WHERE n.nspname = 'public'
    AND cl.relkind = 'r'
    AND cl.relname IN (
      'cars',
      'phone_reveal_events',
      'vehicle_negotiations',
      'vehicle_negotiation_messages',
      'vehicle_negotiation_offers'
    )
),
con_details AS (
  SELECT
    et.table_name,
    con.conname,
    con.contype,
    pg_catalog.pg_get_constraintdef(con.oid) AS condef,
    con.confrelid,
    (
      SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
      FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
      JOIN pg_catalog.pg_attribute att ON att.attrelid = et.relid AND att.attnum = ord.attnum
    ) AS local_cols,
    (
      SELECT pg_catalog.array_agg(fatt.attname::TEXT ORDER BY ord.pos)
      FROM pg_catalog.unnest(con.confkey) WITH ORDINALITY AS ord(attnum, pos)
      JOIN pg_catalog.pg_attribute fatt ON fatt.attrelid = con.confrelid AND fatt.attnum = ord.attnum
    ) AS foreign_cols
  FROM existing_tables et
  JOIN pg_catalog.pg_constraint con ON con.conrelid = et.relid
),
idx_details AS (
  SELECT
    et.table_name,
    ix.indexrelid,
    ic.relname AS index_name,
    (
      SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
      FROM pg_catalog.unnest(ix.indkey::SMALLINT[]) WITH ORDINALITY AS ord(attnum, pos)
      LEFT JOIN pg_catalog.pg_attribute att ON att.attrelid = et.relid AND att.attnum = ord.attnum
    ) AS indexed_cols
  FROM existing_tables et
  JOIN pg_catalog.pg_index ix ON ix.indrelid = et.relid AND ix.indisvalid
  JOIN pg_catalog.pg_class ic ON ic.oid = ix.indexrelid
),
requirement_matrix AS (
  SELECT * FROM (VALUES
    ('cars', 'PK_OR_UNIQUE_ID', 'UNIQUE/PK on cars(id)'),
    ('cars', 'UNIQUE_ID_DEALER_ID', 'UNIQUE/PK on cars(id, dealer_id)'),
    ('phone_reveal_events', 'PK_ID', 'PRIMARY KEY (id)'),
    ('phone_reveal_events', 'FK_COMPOSITE_CAR_OWNER', 'FOREIGN KEY (car_id, dealer_id) REFERENCES public.cars(id, dealer_id)'),
    ('phone_reveal_events', 'CHECK_CONSTRAINTS', 'CHECK constraints on channel, event_kind, delivery_status'),
    ('phone_reveal_events', 'INDEX_CAR_AND_DEALER', 'Indexes on (car_id, ...) and (dealer_id, ...)'),
    ('phone_reveal_events', 'TRIGGER_OWNERSHIP', 'Trigger invoking enforce_vehicle_engagement_ownership'),
    ('vehicle_negotiations', 'PK_ID', 'PRIMARY KEY (id)'),
    ('vehicle_negotiations', 'FK_COMPOSITE_CAR_OWNER', 'FOREIGN KEY (car_id, dealer_id) REFERENCES public.cars(id, dealer_id)'),
    ('vehicle_negotiations', 'FK_INQUIRY', 'FOREIGN KEY (inquiry_id) REFERENCES public.buyer_inquiries(id)'),
    ('vehicle_negotiations', 'CHECK_CONSTRAINTS', 'CHECK constraints on prices and negotiation status'),
    ('vehicle_negotiations', 'INDEX_DEALER_CAR_INQUIRY', 'Indexes on (dealer_id, ...), (car_id, ...), and (inquiry_id)'),
    ('vehicle_negotiations', 'TRIGGER_OWNERSHIP', 'Trigger invoking enforce_vehicle_engagement_ownership'),
    ('vehicle_negotiation_messages', 'PK_ID', 'PRIMARY KEY (id)'),
    ('vehicle_negotiation_messages', 'FK_PARENT_NEGOTIATION', 'FOREIGN KEY (negotiation_id) REFERENCES public.vehicle_negotiations(id)'),
    ('vehicle_negotiation_messages', 'FK_COMPOSITE_CAR_OWNER', 'FOREIGN KEY (car_id, dealer_id) REFERENCES public.cars(id, dealer_id)'),
    ('vehicle_negotiation_messages', 'CHECK_CONSTRAINTS', 'CHECK constraints on sender_type, message_text, offer_amount'),
    ('vehicle_negotiation_messages', 'INDEX_NEG_AND_DEALER', 'Indexes on (negotiation_id, ...) and (dealer_id, ...)'),
    ('vehicle_negotiation_messages', 'TRIGGER_CHILD_INTEGRITY', 'Trigger invoking enforce_negotiation_child_integrity'),
    ('vehicle_negotiation_offers', 'PK_ID', 'PRIMARY KEY (id)'),
    ('vehicle_negotiation_offers', 'FK_PARENT_NEGOTIATION', 'FOREIGN KEY (negotiation_id) REFERENCES public.vehicle_negotiations(id)'),
    ('vehicle_negotiation_offers', 'FK_COMPOSITE_CAR_OWNER', 'FOREIGN KEY (car_id, dealer_id) REFERENCES public.cars(id, dealer_id)'),
    ('vehicle_negotiation_offers', 'CHECK_NO_AI_ACTOR', 'CHECK excluding ai from actor_type plus offer_type/status/amount checks'),
    ('vehicle_negotiation_offers', 'INDEX_NEG_AND_DEALER', 'Indexes on (negotiation_id, ...) and (dealer_id, ...)'),
    ('vehicle_negotiation_offers', 'TRIGGER_CHILD_INTEGRITY', 'Trigger invoking enforce_negotiation_child_integrity')
  ) AS req(table_name, requirement_code, requirement_desc)
)
SELECT
  'G3_EXISTING_ENGAGEMENT_CONSTRAINTS_AND_INDEXES' AS section,
  rm.table_name,
  rm.requirement_code,
  rm.requirement_desc,
  CASE
    WHEN rm.table_name = 'cars' AND rm.requirement_code = 'PK_OR_UNIQUE_ID' THEN
      CASE
        WHEN EXISTS (SELECT 1 FROM con_details cd WHERE cd.table_name = 'cars' AND cd.contype IN ('p', 'u') AND cd.local_cols = ARRAY['id']::TEXT[])
          THEN 'PASS'
        ELSE 'FAIL'
      END
    WHEN rm.table_name = 'cars' AND rm.requirement_code = 'UNIQUE_ID_DEALER_ID' THEN
      CASE
        WHEN EXISTS (SELECT 1 FROM con_details cd WHERE cd.table_name = 'cars' AND cd.contype IN ('p', 'u') AND cd.local_cols = ARRAY['id', 'dealer_id']::TEXT[])
          THEN 'PASS'
        ELSE 'REVIEW_WILL_BE_ADDED_BY_MIGRATION'
      END
    WHEN rm.requirement_code = 'PK_ID' THEN
      CASE
        WHEN EXISTS (SELECT 1 FROM con_details cd WHERE cd.table_name = rm.table_name AND cd.contype = 'p' AND cd.local_cols = ARRAY['id']::TEXT[])
          THEN 'PASS'
        ELSE 'FAIL_MISSING_PK'
      END
    WHEN rm.requirement_code = 'FK_COMPOSITE_CAR_OWNER' THEN
      CASE
        WHEN EXISTS (
          SELECT 1 FROM con_details cd
          WHERE cd.table_name = rm.table_name
            AND cd.contype = 'f'
            AND cd.confrelid = pg_catalog.to_regclass('public.cars')
            AND cd.local_cols = ARRAY['car_id', 'dealer_id']::TEXT[]
            AND cd.foreign_cols = ARRAY['id', 'dealer_id']::TEXT[]
        ) THEN 'PASS'
        ELSE 'FAIL_MISSING_COMPOSITE_OWNERSHIP_FK'
      END
    WHEN rm.requirement_code = 'FK_INQUIRY' THEN
      CASE
        WHEN EXISTS (
          SELECT 1 FROM con_details cd
          WHERE cd.table_name = 'vehicle_negotiations'
            AND cd.contype = 'f'
            AND cd.confrelid = pg_catalog.to_regclass('public.buyer_inquiries')
            AND cd.local_cols = ARRAY['inquiry_id']::TEXT[]
            AND cd.foreign_cols = ARRAY['id']::TEXT[]
        ) THEN 'PASS'
        ELSE 'FAIL_MISSING_INQUIRY_FK'
      END
    WHEN rm.requirement_code = 'FK_PARENT_NEGOTIATION' THEN
      CASE
        WHEN EXISTS (
          SELECT 1 FROM con_details cd
          WHERE cd.table_name = rm.table_name
            AND cd.contype = 'f'
            AND cd.confrelid = pg_catalog.to_regclass('public.vehicle_negotiations')
            AND cd.local_cols = ARRAY['negotiation_id']::TEXT[]
            AND cd.foreign_cols = ARRAY['id']::TEXT[]
        ) THEN 'PASS'
        ELSE 'FAIL_MISSING_NEGOTIATION_FK'
      END
    WHEN rm.table_name = 'phone_reveal_events' AND rm.requirement_code = 'CHECK_CONSTRAINTS' THEN
      CASE
        WHEN EXISTS (SELECT 1 FROM con_details cd WHERE cd.table_name = 'phone_reveal_events' AND cd.contype = 'c' AND cd.condef ~* 'channel')
         AND EXISTS (SELECT 1 FROM con_details cd WHERE cd.table_name = 'phone_reveal_events' AND cd.contype = 'c' AND cd.condef ~* 'event_kind')
         AND EXISTS (SELECT 1 FROM con_details cd WHERE cd.table_name = 'phone_reveal_events' AND cd.contype = 'c' AND cd.condef ~* 'delivery_status')
          THEN 'PASS'
        ELSE 'FAIL_MISSING_CHECK_CONSTRAINT'
      END
    WHEN rm.table_name = 'vehicle_negotiations' AND rm.requirement_code = 'CHECK_CONSTRAINTS' THEN
      CASE
        WHEN EXISTS (SELECT 1 FROM con_details cd WHERE cd.table_name = 'vehicle_negotiations' AND cd.contype = 'c' AND cd.condef ~* 'asking_price')
         AND EXISTS (SELECT 1 FROM con_details cd WHERE cd.table_name = 'vehicle_negotiations' AND cd.contype = 'c' AND cd.condef ~* 'status')
          THEN 'PASS'
        ELSE 'FAIL_MISSING_CHECK_CONSTRAINT'
      END
    WHEN rm.table_name = 'vehicle_negotiation_messages' AND rm.requirement_code = 'CHECK_CONSTRAINTS' THEN
      CASE
        WHEN EXISTS (SELECT 1 FROM con_details cd WHERE cd.table_name = 'vehicle_negotiation_messages' AND cd.contype = 'c' AND cd.condef ~* 'sender_type')
         AND EXISTS (SELECT 1 FROM con_details cd WHERE cd.table_name = 'vehicle_negotiation_messages' AND cd.contype = 'c' AND cd.condef ~* 'message_text')
          THEN 'PASS'
        ELSE 'FAIL_MISSING_CHECK_CONSTRAINT'
      END
    WHEN rm.table_name = 'vehicle_negotiation_offers' AND rm.requirement_code = 'CHECK_NO_AI_ACTOR' THEN
      CASE
        WHEN EXISTS (
          SELECT 1 FROM con_details cd
          WHERE cd.table_name = 'vehicle_negotiation_offers'
            AND cd.contype = 'c'
            AND cd.condef ~* 'actor_type'
            AND cd.condef !~* '''ai'''
        ) AND EXISTS (
          SELECT 1 FROM con_details cd
          WHERE cd.table_name = 'vehicle_negotiation_offers' AND cd.contype = 'c' AND cd.condef ~* 'offer_type'
        ) AND EXISTS (
          SELECT 1 FROM con_details cd
          WHERE cd.table_name = 'vehicle_negotiation_offers' AND cd.contype = 'c' AND cd.condef ~* 'status'
        ) THEN 'PASS'
        ELSE 'FAIL_MISSING_OR_UNSAFE_ACTOR_CHECK'
      END
    WHEN rm.table_name = 'phone_reveal_events' AND rm.requirement_code = 'INDEX_CAR_AND_DEALER' THEN
      CASE
        WHEN EXISTS (SELECT 1 FROM idx_details idxd WHERE idxd.table_name = 'phone_reveal_events' AND idxd.indexed_cols[1] = 'car_id')
         AND EXISTS (SELECT 1 FROM idx_details idxd WHERE idxd.table_name = 'phone_reveal_events' AND idxd.indexed_cols[1] = 'dealer_id')
          THEN 'PASS'
        ELSE 'REVIEW_MISSING_INDEX'
      END
    WHEN rm.table_name = 'vehicle_negotiations' AND rm.requirement_code = 'INDEX_DEALER_CAR_INQUIRY' THEN
      CASE
        WHEN EXISTS (SELECT 1 FROM idx_details idxd WHERE idxd.table_name = 'vehicle_negotiations' AND idxd.indexed_cols[1] = 'dealer_id')
         AND EXISTS (SELECT 1 FROM idx_details idxd WHERE idxd.table_name = 'vehicle_negotiations' AND idxd.indexed_cols[1] = 'car_id')
         AND EXISTS (SELECT 1 FROM idx_details idxd WHERE idxd.table_name = 'vehicle_negotiations' AND idxd.indexed_cols[1] = 'inquiry_id')
          THEN 'PASS'
        ELSE 'REVIEW_MISSING_INDEX'
      END
    WHEN rm.table_name IN ('vehicle_negotiation_messages', 'vehicle_negotiation_offers') AND rm.requirement_code = 'INDEX_NEG_AND_DEALER' THEN
      CASE
        WHEN EXISTS (SELECT 1 FROM idx_details idxd WHERE idxd.table_name = rm.table_name AND idxd.indexed_cols[1] = 'negotiation_id')
         AND EXISTS (SELECT 1 FROM idx_details idxd WHERE idxd.table_name = rm.table_name AND idxd.indexed_cols[1] = 'dealer_id')
          THEN 'PASS'
        ELSE 'REVIEW_MISSING_INDEX'
      END
    WHEN rm.requirement_code = 'TRIGGER_OWNERSHIP' THEN
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM pg_catalog.pg_trigger tg
          JOIN existing_tables et ON et.relid = tg.tgrelid
          JOIN pg_catalog.pg_proc p ON p.oid = tg.tgfoid
          WHERE et.table_name = rm.table_name
            AND NOT tg.tgisinternal
            AND tg.tgenabled <> 'D'
            AND p.proname = 'enforce_vehicle_engagement_ownership'
        ) THEN 'PASS'
        ELSE 'FAIL_MISSING_OWNERSHIP_TRIGGER'
      END
    WHEN rm.requirement_code = 'TRIGGER_CHILD_INTEGRITY' THEN
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM pg_catalog.pg_trigger tg
          JOIN existing_tables et ON et.relid = tg.tgrelid
          JOIN pg_catalog.pg_proc p ON p.oid = tg.tgfoid
          WHERE et.table_name = rm.table_name
            AND NOT tg.tgisinternal
            AND tg.tgenabled <> 'D'
            AND p.proname = 'enforce_negotiation_child_integrity'
        ) THEN 'PASS'
        ELSE 'FAIL_MISSING_CHILD_INTEGRITY_TRIGGER'
      END
    ELSE 'REVIEW'
  END AS status
FROM requirement_matrix rm
JOIN existing_tables et ON et.table_name = rm.table_name
ORDER BY rm.table_name, rm.requirement_code;

-- G4. Pre-existing engagement tables: RLS, FORCE RLS, active policies, and effective grants
SELECT
  'G4_EXISTING_ENGAGEMENT_RLS_POLICIES_AND_GRANTS' AS section,
  cl.relname AS table_name,
  cl.relrowsecurity AS rls_enabled,
  cl.relforcerowsecurity AS rls_forced,
  EXISTS (
    SELECT 1
    FROM pg_catalog.aclexplode(COALESCE(cl.relacl, pg_catalog.acldefault('r', cl.relowner))) AS acl
    LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
    WHERE acl.grantee = 0 OR r.rolname = 'anon'
  ) AS has_public_or_anon_acl,
  EXISTS (
    SELECT 1
    FROM information_schema.role_table_grants g
    WHERE g.table_schema = 'public'
      AND g.table_name = cl.relname
      AND g.grantee = 'authenticated'
      AND g.privilege_type <> 'SELECT'
  ) AS has_authenticated_write_privilege,
  (
    cl.relname = 'vehicle_negotiations'
    AND EXISTS (
      SELECT 1
      FROM information_schema.column_privileges cp
      WHERE cp.table_schema = 'public'
        AND cp.table_name = 'vehicle_negotiations'
        AND cp.grantee = 'authenticated'
        AND cp.column_name = 'session_secret_hash'
    )
  ) AS exposes_session_secret_hash_to_authenticated,
  (
    SELECT COUNT(*)
    FROM pg_catalog.pg_policies pol
    WHERE pol.schemaname = 'public' AND pol.tablename = cl.relname
  ) AS policy_count,
  (
    SELECT COUNT(*)
    FROM pg_catalog.pg_policies pol
    WHERE pol.schemaname = 'public'
      AND pol.tablename = cl.relname
      AND (
        'anon' = ANY(pol.roles)
        OR 'public' = ANY(pol.roles)
        OR pol.cmd <> 'SELECT'
        OR COALESCE(pg_catalog.btrim(pol.qual), '') IN ('true', '(true)')
        OR COALESCE(pg_catalog.btrim(pol.with_check), '') IN ('true', '(true)')
      )
  ) AS unsafe_policy_count,
  CASE
    WHEN NOT cl.relrowsecurity OR NOT cl.relforcerowsecurity THEN 'FAIL_MISSING_RLS_OR_FORCE_RLS'
    WHEN EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(COALESCE(cl.relacl, pg_catalog.acldefault('r', cl.relowner))) AS acl
      LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
      WHERE acl.grantee = 0 OR r.rolname = 'anon'
    ) THEN 'FAIL_PUBLIC_OR_ANON_TABLE_PRIVILEGE'
    WHEN EXISTS (
      SELECT 1
      FROM information_schema.role_table_grants g
      WHERE g.table_schema = 'public'
        AND g.table_name = cl.relname
        AND g.grantee = 'authenticated'
        AND g.privilege_type <> 'SELECT'
    ) THEN 'FAIL_AUTHENTICATED_WRITE_PRIVILEGE'
    WHEN cl.relname = 'vehicle_negotiations'
         AND EXISTS (
           SELECT 1
           FROM information_schema.column_privileges cp
           WHERE cp.table_schema = 'public'
             AND cp.table_name = 'vehicle_negotiations'
             AND cp.grantee = 'authenticated'
             AND cp.column_name = 'session_secret_hash'
         ) THEN 'FAIL_SESSION_SECRET_HASH_EXPOSED'
    WHEN EXISTS (
      SELECT 1
      FROM pg_catalog.pg_policies pol
      WHERE pol.schemaname = 'public'
        AND pol.tablename = cl.relname
        AND (
          'anon' = ANY(pol.roles)
          OR 'public' = ANY(pol.roles)
          OR pol.cmd <> 'SELECT'
          OR COALESCE(pg_catalog.btrim(pol.qual), '') IN ('true', '(true)')
          OR COALESCE(pg_catalog.btrim(pol.with_check), '') IN ('true', '(true)')
        )
    ) THEN 'FAIL_UNSAFE_RLS_POLICY'
    ELSE 'PASS'
  END AS security_compatibility_status
FROM pg_catalog.pg_class cl
JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
WHERE n.nspname = 'public'
  AND cl.relkind = 'r'
  AND cl.relname IN ('phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
ORDER BY cl.relname;

-- ==============================================================================
-- SECTION H: COMPREHENSIVE MIGRATION READINESS SUMMARY
-- Emits one of three conservative verdicts:
--   - 'Safe to proceed to migration review'
--   - 'Requires correction'
--   - 'Cannot be verified'
-- Evaluates: prerequisite tables/views/functions (exact per-OID + overload
-- ambiguity), RLS on all prerequisite tables, FORCE RLS on buyer_inquiries,
-- effective relacl/proacl permissions (PUBLIC/anon/authenticated/service_role),
-- monetary type exactness, data integrity, and Section G compatibility.
-- ==============================================================================
WITH required_prereq_checks AS (
  SELECT
    (
      pg_catalog.to_regclass('public.cars') IS NOT NULL
      AND pg_catalog.to_regclass('public.dealers') IS NOT NULL
      AND pg_catalog.to_regclass('public.dealer_accounts') IS NOT NULL
      AND pg_catalog.to_regclass('public.admin_users') IS NOT NULL
      AND pg_catalog.to_regclass('public.buyer_inquiries') IS NOT NULL
      AND pg_catalog.to_regclass('public.public_cars') IS NOT NULL
      AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'is_active_admin' AND p.pronargs = 0)
      AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'current_dealer_id' AND p.pronargs = 0)
      AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'is_approved_dealer' AND p.pronargs = 0)
      AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'get_public_cars' AND p.pronargs = 0)
    ) AS all_required_prereqs_present,
    (
      (SELECT COUNT(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'is_active_admin') > 1
      OR (SELECT COUNT(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'current_dealer_id') > 1
      OR (SELECT COUNT(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'is_approved_dealer') > 1
      OR (SELECT COUNT(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'get_public_cars') > 1
      OR (SELECT COUNT(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'is_car_published') > 1
      OR (SELECT COUNT(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'enforce_buyer_inquiries_column_governance') > 1
    ) AS has_ambiguous_function_overloads,
    (
      EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc p
        JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN ('is_active_admin', 'current_dealer_id', 'is_approved_dealer', 'get_public_cars', 'is_car_published', 'enforce_buyer_inquiries_column_governance')
          AND p.prosrc IS NULL
      )
      OR (
        pg_catalog.to_regclass('public.public_cars') IS NOT NULL
        AND (
          SELECT pg_catalog.pg_get_viewdef(c.oid, true)
          FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = 'public_cars'
        ) IS NULL
      )
      OR (
        pg_catalog.to_regclass('public.public_dealers') IS NOT NULL
        AND (
          SELECT pg_catalog.pg_get_viewdef(c.oid, true)
          FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = 'public_dealers'
        ) IS NULL
      )
    ) AS has_unreadable_definitions
),
function_security_checks AS (
  SELECT
    CASE
      WHEN EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc p
        JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN ('get_public_cars', 'is_active_admin', 'current_dealer_id', 'is_approved_dealer', 'is_car_published', 'enforce_buyer_inquiries_column_governance')
          AND p.prosrc IS NULL
      ) THEN NULL::BOOLEAN
      ELSE (
        NOT EXISTS (
          SELECT 1
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND p.proname = 'get_public_cars'
            AND (
              p.pronargs <> 0
              OR NOT p.prosecdef
              OR NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) AS cfg WHERE cfg ~* '^search_path=')
              OR p.prosrc ~* 'minimum_price'
              OR pg_catalog.pg_get_function_result(p.oid) ~* 'minimum_price'
              OR p.prosrc ~* 'to_jsonb'
              OR p.prosrc ~* 'from\s+public\.cars\y'
              OR p.prosrc !~* 'public\.public_cars\y'
              OR EXISTS (
                SELECT 1
                FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
                WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
              )
              OR NOT EXISTS (
                SELECT 1
                FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
                JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
                WHERE r.rolname = 'anon' AND acl.privilege_type = 'EXECUTE' AND NOT acl.is_grantable
              )
              OR NOT EXISTS (
                SELECT 1
                FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
                JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
                WHERE r.rolname = 'authenticated' AND acl.privilege_type = 'EXECUTE' AND NOT acl.is_grantable
              )
              OR NOT EXISTS (
                SELECT 1
                FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
                JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
                WHERE r.rolname = 'service_role' AND acl.privilege_type = 'EXECUTE'
              )
            )
        )
        AND EXISTS (
          SELECT 1
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'get_public_cars'
        )
        AND EXISTS (
          SELECT 1
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'is_active_admin'
        )
        AND EXISTS (
          SELECT 1
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'current_dealer_id'
        )
        AND EXISTS (
          SELECT 1
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'is_approved_dealer'
        )
        AND NOT EXISTS (
          SELECT 1
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND p.proname IN ('is_active_admin', 'current_dealer_id', 'is_approved_dealer')
            AND (
              p.pronargs <> 0
              OR NOT p.prosecdef
              OR NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) AS cfg WHERE cfg ~* '^search_path=')
              OR (p.proname = 'is_active_admin' AND (p.prosrc ~* 'jwt_email|user_metadata' OR p.prosrc !~* 'super_admin'))
              OR EXISTS (
                SELECT 1
                FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
                LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
                WHERE acl.grantee = 0 OR r.rolname = 'anon'
              )
            )
        )
        AND NOT EXISTS (
          SELECT 1
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND p.proname = 'is_car_published'
            AND (
              NOT p.prosecdef
              OR NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) AS cfg WHERE cfg ~* '^search_path=')
            )
        )
        AND NOT EXISTS (
          SELECT 1
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND p.proname = 'enforce_buyer_inquiries_column_governance'
            AND (
              NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) AS cfg WHERE cfg ~* '^search_path=')
              OR EXISTS (
                SELECT 1
                FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
                LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
                WHERE acl.grantee = 0 OR r.rolname = 'anon'
              )
            )
        )
      )
    END AS all_functions_hardened
),
core_security_checks AS (
  SELECT
    CASE
      WHEN EXISTS (
        SELECT 1
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind = 'v'
          AND c.relname IN ('public_cars', 'public_dealers')
          AND pg_catalog.pg_get_viewdef(c.oid, true) IS NULL
      ) THEN NULL::BOOLEAN
      ELSE (
        pg_catalog.to_regclass('public.public_cars') IS NOT NULL
        AND COALESCE((
          SELECT pg_catalog.array_to_string(c.reloptions, ',')
          FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = 'public_cars'
        ), '') ILIKE '%security_invoker=true%'
        AND NOT EXISTS (
          SELECT 1 FROM information_schema.columns col
          WHERE col.table_schema = 'public'
            AND col.table_name = 'public_cars'
            AND col.column_name IN ('minimum_price', 'phone', 'email', 'address', 'cac_registration_number')
        )
        AND NOT EXISTS (
          SELECT 1
          FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = 'public_cars'
            AND (
              pg_catalog.pg_get_viewdef(c.oid, true) ~* 'minimum_price|to_jsonb'
              OR EXISTS (
                SELECT 1
                FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS acl
                LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
                WHERE acl.grantee = 0
                   OR (r.rolname IN ('anon', 'authenticated') AND (acl.privilege_type <> 'SELECT' OR acl.is_grantable))
              )
              OR NOT EXISTS (
                SELECT 1
                FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS acl
                JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
                WHERE r.rolname = 'anon' AND acl.privilege_type = 'SELECT'
              )
              OR NOT EXISTS (
                SELECT 1
                FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS acl
                JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
                WHERE r.rolname = 'authenticated' AND acl.privilege_type = 'SELECT'
              )
              OR NOT EXISTS (
                SELECT 1
                FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS acl
                JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
                WHERE r.rolname = 'service_role' AND acl.privilege_type = 'SELECT'
              )
            )
        )
        AND (
          pg_catalog.to_regclass('public.public_dealers') IS NULL
          OR (
            NOT EXISTS (
              SELECT 1 FROM information_schema.columns col
              WHERE col.table_schema = 'public'
                AND col.table_name = 'public_dealers'
                AND col.column_name IN ('phone', 'email', 'address', 'cac_registration_number')
            )
            AND NOT EXISTS (
              SELECT 1
              FROM pg_catalog.pg_class c
              JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname = 'public_dealers'
                AND (
                  pg_catalog.pg_get_viewdef(c.oid, true) ~* '\y(phone|email|address|cac_registration_number)\y|to_jsonb'
                  OR EXISTS (
                    SELECT 1
                    FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS acl
                    LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
                    WHERE acl.grantee = 0
                       OR (r.rolname IN ('anon', 'authenticated') AND (acl.privilege_type <> 'SELECT' OR acl.is_grantable))
                  )
                )
            )
          )
        )
      )
    END AS public_view_isolation_clean,
    (
      (
        SELECT COUNT(*)
        FROM pg_catalog.pg_class cl
        JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public'
          AND cl.relkind = 'r'
          AND cl.relname IN ('cars', 'dealers', 'dealer_accounts', 'admin_users', 'buyer_inquiries')
          AND cl.relrowsecurity = true
      ) = 5
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.pg_class cl
        JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public'
          AND cl.relkind = 'r'
          AND cl.relname = 'buyer_inquiries'
          AND cl.relrowsecurity = true
          AND cl.relforcerowsecurity = true
      )
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_class cl
        JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
        CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(cl.relacl, pg_catalog.acldefault('r', cl.relowner))) AS acl
        LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
        WHERE n.nspname = 'public'
          AND cl.relkind = 'r'
          AND cl.relname IN ('cars', 'buyer_inquiries', 'dealers', 'dealer_accounts', 'admin_users', 'phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
          AND (acl.grantee = 0 OR r.rolname = 'anon')
      )
      AND NOT EXISTS (
        SELECT 1
        FROM information_schema.role_table_grants g
        WHERE g.table_schema = 'public'
          AND g.grantee = 'authenticated'
          AND g.table_name IN ('admin_users', 'dealer_accounts', 'phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
          AND g.privilege_type <> 'SELECT'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM information_schema.column_privileges cp
        WHERE cp.table_schema = 'public'
          AND cp.table_name = 'buyer_inquiries'
          AND cp.grantee = 'authenticated'
          AND cp.privilege_type <> 'SELECT'
          AND cp.column_name NOT IN ('status', 'updated_at')
      )
      AND NOT EXISTS (
        SELECT 1
        FROM information_schema.column_privileges cp
        WHERE cp.table_schema = 'public'
          AND cp.table_name = 'vehicle_negotiations'
          AND cp.grantee = 'authenticated'
          AND cp.column_name = 'session_secret_hash'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_policies pol
        WHERE pol.schemaname = 'public'
          AND pol.tablename IN ('cars', 'buyer_inquiries', 'dealers', 'dealer_accounts', 'admin_users', 'phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
          AND (
            'anon' = ANY(pol.roles)
            OR 'public' = ANY(pol.roles)
            OR COALESCE(pg_catalog.btrim(pol.qual), '') IN ('true', '(true)')
            OR COALESCE(pg_catalog.btrim(pol.with_check), '') IN ('true', '(true)')
          )
      )
    ) AS rls_and_grants_clean
),
identifier_and_monetary_checks AS (
  SELECT
    (
      SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
      WHERE n.nspname = 'public' AND cl.relname = 'cars' AND a.attname = 'price' AND NOT a.attisdropped
    ) AS cars_price_type,
    (
      (
        SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public' AND cl.relname = 'cars' AND a.attname = 'price' AND NOT a.attisdropped
      ) IN ('bigint', 'integer')
      OR (
        SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public' AND cl.relname = 'cars' AND a.attname = 'price' AND NOT a.attisdropped
      ) LIKE 'numeric%'
    ) AS cars_price_type_valid,
    (
      EXISTS (
        SELECT 1
        FROM pg_catalog.pg_constraint con
        JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public' AND cl.relname = 'cars' AND con.contype IN ('p', 'u')
          AND (
            SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
            FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
            JOIN pg_catalog.pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ord.attnum
          ) = ARRAY['id']::TEXT[]
      )
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.pg_constraint con
        JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public' AND cl.relname = 'buyer_inquiries' AND con.contype IN ('p', 'u')
          AND (
            SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
            FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
            JOIN pg_catalog.pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ord.attnum
          ) = ARRAY['id']::TEXT[]
      )
    ) AS parent_keys_present,
    (
      (
        SELECT MAX(pg_catalog.format_type(a.atttypid, a.atttypmod))
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public' AND cl.relname = 'cars' AND a.attname = 'dealer_id' AND NOT a.attisdropped
      ) = (
        SELECT MAX(pg_catalog.format_type(a.atttypid, a.atttypmod))
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public' AND cl.relname = 'dealers' AND a.attname = 'id' AND NOT a.attisdropped
      )
      AND COALESCE(
        (
          SELECT MAX(pg_catalog.format_type(a.atttypid, a.atttypmod))
          FROM pg_catalog.pg_attribute a
          JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
          JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
          WHERE n.nspname = 'public' AND cl.relname = 'dealer_accounts' AND a.attname = 'dealer_id' AND NOT a.attisdropped
        ) = (
          SELECT MAX(pg_catalog.format_type(a.atttypid, a.atttypmod))
          FROM pg_catalog.pg_attribute a
          JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
          JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
          WHERE n.nspname = 'public' AND cl.relname = 'dealers' AND a.attname = 'id' AND NOT a.attisdropped
        ),
        true
      )
      AND COALESCE(
        (
          SELECT MAX(pg_catalog.format_type(a.atttypid, a.atttypmod))
          FROM pg_catalog.pg_attribute a
          JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
          JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
          WHERE n.nspname = 'public' AND cl.relname = 'buyer_inquiries' AND a.attname = 'dealer_id' AND NOT a.attisdropped
        ) = (
          SELECT MAX(pg_catalog.format_type(a.atttypid, a.atttypmod))
          FROM pg_catalog.pg_attribute a
          JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
          JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
          WHERE n.nspname = 'public' AND cl.relname = 'dealers' AND a.attname = 'id' AND NOT a.attisdropped
        ),
        true
      )
    ) AS dealer_fk_types_identical,
    NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_attribute bia
      JOIN pg_catalog.pg_class bicl ON bicl.oid = bia.attrelid
      JOIN pg_catalog.pg_namespace bin ON bin.oid = bicl.relnamespace
      JOIN pg_catalog.pg_attribute ca ON ca.attname = 'id' AND NOT ca.attisdropped
      JOIN pg_catalog.pg_class ccl ON ccl.oid = ca.attrelid
      JOIN pg_catalog.pg_namespace cn ON cn.oid = ccl.relnamespace
      WHERE bin.nspname = 'public' AND bicl.relname = 'buyer_inquiries' AND bia.attname = 'car_id' AND NOT bia.attisdropped
        AND cn.nspname = 'public' AND ccl.relname = 'cars'
        AND pg_catalog.format_type(bia.atttypid, bia.atttypmod) <> pg_catalog.format_type(ca.atttypid, ca.atttypmod)
    ) AS buyer_inquiry_car_id_type_matches
),
existing_engagement_compat AS (
  SELECT
    -- True when none of the 4 migration-created tables exist, OR every pre-existing table passes strict column/key/FK/RLS/FORCE RLS/policy/trigger compatibility
    (
      NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_class cl
        JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public'
          AND cl.relkind = 'r'
          AND cl.relname IN ('phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
          AND (NOT cl.relrowsecurity OR NOT cl.relforcerowsecurity)
      )
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_class cl
        JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public'
          AND cl.relkind = 'r'
          AND cl.relname IN ('phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
          AND NOT EXISTS (
            SELECT 1
            FROM pg_catalog.pg_constraint con
            WHERE con.conrelid = cl.oid AND con.contype = 'p'
              AND (
                SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
                FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
                JOIN pg_catalog.pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ord.attnum
              ) = ARRAY['id']::TEXT[]
          )
      )
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute va
        JOIN pg_catalog.pg_class vcl ON vcl.oid = va.attrelid
        JOIN pg_catalog.pg_namespace vn ON vn.oid = vcl.relnamespace
        JOIN pg_catalog.pg_attribute ca ON ca.attname = 'id' AND NOT ca.attisdropped
        JOIN pg_catalog.pg_class ccl ON ccl.oid = ca.attrelid
        JOIN pg_catalog.pg_namespace cn ON cn.oid = ccl.relnamespace
        WHERE vn.nspname = 'public' AND vcl.relkind = 'r'
          AND vcl.relname IN ('phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
          AND va.attname = 'car_id' AND NOT va.attisdropped
          AND cn.nspname = 'public' AND ccl.relname = 'cars'
          AND pg_catalog.format_type(va.atttypid, va.atttypmod) <> pg_catalog.format_type(ca.atttypid, ca.atttypmod)
      )
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute va
        JOIN pg_catalog.pg_class vcl ON vcl.oid = va.attrelid
        JOIN pg_catalog.pg_namespace vn ON vn.oid = vcl.relnamespace
        JOIN pg_catalog.pg_attribute ca ON ca.attname = 'dealer_id' AND NOT ca.attisdropped
        JOIN pg_catalog.pg_class ccl ON ccl.oid = ca.attrelid
        JOIN pg_catalog.pg_namespace cn ON cn.oid = ccl.relnamespace
        WHERE vn.nspname = 'public' AND vcl.relkind = 'r'
          AND vcl.relname IN ('phone_reveal_events', 'vehicle_negotiations', 'vehicle_negotiation_messages', 'vehicle_negotiation_offers')
          AND va.attname = 'dealer_id' AND NOT va.attisdropped
          AND cn.nspname = 'public' AND ccl.relname = 'cars'
          AND pg_catalog.format_type(va.atttypid, va.atttypmod) <> pg_catalog.format_type(ca.atttypid, ca.atttypmod)
      )
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute va
        JOIN pg_catalog.pg_class vcl ON vcl.oid = va.attrelid
        JOIN pg_catalog.pg_namespace vn ON vn.oid = vcl.relnamespace
        JOIN pg_catalog.pg_attribute bia ON bia.attname = 'id' AND NOT bia.attisdropped
        JOIN pg_catalog.pg_class bicl ON bicl.oid = bia.attrelid
        JOIN pg_catalog.pg_namespace bin ON bin.oid = bicl.relnamespace
        WHERE vn.nspname = 'public' AND vcl.relkind = 'r'
          AND vcl.relname = 'vehicle_negotiations'
          AND va.attname = 'inquiry_id' AND NOT va.attisdropped
          AND bin.nspname = 'public' AND bicl.relname = 'buyer_inquiries'
          AND pg_catalog.format_type(va.atttypid, va.atttypmod) <> pg_catalog.format_type(bia.atttypid, bia.atttypmod)
      )
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public'
          AND cl.relkind = 'r'
          AND NOT a.attisdropped
          AND (
            (cl.relname = 'vehicle_negotiations' AND a.attname IN ('asking_price', 'latest_offer_amount', 'dealer_counter_amount', 'agreed_price'))
            OR (cl.relname = 'vehicle_negotiation_messages' AND a.attname = 'offer_amount')
            OR (cl.relname = 'vehicle_negotiation_offers' AND a.attname = 'amount')
          )
          AND pg_catalog.format_type(a.atttypid, a.atttypmod) NOT IN ('bigint', 'integer')
          AND pg_catalog.format_type(a.atttypid, a.atttypmod) NOT LIKE 'numeric%'
      )
      AND (
        pg_catalog.to_regclass('public.phone_reveal_events') IS NULL
        OR (
          NOT EXISTS (
            SELECT 1
            FROM pg_catalog.unnest(ARRAY['id', 'car_id', 'dealer_id', 'channel', 'created_at']::TEXT[]) AS req(col_name)
            WHERE NOT EXISTS (
              SELECT 1
              FROM pg_catalog.pg_attribute a
              WHERE a.attrelid = pg_catalog.to_regclass('public.phone_reveal_events')
                AND a.attname = req.col_name AND NOT a.attisdropped AND a.attnotnull
            )
          )
          AND EXISTS (
            SELECT 1
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
            WHERE n.nspname = 'public' AND cl.relname = 'phone_reveal_events' AND con.contype = 'f'
              AND con.confrelid = pg_catalog.to_regclass('public.cars')
              AND (
                SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
                FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
                JOIN pg_catalog.pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ord.attnum
              ) = ARRAY['car_id', 'dealer_id']::TEXT[]
          )
          AND EXISTS (
            SELECT 1 FROM pg_catalog.pg_trigger tg
            JOIN pg_catalog.pg_proc p ON p.oid = tg.tgfoid
            WHERE tg.tgrelid = pg_catalog.to_regclass('public.phone_reveal_events')
              AND NOT tg.tgisinternal AND tg.tgenabled <> 'D'
              AND p.proname = 'enforce_vehicle_engagement_ownership'
          )
        )
      )
      AND (
        pg_catalog.to_regclass('public.vehicle_negotiations') IS NULL
        OR (
          NOT EXISTS (
            SELECT 1
            FROM pg_catalog.unnest(ARRAY['id', 'car_id', 'dealer_id', 'buyer_name', 'buyer_email', 'asking_price', 'status', 'session_secret_hash', 'created_at', 'updated_at']::TEXT[]) AS req(col_name)
            WHERE NOT EXISTS (
              SELECT 1
              FROM pg_catalog.pg_attribute a
              WHERE a.attrelid = pg_catalog.to_regclass('public.vehicle_negotiations')
                AND a.attname = req.col_name AND NOT a.attisdropped AND a.attnotnull
            )
          )
          AND EXISTS (
            SELECT 1
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
            WHERE n.nspname = 'public' AND cl.relname = 'vehicle_negotiations' AND con.contype = 'f'
              AND con.confrelid = pg_catalog.to_regclass('public.cars')
              AND (
                SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
                FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
                JOIN pg_catalog.pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ord.attnum
              ) = ARRAY['car_id', 'dealer_id']::TEXT[]
          )
          AND EXISTS (
            SELECT 1
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
            WHERE n.nspname = 'public' AND cl.relname = 'vehicle_negotiations' AND con.contype = 'f'
              AND con.confrelid = pg_catalog.to_regclass('public.buyer_inquiries')
              AND (
                SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
                FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
                JOIN pg_catalog.pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ord.attnum
              ) = ARRAY['inquiry_id']::TEXT[]
          )
          AND EXISTS (
            SELECT 1 FROM pg_catalog.pg_trigger tg
            JOIN pg_catalog.pg_proc p ON p.oid = tg.tgfoid
            WHERE tg.tgrelid = pg_catalog.to_regclass('public.vehicle_negotiations')
              AND NOT tg.tgisinternal AND tg.tgenabled <> 'D'
              AND p.proname = 'enforce_vehicle_engagement_ownership'
          )
        )
      )
      AND (
        pg_catalog.to_regclass('public.vehicle_negotiation_messages') IS NULL
        OR (
          NOT EXISTS (
            SELECT 1
            FROM pg_catalog.unnest(ARRAY['id', 'negotiation_id', 'car_id', 'dealer_id', 'sender_type', 'message_text', 'created_at']::TEXT[]) AS req(col_name)
            WHERE NOT EXISTS (
              SELECT 1
              FROM pg_catalog.pg_attribute a
              WHERE a.attrelid = pg_catalog.to_regclass('public.vehicle_negotiation_messages')
                AND a.attname = req.col_name AND NOT a.attisdropped AND a.attnotnull
            )
          )
          AND EXISTS (
            SELECT 1
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
            WHERE n.nspname = 'public' AND cl.relname = 'vehicle_negotiation_messages' AND con.contype = 'f'
              AND con.confrelid = pg_catalog.to_regclass('public.vehicle_negotiations')
              AND (
                SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
                FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
                JOIN pg_catalog.pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ord.attnum
              ) = ARRAY['negotiation_id']::TEXT[]
          )
          AND EXISTS (
            SELECT 1
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
            WHERE n.nspname = 'public' AND cl.relname = 'vehicle_negotiation_messages' AND con.contype = 'f'
              AND con.confrelid = pg_catalog.to_regclass('public.cars')
              AND (
                SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
                FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
                JOIN pg_catalog.pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ord.attnum
              ) = ARRAY['car_id', 'dealer_id']::TEXT[]
          )
          AND EXISTS (
            SELECT 1 FROM pg_catalog.pg_trigger tg
            JOIN pg_catalog.pg_proc p ON p.oid = tg.tgfoid
            WHERE tg.tgrelid = pg_catalog.to_regclass('public.vehicle_negotiation_messages')
              AND NOT tg.tgisinternal AND tg.tgenabled <> 'D'
              AND p.proname = 'enforce_negotiation_child_integrity'
          )
        )
      )
      AND (
        pg_catalog.to_regclass('public.vehicle_negotiation_offers') IS NULL
        OR (
          NOT EXISTS (
            SELECT 1
            FROM pg_catalog.unnest(ARRAY['id', 'negotiation_id', 'car_id', 'dealer_id', 'actor_type', 'offer_type', 'status', 'created_at']::TEXT[]) AS req(col_name)
            WHERE NOT EXISTS (
              SELECT 1
              FROM pg_catalog.pg_attribute a
              WHERE a.attrelid = pg_catalog.to_regclass('public.vehicle_negotiation_offers')
                AND a.attname = req.col_name AND NOT a.attisdropped AND a.attnotnull
            )
          )
          AND EXISTS (
            SELECT 1
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
            WHERE n.nspname = 'public' AND cl.relname = 'vehicle_negotiation_offers' AND con.contype = 'f'
              AND con.confrelid = pg_catalog.to_regclass('public.vehicle_negotiations')
              AND (
                SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
                FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
                JOIN pg_catalog.pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ord.attnum
              ) = ARRAY['negotiation_id']::TEXT[]
          )
          AND EXISTS (
            SELECT 1
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
            WHERE n.nspname = 'public' AND cl.relname = 'vehicle_negotiation_offers' AND con.contype = 'f'
              AND con.confrelid = pg_catalog.to_regclass('public.cars')
              AND (
                SELECT pg_catalog.array_agg(att.attname::TEXT ORDER BY ord.pos)
                FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ord(attnum, pos)
                JOIN pg_catalog.pg_attribute att ON att.attrelid = cl.oid AND att.attnum = ord.attnum
              ) = ARRAY['car_id', 'dealer_id']::TEXT[]
          )
          AND EXISTS (
            SELECT 1
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
            WHERE n.nspname = 'public' AND cl.relname = 'vehicle_negotiation_offers' AND con.contype = 'c'
              AND pg_catalog.pg_get_constraintdef(con.oid) ~* 'actor_type'
              AND pg_catalog.pg_get_constraintdef(con.oid) !~* '''ai'''
          )
          AND EXISTS (
            SELECT 1 FROM pg_catalog.pg_trigger tg
            JOIN pg_catalog.pg_proc p ON p.oid = tg.tgfoid
            WHERE tg.tgrelid = pg_catalog.to_regclass('public.vehicle_negotiation_offers')
              AND NOT tg.tgisinternal AND tg.tgenabled <> 'D'
              AND p.proname = 'enforce_negotiation_child_integrity'
          )
        )
      )
    ) AS engagement_tables_compatible
),
data_checks AS (
  SELECT
    COUNT(*) FILTER (WHERE c.dealer_id IS NULL OR pg_catalog.btrim(c.dealer_id::TEXT) = '') AS cars_missing_dealer_id,
    COUNT(*) FILTER (
      WHERE c.dealer_id IS NOT NULL
        AND pg_catalog.btrim(c.dealer_id::TEXT) <> ''
        AND NOT EXISTS (SELECT 1 FROM public.dealers d WHERE d.id::TEXT = c.dealer_id::TEXT)
    ) AS cars_orphan_dealer_id,
    COUNT(*) FILTER (
      WHERE (pg_catalog.to_jsonb(c) ->> 'price') IS NULL
         OR NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'), '') IS NULL
         OR pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') !~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$'
         OR pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') ~* 'e[+-]?[0-9]{4,}'
         OR (
           CASE
             WHEN pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$'
              AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') !~* 'e[+-]?[0-9]{4,}'
             THEN (pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'))::NUMERIC < 0
             ELSE true
           END
         )
    ) AS cars_invalid_price
  FROM public.cars c
),
min_price_col_exists AS (
  SELECT
    EXISTS (
      SELECT 1 FROM information_schema.columns col
      WHERE col.table_schema = 'public' AND col.table_name = 'cars' AND col.column_name = 'minimum_price'
    ) AS exists_flag,
    (
      SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_class cl ON cl.oid = a.attrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
      WHERE n.nspname = 'public' AND cl.relname = 'cars' AND a.attname = 'minimum_price' AND NOT a.attisdropped
    ) AS format_type_name
),
min_price_parsed AS (
  SELECT
    ce.exists_flag,
    ce.format_type_name,
    (pg_catalog.to_jsonb(c) ->> 'price') AS price_raw,
    CASE
      WHEN NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'), '') IS NOT NULL
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$'
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price') !~* 'e[+-]?[0-9]{4,}'
      THEN (pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'price'))::NUMERIC
      ELSE NULL
    END AS price_num,
    (pg_catalog.to_jsonb(c) ->> 'minimum_price') AS min_raw,
    CASE
      WHEN NULLIF(pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'minimum_price'), '') IS NOT NULL
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'minimum_price') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$'
       AND pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'minimum_price') !~* 'e[+-]?[0-9]{4,}'
      THEN (pg_catalog.btrim(pg_catalog.to_jsonb(c) ->> 'minimum_price'))::NUMERIC
      ELSE NULL
    END AS min_num
  FROM min_price_col_exists ce
  LEFT JOIN public.cars c ON ce.exists_flag = true
),
min_price_checks AS (
  SELECT
    BOOL_OR(mp.exists_flag) AS min_col_exists,
    BOOL_OR(
      mp.exists_flag
      AND (
        mp.format_type_name IS NULL
        OR NOT (mp.format_type_name IN ('bigint', 'integer') OR mp.format_type_name LIKE 'numeric%')
      )
    ) AS min_col_invalid_monetary_type,
    COUNT(*) FILTER (
      WHERE mp.exists_flag
        AND mp.min_raw IS NOT NULL
        AND (
          mp.min_num IS NULL
          OR mp.min_num < 0
          OR mp.price_raw IS NULL
          OR mp.price_num IS NULL
          OR mp.price_num < 0
          OR mp.min_num > mp.price_num
        )
    ) AS min_price_violations
  FROM min_price_parsed mp
),
inquiry_checks AS (
  SELECT
    COUNT(*) FILTER (
      WHERE bi.car_id IS NOT NULL
        AND bi.dealer_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.cars c
          WHERE c.id::TEXT = bi.car_id::TEXT
            AND c.dealer_id IS NOT NULL
            AND c.dealer_id::TEXT <> bi.dealer_id::TEXT
        )
    ) AS mismatched_inquiry_dealers
  FROM public.buyer_inquiries bi
)
SELECT
  'H_MIGRATION_READINESS' AS section,
  rpc.all_required_prereqs_present,
  rpc.has_ambiguous_function_overloads,
  rpc.has_unreadable_definitions,
  fsc.all_functions_hardened,
  csc.public_view_isolation_clean,
  csc.rls_and_grants_clean,
  imc.cars_price_type,
  imc.cars_price_type_valid,
  imc.parent_keys_present,
  imc.dealer_fk_types_identical,
  imc.buyer_inquiry_car_id_type_matches,
  eec.engagement_tables_compatible,
  dc.cars_missing_dealer_id,
  dc.cars_orphan_dealer_id,
  dc.cars_invalid_price,
  mpc.min_col_exists AS minimum_price_column_present,
  mpc.min_col_invalid_monetary_type AS minimum_price_invalid_monetary_type,
  mpc.min_price_violations,
  ic.mismatched_inquiry_dealers,
  CASE
    WHEN rpc.all_required_prereqs_present IS NOT TRUE
      OR rpc.has_unreadable_definitions IS NOT FALSE
      OR fsc.all_functions_hardened IS NULL
      OR csc.public_view_isolation_clean IS NULL
      OR csc.rls_and_grants_clean IS NULL
      OR imc.cars_price_type_valid IS NULL
      OR imc.dealer_fk_types_identical IS NULL
      OR imc.parent_keys_present IS NULL
      OR imc.buyer_inquiry_car_id_type_matches IS NULL
      OR eec.engagement_tables_compatible IS NULL
      OR dc.cars_missing_dealer_id IS NULL
      THEN 'Cannot be verified'
    WHEN fsc.all_functions_hardened IS NOT TRUE
      OR csc.public_view_isolation_clean IS NOT TRUE
      OR csc.rls_and_grants_clean IS NOT TRUE
      OR imc.cars_price_type_valid IS NOT TRUE
      OR imc.parent_keys_present IS NOT TRUE
      OR imc.dealer_fk_types_identical IS NOT TRUE
      OR imc.buyer_inquiry_car_id_type_matches IS NOT TRUE
      OR eec.engagement_tables_compatible IS NOT TRUE
      OR dc.cars_orphan_dealer_id > 0
      OR dc.cars_missing_dealer_id > 0
      OR dc.cars_invalid_price > 0
      OR mpc.min_col_invalid_monetary_type IS TRUE
      OR mpc.min_price_violations > 0
      OR ic.mismatched_inquiry_dealers > 0
      THEN 'Requires correction'
    WHEN rpc.has_ambiguous_function_overloads IS NOT FALSE
      THEN 'Cannot be verified'
    ELSE 'Safe to proceed to migration review'
  END AS readiness_verdict,
  CASE
    WHEN rpc.all_required_prereqs_present IS NOT TRUE
      THEN 'Missing prerequisite tables, views, or zero-argument helper functions (Section A). Apply prerequisite Phase 2A / 2A.1 migrations first.'
    WHEN rpc.has_unreadable_definitions IS NOT FALSE
      THEN 'One or more view definitions or function source bodies are unreadable to this session; run preflight as a privileged catalog role.'
    WHEN fsc.all_functions_hardened IS NULL
      OR csc.public_view_isolation_clean IS NULL
      OR csc.rls_and_grants_clean IS NULL
      OR imc.cars_price_type_valid IS NULL
      OR imc.dealer_fk_types_identical IS NULL
      OR imc.parent_keys_present IS NULL
      OR imc.buyer_inquiry_car_id_type_matches IS NULL
      OR eec.engagement_tables_compatible IS NULL
      OR dc.cars_missing_dealer_id IS NULL
      THEN 'One or more required catalog or integrity checks returned NULL (unverified).'
    WHEN fsc.all_functions_hardened IS NOT TRUE
      THEN 'One or more security helper or public catalog functions failed per-OID hardening or execute permission checks (Sections A, D4, F1).'
    WHEN csc.public_view_isolation_clean IS NOT TRUE
      THEN 'Public view isolation, security_invoker, or relacl boundary check failed (Sections D1, D4).'
    WHEN csc.rls_and_grants_clean IS NOT TRUE
      THEN 'RLS, FORCE RLS on buyer_inquiries, policy hardening, or role/column privileges failed verification (Section E).'
    WHEN imc.cars_price_type_valid IS NOT TRUE OR mpc.min_col_invalid_monetary_type IS TRUE OR mpc.min_price_violations > 0
      THEN 'Monetary column type (cars.price / cars.minimum_price) is non-exact/floating-point or floor-price rows violate 0 <= minimum_price <= price (Section B3).'
    WHEN imc.parent_keys_present IS NOT TRUE OR imc.dealer_fk_types_identical IS NOT TRUE OR imc.buyer_inquiry_car_id_type_matches IS NOT TRUE
      THEN 'Parent PK/UNIQUE keys or cross-table identifier types are incompatible (Section C2).'
    WHEN eec.engagement_tables_compatible IS NOT TRUE
      THEN 'Pre-existing engagement tables failed structural, PK, FK, actor_type CHECK, trigger, RLS, or FORCE RLS compatibility (Section G).'
    WHEN dc.cars_orphan_dealer_id > 0 OR dc.cars_missing_dealer_id > 0 OR dc.cars_invalid_price > 0
      THEN 'Found unattributed, orphan-dealer, or invalid-price rows in public.cars (Sections B1, B2).'
    WHEN ic.mismatched_inquiry_dealers > 0
      THEN 'Found buyer_inquiries rows whose dealer_id disagrees with cars.dealer_id (Section B5).'
    WHEN rpc.has_ambiguous_function_overloads IS NOT FALSE
      THEN 'Multiple function overloads exist for a required security function; remove duplicate overloads to eliminate resolution ambiguity (Section A).'
    ELSE 'All prerequisite, per-OID function, public view/RPC isolation, RLS/FORCE RLS, relacl/proacl privilege, monetary type, structural compatibility, and data integrity checks passed.'
  END AS readiness_explanation
FROM required_prereq_checks rpc
CROSS JOIN function_security_checks fsc
CROSS JOIN core_security_checks csc
CROSS JOIN identifier_and_monetary_checks imc
CROSS JOIN existing_engagement_compat eec
CROSS JOIN data_checks dc
CROSS JOIN min_price_checks mpc
CROSS JOIN inquiry_checks ic;
