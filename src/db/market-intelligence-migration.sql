-- ==============================================================================
-- MANIFOLD Automotive Marketplace — Market Intelligence Schema & Knowledge Base
-- Phase 1D: Hardened Database Security, Compatibility Hotfix & Clean Persistence
-- ==============================================================================

-- 0. Required Extensions (uuid-ossp & pgvector)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Attempt pgvector installation (768-dimensional gemini-embedding-2-preview)
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS vector;
EXCEPTION WHEN OTHERS THEN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pgvector extension not available or permission restricted. Vector similarity will activate once enabled.';
  END;
END $$;

-- ==============================================================================
-- 1. HELPER FUNCTIONS: is_active_admin() with hardened role & uid checks
-- ==============================================================================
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

  IF pg_catalog.to_regclass('public.admin_users') IS NULL THEN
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

-- Restrict execution strictly to authenticated and service_role
REVOKE ALL ON FUNCTION public.is_active_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_admin() TO authenticated, service_role;

-- ==============================================================================
-- 2. MARKET DATA SOURCES
-- Canonical compatibility: The live schema was originally created with column 'source_name' (NOT NULL).
-- Application queries and TypeScript interfaces reference 'name'.
-- We ensure BOTH columns exist, synchronize them bidirectionally, maintain consistency with a trigger,
-- and seed both columns without violating any NOT NULL constraint.
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.market_data_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT,
  source_name TEXT,
  base_url TEXT,
  source_type TEXT NOT NULL DEFAULT 'marketplace',
  trust_level TEXT NOT NULL DEFAULT 'unverified', -- 'unverified', 'verified', 'partner', 'official'
  is_active BOOLEAN DEFAULT true,
  crawl_enabled BOOLEAN DEFAULT false,           -- Must be individually assessed and enabled
  crawl_frequency TEXT DEFAULT 'weekly',
  last_successful_fetch TIMESTAMPTZ,
  last_error TEXT,
  notes TEXT,
  settings JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Ensure all expected columns exist if table was previously partially created
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS source_name TEXT;
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS base_url TEXT;
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS source_type TEXT DEFAULT 'marketplace';
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS trust_level TEXT DEFAULT 'unverified';
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS crawl_enabled BOOLEAN DEFAULT false;
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS crawl_frequency TEXT DEFAULT 'weekly';
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS last_successful_fetch TIMESTAMPTZ;
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS last_error TEXT;
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS settings JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS crawl_frequency_hours INTEGER;
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS fetch_settings JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.market_data_sources ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- Synchronize existing records bidirectionally between name and source_name
UPDATE public.market_data_sources
SET name = source_name
WHERE name IS NULL AND source_name IS NOT NULL;

UPDATE public.market_data_sources
SET source_name = name
WHERE source_name IS NULL AND name IS NOT NULL;

-- Automatically keep name and source_name in sync on all future inserts and updates
CREATE OR REPLACE FUNCTION public.sync_market_data_source_names()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.name IS NULL AND NEW.source_name IS NOT NULL THEN
    NEW.name := NEW.source_name;
  ELSIF NEW.source_name IS NULL AND NEW.name IS NOT NULL THEN
    NEW.source_name := NEW.name;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_market_data_source_names ON public.market_data_sources;
CREATE TRIGGER trg_sync_market_data_source_names
  BEFORE INSERT OR UPDATE ON public.market_data_sources
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_market_data_source_names();

-- Safe unique indexes for idempotent lookups (does not fail if differing constraint names exist)
CREATE UNIQUE INDEX IF NOT EXISTS idx_mkt_sources_name_unique ON public.market_data_sources(name) WHERE name IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_mkt_sources_source_name_unique ON public.market_data_sources(source_name) WHERE source_name IS NOT NULL;

