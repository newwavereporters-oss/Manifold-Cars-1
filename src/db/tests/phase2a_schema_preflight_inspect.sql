-- ==============================================================================
-- MANIFOLD — Phase 2A Read-Only Live Schema & Policy Preflight Inspection
-- ==============================================================================
-- Safety:
--   STRICTLY READ-ONLY (SELECT statements only — zero DDL, zero DML, zero side effects).
--   Run in Supabase SQL Editor BEFORE executing corrective migrations to inspect
--   actual live columns, constraints, indexes, policies, and helper functions.
-- ==============================================================================

-- 1. Columns on error-prone and Phase 2A audited tables
SELECT
  c.table_name,
  c.ordinal_position,
  c.column_name,
  c.data_type,
  c.udt_name,
  c.is_nullable,
  c.column_default
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name IN (
    'admin_users',
    'market_data_sources',
    'commission_rules',
    'profiles',
    'dealers',
    'cars',
    'car_media',
    'car_images',
    'vehicle_verifications',
    'vehicle_inspections',
    'viewings',
    'favorites',
    'saved_searches',
    'audit_logs',
    'commission_agreements',
    'dealer_business_profiles',
    'dealer_addresses',
    'dealer_accounts',
    'notifications',
    'buyer_inquiries',
    'car_hunt_requests',
    'sales',
    'commissions',
    'knowledge_base'
  )
ORDER BY c.table_name, c.ordinal_position;

-- 2. Constraints (CHECK, UNIQUE, PRIMARY KEY, FOREIGN KEY) on key tables
SELECT
  cl.relname AS table_name,
  con.conname AS constraint_name,
  CASE con.contype
    WHEN 'c' THEN 'CHECK'
    WHEN 'p' THEN 'PRIMARY KEY'
    WHEN 'u' THEN 'UNIQUE'
    WHEN 'f' THEN 'FOREIGN KEY'
    ELSE con.contype::TEXT
  END AS constraint_type,
  pg_catalog.pg_get_constraintdef(con.oid) AS definition
FROM pg_catalog.pg_constraint con
JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
WHERE n.nspname = 'public'
  AND cl.relname IN (
    'admin_users',
    'market_data_sources',
    'commission_rules',
    'profiles',
    'dealers',
    'cars',
    'car_media',
    'car_images'
  )
ORDER BY cl.relname, con.contype, con.conname;

-- 3. Existing indexes on key tables
SELECT
  i.tablename AS table_name,
  i.indexname AS index_name,
  i.indexdef AS index_definition
FROM pg_catalog.pg_indexes i
WHERE i.schemaname = 'public'
  AND i.tablename IN (
    'admin_users',
    'market_data_sources',
    'commission_rules',
    'dealers',
    'cars'
  )
ORDER BY i.tablename, i.indexname;

-- 4. Current RLS state (enabled / forced) across Phase 2A tables & views
SELECT
  c.relname AS object_name,
  CASE c.relkind
    WHEN 'r' THEN 'table'
    WHEN 'v' THEN 'view'
    ELSE c.relkind::TEXT
  END AS object_type,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'admin_users',
    'market_data_sources',
    'commission_rules',
    'profiles',
    'dealers',
    'public_dealers',
    'cars',
    'car_media',
    'car_images',
    'vehicle_verifications',
    'vehicle_inspections',
    'viewings',
    'favorites',
    'saved_searches',
    'audit_logs',
    'commission_agreements',
    'dealer_business_profiles',
    'dealer_addresses',
    'dealer_accounts',
    'notifications',
    'buyer_inquiries',
    'car_hunt_requests',
    'sales',
    'commissions',
    'knowledge_base'
  )
ORDER BY c.relname;

-- 5. Current RLS policies across public audited tables and storage.objects
SELECT
  p.schemaname,
  p.tablename,
  p.policyname,
  p.permissive,
  p.roles,
  p.cmd,
  p.qual,
  p.with_check
FROM pg_catalog.pg_policies p
WHERE (
  p.schemaname = 'public'
  AND p.tablename IN (
    'admin_users',
    'market_data_sources',
    'commission_rules',
    'profiles',
    'dealers',
    'cars',
    'car_media',
    'car_images',
    'vehicle_verifications',
    'vehicle_inspections',
    'viewings',
    'favorites',
    'saved_searches',
    'audit_logs',
    'commission_agreements',
    'dealer_business_profiles',
    'dealer_addresses',
    'dealer_accounts',
    'notifications',
    'buyer_inquiries',
    'car_hunt_requests',
    'sales',
    'commissions',
    'knowledge_base'
  )
) OR (
  p.schemaname = 'storage'
  AND p.tablename = 'objects'
)
ORDER BY p.schemaname, p.tablename, p.policyname;

-- 6. Helper function signatures, volatility, security definer, and search_path settings
SELECT
  n.nspname AS schema_name,
  p.proname AS function_name,
  pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments,
  p.prosecdef AS security_definer,
  p.provolatile AS volatility,
  p.proconfig AS config_settings
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'is_active_admin',
    'is_admin',
    'current_dealer_id',
    'is_active_dealer',
    'is_approved_dealer',
    'enforce_cars_column_governance',
    'prevent_audit_logs_mutation'
  )
ORDER BY p.proname;