-- ==============================================================================
-- 3. MARKET DATA SUBMISSIONS
-- Tracks provenance, submitted URL, validated final URL, retrieval outcome,
-- raw evidence text, and administrative attribution.
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.market_data_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID REFERENCES public.market_data_sources(id) ON DELETE SET NULL,
  submission_type TEXT NOT NULL DEFAULT 'text', -- 'url', 'text', 'file_import'
  raw_content TEXT,                             -- Preserved verbatim input text
  url TEXT,                                     -- Submitted URL
  final_url TEXT,                               -- Validated final URL after redirect check
  publisher TEXT,
  capture_date DATE DEFAULT CURRENT_DATE,
  retrieval_status TEXT DEFAULT 'pending',      -- 'pending', 'success', 'failed', 'blocked'
  retrieval_timestamp TIMESTAMPTZ,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending',       -- 'pending', 'processing', 'completed', 'failed'
  items_count INTEGER DEFAULT 0,
  error_message TEXT,
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS source_id UUID REFERENCES public.market_data_sources(id) ON DELETE SET NULL;
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS submission_type TEXT DEFAULT 'text';
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS raw_content TEXT;
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS url TEXT;
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS final_url TEXT;
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS publisher TEXT;
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS capture_date DATE DEFAULT CURRENT_DATE;
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS retrieval_status TEXT DEFAULT 'pending';
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS retrieval_timestamp TIMESTAMPTZ;
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending';
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS items_count INTEGER DEFAULT 0;
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS error_message TEXT;
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.market_data_submissions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Ensure safe default on submission_type
ALTER TABLE public.market_data_submissions ALTER COLUMN submission_type SET DEFAULT 'text';

-- ==============================================================================
-- 4. MARKET CRAWL JOBS
-- Per-URL crawl audit record. Failed or blocked fetches never create observations.
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.market_crawl_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID REFERENCES public.market_data_submissions(id) ON DELETE CASCADE,
  source_id UUID REFERENCES public.market_data_sources(id) ON DELETE SET NULL,
  target_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',        -- 'queued', 'fetching', 'extracting', 'completed', 'failed'
  attempts INTEGER DEFAULT 0,
  extracted_count INTEGER DEFAULT 0,
  last_error TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.market_crawl_jobs ADD COLUMN IF NOT EXISTS submission_id UUID REFERENCES public.market_data_submissions(id) ON DELETE CASCADE;
ALTER TABLE public.market_crawl_jobs ADD COLUMN IF NOT EXISTS source_id UUID REFERENCES public.market_data_sources(id) ON DELETE SET NULL;
ALTER TABLE public.market_crawl_jobs ADD COLUMN IF NOT EXISTS target_url TEXT;
ALTER TABLE public.market_crawl_jobs ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'queued';
ALTER TABLE public.market_crawl_jobs ADD COLUMN IF NOT EXISTS attempts INTEGER DEFAULT 0;
ALTER TABLE public.market_crawl_jobs ADD COLUMN IF NOT EXISTS extracted_count INTEGER DEFAULT 0;
ALTER TABLE public.market_crawl_jobs ADD COLUMN IF NOT EXISTS last_error TEXT;
ALTER TABLE public.market_crawl_jobs ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ;
ALTER TABLE public.market_crawl_jobs ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE public.market_crawl_jobs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

-- ==============================================================================
-- 5. MARKET PRICE OBSERVATIONS
-- Extracted observations default to 'pending_review'.
-- Only approved records are ever eligible for dealer-facing market intelligence.
-- ==============================================================================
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
  status TEXT NOT NULL DEFAULT 'pending_review', -- 'pending_review', 'approved', 'rejected', 'stale', 'archived'
  rejection_reason TEXT,
  evidence_text TEXT,                           -- Verbatim supporting quote from source
  notes TEXT,
  is_synced_to_knowledge_base BOOLEAN DEFAULT false,
  knowledge_base_id UUID,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS submission_id UUID REFERENCES public.market_data_submissions(id) ON DELETE SET NULL;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS source_id UUID REFERENCES public.market_data_sources(id) ON DELETE SET NULL;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS crawl_job_id UUID REFERENCES public.market_crawl_jobs(id) ON DELETE SET NULL;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS make TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS model TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS year INTEGER;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS trim TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS price NUMERIC;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'NGN';
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS mileage INTEGER;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS mileage_unit TEXT DEFAULT 'km';
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS condition TEXT DEFAULT 'Foreign Used';
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS transmission TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS fuel_type TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS engine TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS vin TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS source_url TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS publisher TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS observed_at DATE DEFAULT CURRENT_DATE;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS confidence_score NUMERIC DEFAULT 0.85;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending_review';
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS evidence_text TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS is_synced_to_knowledge_base BOOLEAN DEFAULT false;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS knowledge_base_id UUID;
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.market_price_observations ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- ==============================================================================
-- 6. MARKET OBSERVATION REVISIONS
-- Audit trail tracking administrative and automated changes.
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.market_observation_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  observation_id UUID NOT NULL REFERENCES public.market_price_observations(id) ON DELETE CASCADE,
  revised_by TEXT DEFAULT 'Administrator',
  change_summary TEXT,
  previous_state JSONB NOT NULL,
  new_state JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.market_observation_revisions ADD COLUMN IF NOT EXISTS revised_by TEXT DEFAULT 'Administrator';
ALTER TABLE public.market_observation_revisions ADD COLUMN IF NOT EXISTS change_summary TEXT;
ALTER TABLE public.market_observation_revisions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

-- ==============================================================================
-- 7. KNOWLEDGE BASE
-- Clean knowledge store with status filtering. Supports 768-d vector embeddings
-- and tsvector full-text search. Private or unapproved entries are strictly protected.
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.knowledge_base (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT DEFAULT 'market_intelligence',
  status TEXT NOT NULL DEFAULT 'approved',      -- 'approved', 'draft', 'pending_review', 'archived'
  metadata JSONB DEFAULT '{}'::jsonb,
  source_url TEXT,
  fts TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', title || ' ' || content)) STORED,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.knowledge_base ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE public.knowledge_base ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE public.knowledge_base ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'market_intelligence';
ALTER TABLE public.knowledge_base ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'approved';
ALTER TABLE public.knowledge_base ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.knowledge_base ADD COLUMN IF NOT EXISTS source_url TEXT;
ALTER TABLE public.knowledge_base ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.knowledge_base ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Ensure any existing knowledge_base records without status are default approved
UPDATE public.knowledge_base SET status = 'approved' WHERE status IS NULL;
ALTER TABLE public.knowledge_base ALTER COLUMN status SET DEFAULT 'approved';

-- Safely add 768-dimensional vector column if vector extension is active
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
    ALTER TABLE public.knowledge_base ADD COLUMN IF NOT EXISTS embedding vector(768);
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- ==============================================================================
-- 8. SECURE match_knowledge() RPC FUNCTION
-- Hardened against exposing private, draft, or unapproved records.
-- Restricts retrieval to approved status and enforces safe search path.
-- ==============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'vector') THEN
    EXECUTE $func$
      CREATE OR REPLACE FUNCTION public.match_knowledge(
        query_embedding vector(768),
        match_threshold float DEFAULT 0.5,
        match_count int DEFAULT 5
      )
      RETURNS TABLE (
        id UUID,
        title TEXT,
        content TEXT,
        category TEXT,
        metadata JSONB,
        similarity float
      )
      LANGUAGE plpgsql
      STABLE
      SECURITY DEFINER
      SET search_path = public, extensions, pg_temp
      AS $body$
      BEGIN
        -- Strict security filter: only approved records in public knowledge base
        RETURN QUERY
        SELECT
          kb.id,
          kb.title,
          kb.content,
          kb.category,
          kb.metadata,
          (1 - (kb.embedding <=> query_embedding))::float AS similarity
        FROM public.knowledge_base kb
        WHERE kb.embedding IS NOT NULL
          AND kb.status = 'approved'
          AND (1 - (kb.embedding <=> query_embedding)) > match_threshold
        ORDER BY similarity DESC
        LIMIT match_count;
      END;
      $body$;

      -- Revoke execution from PUBLIC; grant explicitly to API roles
      REVOKE ALL ON FUNCTION public.match_knowledge(vector(768), float, int) FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.match_knowledge(vector(768), float, int) TO anon, authenticated, service_role;
    $func$;
  END IF;
END $$;