-- 7. Distinct values currently stored in market_data_sources.source_type & trust_level
SELECT source_type::TEXT AS source_type, COUNT(*) AS row_count
FROM public.market_data_sources
GROUP BY source_type::TEXT
ORDER BY source_type::TEXT;

SELECT trust_level::TEXT AS trust_level, COUNT(*) AS row_count
FROM public.market_data_sources
GROUP BY trust_level::TEXT
ORDER BY trust_level::TEXT;

-- 8. Check auth.users UUID availability for lead administrator & any unlinked admin_users rows
SELECT
  u.id AS auth_user_id,
  u.email AS auth_email,
  EXISTS (
    SELECT 1 FROM public.admin_users au WHERE au.user_id = u.id
  ) AS linked_in_admin_users
FROM auth.users u
WHERE pg_catalog.lower(COALESCE(u.email, '')) = 'newwavereporters@gmail.com';

SELECT
  COUNT(*) AS total_admin_rows,
  COUNT(*) FILTER (WHERE user_id IS NULL) AS unlinked_admin_rows
FROM public.admin_users;

-- 9. Exact return type and full definition of public.current_dealer_id() and helper functions
SELECT
  n.nspname AS schema_name,
  p.proname AS function_name,
  pg_catalog.format_type(p.prorettype, NULL) AS return_type,
  p.prosecdef AS security_definer,
  p.proconfig AS config_settings,
  pg_catalog.pg_get_functiondef(p.oid) AS function_definition
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('current_dealer_id', 'is_approved_dealer', 'is_active_dealer', 'is_active_admin')
ORDER BY p.proname;

-- 10. All RLS policies and catalog dependencies referencing current_dealer_id
SELECT
  pol.schemaname,
  pol.tablename,
  pol.policyname,
  pol.cmd,
  pol.qual,
  pol.with_check
FROM pg_catalog.pg_policies pol
WHERE COALESCE(pol.qual, '') ILIKE '%current_dealer_id%'
   OR COALESCE(pol.with_check, '') ILIKE '%current_dealer_id%'
ORDER BY pol.schemaname, pol.tablename, pol.policyname;

SELECT
  dep.classid::regclass AS dependent_catalog,
  dep.objid,
  dep.deptype,
  refp.proname AS referenced_function
FROM pg_catalog.pg_depend dep
JOIN pg_catalog.pg_proc refp ON refp.oid = dep.refobjid
JOIN pg_catalog.pg_namespace refn ON refn.oid = refp.pronamespace
WHERE refn.nspname = 'public'
  AND refp.proname = 'current_dealer_id'
ORDER BY dep.classid::regclass::TEXT, dep.objid;

-- 11. Exact nullability and type of public.admin_users.user_id
SELECT
  c.table_name,
  c.column_name,
  c.data_type,
  c.udt_name,
  c.is_nullable
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name = 'admin_users'
  AND c.column_name IN ('id', 'user_id', 'email', 'role', 'status')
ORDER BY c.ordinal_position;

-- 12. ID and foreign key column types (uuid vs text) across dealer and vehicle tables
SELECT
  c.table_name,
  c.column_name,
  c.data_type,
  c.udt_name,
  c.is_nullable
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name IN (
    'dealers',
    'dealer_accounts',
    'cars',
    'car_media',
    'car_images',
    'vehicle_verifications',
    'vehicle_inspections',
    'viewings'
  )
  AND c.column_name IN ('id', 'dealer_id', 'car_id', 'user_id')
ORDER BY c.table_name, c.ordinal_position;

-- 13. Sales & commissions ID/FK column types (all 6 key/FK columns)
SELECT
  c.table_name,
  c.column_name,
  c.data_type,
  c.udt_name,
  c.is_nullable
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name IN ('sales', 'commissions')
  AND c.column_name IN ('id', 'car_id', 'sale_id', 'dealer_id')
ORDER BY c.table_name, c.ordinal_position;

-- 14. Existing buyer_inquiries rows & lead-routing state (when table exists)
SELECT
  COUNT(*) AS total_inquiries,
  COUNT(*) FILTER (WHERE car_id IS NOT NULL) AS vehicle_linked_inquiries,
  COUNT(*) FILTER (WHERE car_id IS NULL) AS general_inquiries
FROM public.buyer_inquiries;

-- 15. AI & rate-limit tables RLS / FORCE RLS state and Phase 2A.1 RPC functions
SELECT
  c.relname AS object_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('ai_usage_logs', 'ai_search_analytics', 'ai_feature_settings', 'api_rate_limits')
ORDER BY c.relname;

SELECT
  p.proname AS function_name,
  pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments,
  p.prosecdef AS security_definer,
  p.proconfig AS config_settings
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'consume_rate_limit',
    'admin_finalize_vehicle_sale',
    'enforce_buyer_inquiries_column_governance',
    'get_dealer_search_analytics_summary',
    'get_public_ai_feature_flags',
    'is_car_published',
    'get_public_cars'
  )
ORDER BY p.proname;

-- 16. public_cars view options (security_invoker) and exposed columns
SELECT
  c.relname AS view_name,
  c.reloptions AS view_options
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname = 'public_cars';

SELECT
  c.column_name,
  c.data_type,
  c.ordinal_position
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name = 'public_cars'
ORDER BY c.ordinal_position;