-- ==============================================================================
-- 9. PERFORMANCE INDEXES
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_mkt_obs_status ON public.market_price_observations(status);
CREATE INDEX IF NOT EXISTS idx_mkt_obs_make_model ON public.market_price_observations(make, model);
CREATE INDEX IF NOT EXISTS idx_mkt_obs_year ON public.market_price_observations(year);
CREATE INDEX IF NOT EXISTS idx_mkt_obs_price ON public.market_price_observations(price);
CREATE INDEX IF NOT EXISTS idx_mkt_obs_source_id ON public.market_price_observations(source_id);
CREATE INDEX IF NOT EXISTS idx_mkt_obs_created_at ON public.market_price_observations(created_at);
CREATE INDEX IF NOT EXISTS idx_mkt_crawl_jobs_status ON public.market_crawl_jobs(status);
CREATE INDEX IF NOT EXISTS idx_mkt_revisions_obs_id ON public.market_observation_revisions(observation_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_base_status ON public.knowledge_base(status);
CREATE INDEX IF NOT EXISTS idx_knowledge_base_category ON public.knowledge_base(category);

-- Safe GIN index on fts if column exists
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' AND table_name = 'knowledge_base' AND column_name = 'fts'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_knowledge_base_fts ON public.knowledge_base USING GIN(fts);
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- ==============================================================================
-- 10. ROW LEVEL SECURITY (RLS) POLICIES
-- Strict least-privilege isolation:
-- - Active admins have FULL management rights across all tables.
-- - Public / Dealers may ONLY SELECT approved observations, active sources, and approved knowledge.
-- - Submissions, crawl jobs, and unapproved records are NEVER exposed to non-admins.
-- ==============================================================================
ALTER TABLE public.market_data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_data_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_crawl_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_price_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_observation_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_base ENABLE ROW LEVEL SECURITY;

-- 10.1 market_data_sources: Admins manage; non-admins may only view active sources
DROP POLICY IF EXISTS "Admins manage market sources" ON public.market_data_sources;
CREATE POLICY "Admins manage market sources" ON public.market_data_sources
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Public read active sources" ON public.market_data_sources;
CREATE POLICY "Public read active sources" ON public.market_data_sources
  FOR SELECT TO anon, authenticated
  USING (is_active = true);

-- 10.2 market_data_submissions: Strictly private to administrators
DROP POLICY IF EXISTS "Admins manage market submissions" ON public.market_data_submissions;
CREATE POLICY "Admins manage market submissions" ON public.market_data_submissions
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- 10.3 market_crawl_jobs: Strictly private to administrators
DROP POLICY IF EXISTS "Admins manage market crawl jobs" ON public.market_crawl_jobs;
CREATE POLICY "Admins manage market crawl jobs" ON public.market_crawl_jobs
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- 10.4 market_price_observations: Admins manage all; dealers/public may ONLY SELECT approved
DROP POLICY IF EXISTS "Admins manage market observations" ON public.market_price_observations;
CREATE POLICY "Admins manage market observations" ON public.market_price_observations
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Dealers view approved observations" ON public.market_price_observations;
CREATE POLICY "Dealers view approved observations" ON public.market_price_observations
  FOR SELECT TO anon, authenticated
  USING (status = 'approved');

-- 10.5 market_observation_revisions: Strictly private audit log for administrators
DROP POLICY IF EXISTS "Admins manage observation revisions" ON public.market_observation_revisions;
CREATE POLICY "Admins manage observation revisions" ON public.market_observation_revisions
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- 10.6 knowledge_base: Admins manage; public and dealers may ONLY read approved records
DROP POLICY IF EXISTS "Admins manage knowledge base" ON public.knowledge_base;
CREATE POLICY "Admins manage knowledge base" ON public.knowledge_base
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Public and dealers query knowledge base" ON public.knowledge_base;
CREATE POLICY "Public and dealers query knowledge base" ON public.knowledge_base
  FOR SELECT TO anon, authenticated
  USING (status = 'approved');

-- ==============================================================================
-- 11. LEAST-PRIVILEGE TABLE GRANTS
-- Replace blanket GRANT ALL with specific granular permissions governed by RLS.
-- ==============================================================================
REVOKE ALL ON public.market_data_sources FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.market_data_submissions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.market_crawl_jobs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.market_price_observations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.market_observation_revisions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.knowledge_base FROM PUBLIC, anon, authenticated;

-- SELECT granted to anon strictly for public-facing catalog/approved tables; admin-only tables require authenticated
GRANT SELECT ON public.market_data_sources TO anon, authenticated;
GRANT SELECT ON public.market_price_observations TO anon, authenticated;
GRANT SELECT ON public.knowledge_base TO anon, authenticated;

-- Authenticated roles have DML privileges, strictly bounded by RLS policies
GRANT SELECT, INSERT, UPDATE, DELETE ON public.market_data_sources TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.market_data_submissions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.market_crawl_jobs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.market_price_observations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.market_observation_revisions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.knowledge_base TO authenticated;

-- Service role retains full administrative access
GRANT ALL ON public.market_data_sources TO service_role;
GRANT ALL ON public.market_data_submissions TO service_role;
GRANT ALL ON public.market_crawl_jobs TO service_role;
GRANT ALL ON public.market_price_observations TO service_role;
GRANT ALL ON public.market_observation_revisions TO service_role;
GRANT ALL ON public.knowledge_base TO service_role;

-- ==============================================================================
-- 11B. RECONCILE source_type & trust_level CHECK CONSTRAINTS ON market_data_sources
-- Preserves all existing permitted/stored constraint values while ensuring canonical
-- MANIFOLD source_type ('marketplace', 'classifieds', 'dealer_site', 'auction',
-- 'report', 'other') and trust_level values are permitted without dropping checks.
-- ==============================================================================
DO $$
DECLARE
  v_con RECORD;
  v_source_type_udt TEXT;
  v_source_type_data_type TEXT;
  v_allowed_source_types TEXT[];
  v_allowed_trust_levels TEXT[];
  v_canonical_source_types TEXT[] := ARRAY['marketplace', 'classifieds', 'dealer_site', 'auction', 'report', 'other'];
  v_canonical_trust_levels TEXT[] := ARRAY['unverified', 'verified', 'partner', 'official'];
  v_val TEXT;
  v_in_list TEXT;
BEGIN
  IF pg_catalog.to_regclass('public.market_data_sources') IS NULL THEN
    RETURN;
  END IF;

  SELECT c.data_type, c.udt_name
  INTO v_source_type_data_type, v_source_type_udt
  FROM information_schema.columns c
  WHERE c.table_schema = 'public'
    AND c.table_name = 'market_data_sources'
    AND c.column_name = 'source_type';

  IF v_source_type_data_type = 'USER-DEFINED' AND v_source_type_udt IS NOT NULL THEN
    FOREACH v_val IN ARRAY v_canonical_source_types
    LOOP
      BEGIN
        EXECUTE pg_catalog.format('ALTER TYPE public.%I ADD VALUE IF NOT EXISTS %L', v_source_type_udt, v_val);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Could not extend enum type % with % automatically: %', v_source_type_udt, v_val, SQLERRM;
      END;
    END LOOP;
  END IF;

  -- Reconcile source_type CHECK constraints (preserve existing permitted + stored values)
  v_allowed_source_types := v_canonical_source_types;

  FOR v_con IN
    SELECT con.oid, con.conname, pg_catalog.pg_get_constraintdef(con.oid) AS def
    FROM pg_catalog.pg_constraint con
    WHERE con.conrelid = 'public.market_data_sources'::regclass
      AND con.contype = 'c'
      AND (
        con.conname = 'market_data_sources_source_type_check'
        OR pg_catalog.pg_get_constraintdef(con.oid) ILIKE '%source_type%'
      )
  LOOP
    FOR v_val IN
      SELECT (pg_catalog.regexp_matches(v_con.def, '''([^'''']+)''', 'g'))[1]
    LOOP
      IF NULLIF(pg_catalog.btrim(v_val), '') IS NOT NULL
         AND NOT (v_val = ANY(v_allowed_source_types)) THEN
        v_allowed_source_types := array_append(v_allowed_source_types, v_val);
      END IF;
    END LOOP;
  END LOOP;

  FOR v_val IN
    SELECT DISTINCT s.source_type::TEXT
    FROM public.market_data_sources s
    WHERE s.source_type IS NOT NULL
      AND NULLIF(pg_catalog.btrim(s.source_type::TEXT), '') IS NOT NULL
  LOOP
    IF NOT (v_val = ANY(v_allowed_source_types)) THEN
      v_allowed_source_types := array_append(v_allowed_source_types, v_val);
    END IF;
  END LOOP;

  FOR v_con IN
    SELECT con.conname
    FROM pg_catalog.pg_constraint con
    WHERE con.conrelid = 'public.market_data_sources'::regclass
      AND con.contype = 'c'
      AND (
        con.conname = 'market_data_sources_source_type_check'
        OR pg_catalog.pg_get_constraintdef(con.oid) ILIKE '%source_type%'
      )
  LOOP
    EXECUTE pg_catalog.format('ALTER TABLE public.market_data_sources DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  SELECT pg_catalog.string_agg(pg_catalog.quote_literal(x), ', ' ORDER BY x)
  INTO v_in_list
  FROM pg_catalog.unnest(v_allowed_source_types) AS x;

  EXECUTE pg_catalog.format(
    'ALTER TABLE public.market_data_sources ADD CONSTRAINT market_data_sources_source_type_check CHECK (source_type::TEXT IN (%s))',
    v_in_list
  );

  -- Reconcile trust_level CHECK constraints if any exist on live table
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint con
    WHERE con.conrelid = 'public.market_data_sources'::regclass
      AND con.contype = 'c'
      AND (
        con.conname = 'market_data_sources_trust_level_check'
        OR pg_catalog.pg_get_constraintdef(con.oid) ILIKE '%trust_level%'
      )
  ) THEN
    v_allowed_trust_levels := v_canonical_trust_levels;

    FOR v_con IN
      SELECT con.oid, con.conname, pg_catalog.pg_get_constraintdef(con.oid) AS def
      FROM pg_catalog.pg_constraint con
      WHERE con.conrelid = 'public.market_data_sources'::regclass
        AND con.contype = 'c'
        AND (
          con.conname = 'market_data_sources_trust_level_check'
          OR pg_catalog.pg_get_constraintdef(con.oid) ILIKE '%trust_level%'
        )
    LOOP
      FOR v_val IN
        SELECT (pg_catalog.regexp_matches(v_con.def, '''([^'''']+)''', 'g'))[1]
      LOOP
        IF NULLIF(pg_catalog.btrim(v_val), '') IS NOT NULL
           AND NOT (v_val = ANY(v_allowed_trust_levels)) THEN
          v_allowed_trust_levels := array_append(v_allowed_trust_levels, v_val);
        END IF;
      END LOOP;
    END LOOP;

    FOR v_val IN
      SELECT DISTINCT s.trust_level::TEXT
      FROM public.market_data_sources s
      WHERE s.trust_level IS NOT NULL
        AND NULLIF(pg_catalog.btrim(s.trust_level::TEXT), '') IS NOT NULL
    LOOP
      IF NOT (v_val = ANY(v_allowed_trust_levels)) THEN
        v_allowed_trust_levels := array_append(v_allowed_trust_levels, v_val);
      END IF;
    END LOOP;

    FOR v_con IN
      SELECT con.conname
      FROM pg_catalog.pg_constraint con
      WHERE con.conrelid = 'public.market_data_sources'::regclass
        AND con.contype = 'c'
        AND (
          con.conname = 'market_data_sources_trust_level_check'
          OR pg_catalog.pg_get_constraintdef(con.oid) ILIKE '%trust_level%'
        )
    LOOP
      EXECUTE pg_catalog.format('ALTER TABLE public.market_data_sources DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    SELECT pg_catalog.string_agg(pg_catalog.quote_literal(x), ', ' ORDER BY x)
    INTO v_in_list
    FROM pg_catalog.unnest(v_allowed_trust_levels) AS x;

    EXECUTE pg_catalog.format(
      'ALTER TABLE public.market_data_sources ADD CONSTRAINT market_data_sources_trust_level_check CHECK (trust_level::TEXT IN (%s))',
      v_in_list
    );
  END IF;
END $$;

-- ==============================================================================
-- 12. INITIAL SOURCE SEEDING (Safely Repeatable & Unverified by Default)
-- Both 'name' and 'source_name' are populated to satisfy all existing constraints.
-- Sources start as 'unverified' with crawl_enabled = FALSE.
-- Crawling must be explicitly assessed and activated by an administrator.
-- ==============================================================================
DO $$
DECLARE
  src RECORD;
  sources_data JSONB := '[
    {
      "name": "Jiji Autos Nigeria",
      "source_name": "Jiji Autos Nigeria",
      "base_url": "https://jiji.ng/cars",
      "source_type": "marketplace",
      "trust_level": "unverified",
      "is_active": true,
      "crawl_enabled": false,
      "crawl_frequency": "daily",
      "notes": "Nigerian classifieds marketplace. Crawling pending admin review."
    },
    {
      "name": "Cars45 / Autochek Africa",
      "source_name": "Cars45 / Autochek Africa",
      "base_url": "https://autochek.africa/ng/cars-for-sale",
      "source_type": "marketplace",
      "trust_level": "unverified",
      "is_active": true,
      "crawl_enabled": false,
      "crawl_frequency": "daily",
      "notes": "Wholesale/retail vehicle pricing platform. Crawling pending admin review."
    },
    {
      "name": "Carmart Nigeria",
      "source_name": "Carmart Nigeria",
      "base_url": "https://carmart.ng",
      "source_type": "marketplace",
      "trust_level": "unverified",
      "is_active": true,
      "crawl_enabled": false,
      "crawl_frequency": "weekly",
      "notes": "Nigerian automotive portal. Crawling pending admin review."
    },
    {
      "name": "Naijauto Direct",
      "source_name": "Naijauto Direct",
      "base_url": "https://naijauto.com/cars-for-sale",
      "source_type": "classifieds",
      "trust_level": "unverified",
      "is_active": true,
      "crawl_enabled": false,
      "crawl_frequency": "weekly",
      "notes": "Automotive listings aggregator. Crawling pending admin review."
    },
    {
      "name": "MANIFOLD Partner Dealer Desk",
      "source_name": "MANIFOLD Partner Dealer Desk",
      "base_url": "https://manifold.ng",
      "source_type": "dealer_site",
      "trust_level": "unverified",
      "is_active": true,
      "crawl_enabled": false,
      "crawl_frequency": "manual",
      "notes": "Direct consignments and dealer feed ingestions. Pending verification."
    }
  ]'::jsonb;
BEGIN
  FOR src IN SELECT * FROM jsonb_to_recordset(sources_data) AS x(
    name TEXT,
    source_name TEXT,
    base_url TEXT,
    source_type TEXT,
    trust_level TEXT,
    is_active BOOLEAN,
    crawl_enabled BOOLEAN,
    crawl_frequency TEXT,
    notes TEXT
  )
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.market_data_sources
      WHERE (name IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(name)) = pg_catalog.lower(pg_catalog.btrim(src.name)))
         OR (source_name IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(source_name)) = pg_catalog.lower(pg_catalog.btrim(src.source_name)))
         OR (base_url IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(base_url)) = pg_catalog.lower(pg_catalog.btrim(src.base_url)))
    ) THEN
      INSERT INTO public.market_data_sources (
        name,
        source_name,
        base_url,
        source_type,
        trust_level,
        is_active,
        crawl_enabled,
        crawl_frequency,
        notes
      ) VALUES (
        src.name,
        src.source_name,
        src.base_url,
        src.source_type,
        src.trust_level,
        src.is_active,
        src.crawl_enabled,
        src.crawl_frequency,
        src.notes
      );
    ELSE
      -- Safely update without touching existing IDs or changing crawl_enabled/trust_level
      UPDATE public.market_data_sources
      SET
        name = COALESCE(name, src.name),
        source_name = COALESCE(source_name, src.source_name),
        base_url = COALESCE(base_url, src.base_url),
        source_type = COALESCE(source_type, src.source_type),
        notes = COALESCE(notes, src.notes),
        updated_at = NOW()
      WHERE (
        (name IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(name)) = pg_catalog.lower(pg_catalog.btrim(src.name)))
        OR (source_name IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(source_name)) = pg_catalog.lower(pg_catalog.btrim(src.source_name)))
        OR (base_url IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(base_url)) = pg_catalog.lower(pg_catalog.btrim(src.base_url)))
      )
        AND (name IS NULL OR source_name IS NULL OR base_url IS NULL OR source_type IS NULL OR notes IS NULL);
    END IF;
  END LOOP;
END $$;

-- ==============================================================================
-- 13. AUDIT CLEANUP: REMOVE DEMO & MOCK DATA FROM TRUSTED INTEL
-- ==============================================================================
DELETE FROM public.market_price_observations
WHERE publisher = 'Mock Crawler'
   OR source_url LIKE '%example.com%'
   OR notes LIKE '%demo vehicle%';

DELETE FROM public.knowledge_base
WHERE source_url LIKE '%example.com%'
   OR metadata->>'is_mock' = 'true'
   OR title ILIKE '%[Demo]%';
