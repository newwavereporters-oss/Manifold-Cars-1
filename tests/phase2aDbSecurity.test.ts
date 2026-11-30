import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fetchPublicCarsFromSupabase } from '../server/routes/cars';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

function testHardenedUuidOnlyAdminAuthAcrossSqlAndTs() {
  const sqlFiles = [
    'src/db/security-hardening-phase2a.sql',
    'src/db/admin-auth-fix.sql',
    'src/db/market-intelligence-migration.sql',
    'src/db/game-world-social-migration.sql',
    'src/db/supabase-schema.sql',
  ];

  for (const file of sqlFiles) {
    const sql = readProjectFile(file);

    assert.ok(
      sql.includes('CREATE OR REPLACE FUNCTION public.is_active_admin()'),
      `${file} must define public.is_active_admin()`
    );
    assert.ok(
      sql.includes("SET search_path = ''"),
      `${file} is_active_admin() must lock down search_path = ''`
    );
    assert.ok(
      sql.includes("'admin', 'super_admin', 'superadmin', 'administrator'"),
      `${file} is_active_admin() must enforce explicit admin role allowlist (excluding editor/inspector)`
    );
    assert.ok(
      sql.includes('au.user_id ='),
      `${file} is_active_admin() must match strictly on au.user_id`
    );
    // Strict UUID-only requirement: NO JWT email authorization fallback anywhere in SQL
    assert.equal(
      sql.includes('v_jwt_email') || sql.includes('jwt_email'),
      false,
      `${file} must NOT retain JWT email fallback inside is_active_admin()`
    );
    assert.ok(
      sql.includes('REVOKE ALL ON FUNCTION public.is_active_admin() FROM PUBLIC, anon'),
      `${file} must revoke is_active_admin() execute privilege from PUBLIC and anon`
    );
    assert.ok(
      !sql.includes('GRANT EXECUTE ON FUNCTION public.is_active_admin() TO anon'),
      `${file} must never grant is_active_admin() execute privilege to anon`
    );
    if (sql.includes('Self read admin authorization')) {
      assert.ok(
        sql.includes('CREATE POLICY "Self read admin authorization" ON public.admin_users') &&
          sql.includes('USING (user_id = auth.uid())'),
        `${file} Self read admin authorization policy must be strictly UUID-only: USING (user_id = auth.uid())`
      );
    }
  }

  // Verify admin_auth_fix and security-hardening-phase2a warn about any remaining user_id IS NULL rows
  assert.ok(
    readProjectFile('src/db/security-hardening-phase2a.sql').includes('RAISE WARNING'),
    'security-hardening-phase2a.sql must log WARNING for unlinked admin_users rows'
  );
  assert.ok(
    readProjectFile('src/db/admin-auth-fix.sql').includes('RAISE WARNING'),
    'admin-auth-fix.sql must log WARNING for unlinked admin_users rows'
  );

  // Strict UUID-only requirement in TypeScript auth callers
  const authServiceTs = readProjectFile('src/services/authService.ts');
  const roleServiceTs = readProjectFile('src/services/roleService.ts');
  const supabaseServerTs = readProjectFile('server/lib/supabaseServer.ts');

  for (const [tsName, tsContent] of [
    ['src/services/authService.ts', authServiceTs],
    ['src/services/roleService.ts', roleServiceTs],
    ['server/lib/supabaseServer.ts', supabaseServerTs],
  ] as const) {
    assert.equal(
      tsContent.includes("ilike('email'"),
      false,
      `${tsName} must NOT query admin_users by email fallback`
    );
    assert.equal(
      tsContent.includes(".from('admin_users')\n              .update(") ||
        tsContent.includes(".from('admin_users')\n                .update("),
      false,
      `${tsName} must NOT auto-link admin_users by email`
    );
  }

  console.log('✓ Strict UUID-only is_active_admin() & TS admin verification passed');
}

function testPhase2aMigrationPolicyReconciliationMediaStorageAndForceRls() {
  const migrationSql = readProjectFile('src/db/security-hardening-phase2a.sql');
  const publicFixSql = readProjectFile('src/db/public-cars-and-dealers-fix.sql');
  const schemaSql = readProjectFile('src/db/supabase-schema.sql');
  const storageSql = readProjectFile('src/db/vehicle-images-and-dealer-slugs.sql');

  // 1. Dynamic pg_policies reconciliation so zero legacy USING (true) policies survive
  for (const tbl of ['admin_users', 'dealers', 'cars', 'car_media', 'car_images']) {
    assert.ok(
      migrationSql.includes(`p.tablename = '${tbl}'`) &&
        migrationSql.includes('DROP POLICY IF EXISTS %I ON public.' + tbl),
      `security-hardening-phase2a.sql must dynamically drop ALL pg_policies on public.${tbl}`
    );
  }
  assert.ok(
    publicFixSql.includes("tablename IN ('cars', 'dealers', 'car_media', 'car_images')") &&
      publicFixSql.includes('DROP POLICY IF EXISTS %I ON %I.%I'),
    'public-cars-and-dealers-fix.sql must dynamically drop ALL policies on cars, dealers, car_media, car_images'
  );

  // 2. Dealer PII lockdown & non-PII public_dealers view
  for (const [name, sql] of [
    ['security-hardening-phase2a.sql', migrationSql],
    ['public-cars-and-dealers-fix.sql', publicFixSql],
    ['supabase-schema.sql', schemaSql],
  ] as const) {
    assert.ok(
      sql.includes('REVOKE ALL ON public.dealers FROM PUBLIC, anon'),
      `${name} must revoke direct public.dealers access from PUBLIC and anon`
    );
    assert.ok(
      sql.includes('CREATE VIEW public.public_dealers') ||
        sql.includes('CREATE OR REPLACE VIEW public.public_dealers'),
      `${name} must define public.public_dealers view`
    );
    assert.ok(
      sql.includes('GRANT SELECT ON public.public_dealers TO anon, authenticated'),
      `${name} must grant SELECT on public.public_dealers to anon, authenticated`
    );
    assert.ok(
      !sql.includes('CREATE POLICY "Public read dealers" ON public.dealers\n  FOR SELECT USING (true)'),
      `${name} must not expose public.dealers via USING (true)`
    );
    assert.ok(
      !sql.includes('CREATE POLICY "Public read car media" ON public.car_media\n  FOR SELECT USING (true)'),
      `${name} must not expose all car_media via USING (true)`
    );
    assert.ok(
      !sql.includes('CREATE POLICY "Public read car images" ON public.car_images\n  FOR SELECT USING (true)'),
      `${name} must not expose all car_images via USING (true)`
    );

    // Full dealer-owned CRUD policies on car_media & car_images
    for (const polName of [
      'Dealers view own car media',
      'Dealers insert own car media',
      'Dealers update own car media',
      'Dealers delete own car media',
      'Dealers view own car images',
      'Dealers insert own car images',
      'Dealers update own car images',
      'Dealers delete own car images',
    ]) {
      assert.ok(
        sql.includes(polName),
        `${name} must include "${polName}" policy`
      );
    }
  }

  // Ensure public.public_dealers view projection never selects PII columns
  const viewMatch = migrationSql.match(/CREATE VIEW public\.public_dealers AS([\s\S]*?)FROM public\.dealers/);
  assert.ok(viewMatch && viewMatch[1], 'Must match public_dealers view SELECT list');
  for (const piiCol of ['phone', 'email', 'address', 'cac_registration_number', 'contact_name']) {
    assert.equal(
      viewMatch[1].toLowerCase().includes(piiCol),
      false,
      `public.public_dealers view must never expose PII column: ${piiCol}`
    );
  }

  // 3. RLS + FORCE ROW LEVEL SECURITY on all 7 newly protected tables + immutable audit_logs
  const forceProtectedTables = [
    'public.profiles',
    'public.vehicle_verifications',
    'public.vehicle_inspections',
    'public.viewings',
    'public.favorites',
    'public.saved_searches',
    'public.audit_logs',
  ];

  for (const tbl of forceProtectedTables) {
    assert.ok(
      migrationSql.includes(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY`),
      `security-hardening-phase2a.sql must enable RLS on ${tbl}`
    );
    assert.ok(
      migrationSql.includes(`ALTER TABLE ${tbl} FORCE ROW LEVEL SECURITY`),
      `security-hardening-phase2a.sql must FORCE RLS on ${tbl}`
    );
    assert.ok(
      migrationSql.includes(`REVOKE ALL ON ${tbl} FROM PUBLIC, anon`),
      `security-hardening-phase2a.sql must revoke PUBLIC/anon table access on ${tbl}`
    );
    assert.ok(
      schemaSql.includes(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY`) &&
        schemaSql.includes(`ALTER TABLE ${tbl} FORCE ROW LEVEL SECURITY`),
      `supabase-schema.sql must enable and FORCE RLS on ${tbl}`
    );
  }

  // admin_users & dealers must NOT use FORCE RLS (keeps SECURITY DEFINER is_active_admin() & public_dealers view functional across owner privilege configs)
  assert.equal(
    migrationSql.includes('ALTER TABLE public.admin_users FORCE ROW LEVEL SECURITY'),
    false,
    'admin_users should use ENABLE RLS (not FORCE) so SECURITY DEFINER is_active_admin() stays compatible'
  );
  assert.equal(
    migrationSql.includes('ALTER TABLE public.dealers FORCE ROW LEVEL SECURITY'),
    false,
    'dealers should use ENABLE RLS (not FORCE) so public.public_dealers view stays compatible'
  );

  assert.ok(
    migrationSql.includes('CREATE OR REPLACE FUNCTION public.prevent_audit_logs_mutation()'),
    'Phase 2A migration must prevent audit_logs mutation'
  );
  assert.ok(
    migrationSql.includes('BEFORE UPDATE OR DELETE ON public.audit_logs'),
    'Phase 2A migration must attach immutability trigger on audit_logs'
  );

  // 4. Cars admin-controlled column governance trigger
  for (const protectedCol of [
    'is_verified',
    'is_featured',
    'inspection_score',
    'verified_by',
    'verified_date',
    'views_count',
    'dealer_id',
  ]) {
    assert.ok(
      migrationSql.includes(`'${protectedCol}'`),
      `enforce_cars_column_governance() must protect cars.${protectedCol}`
    );
  }
  assert.ok(
    migrationSql.includes('CREATE TRIGGER trg_enforce_cars_column_governance'),
    'Phase 2A migration must create trg_enforce_cars_column_governance trigger'
  );

  // 5. Car media, car images & storage.objects unpublished vehicle protection
  assert.ok(
    migrationSql.includes('c.id::TEXT = car_media.car_id::TEXT') &&
      migrationSql.includes("= 'PUBLISHED'"),
    'car_media public SELECT policy must verify linked vehicle status is PUBLISHED'
  );
  assert.ok(
    migrationSql.includes('c.id::TEXT = car_images.car_id::TEXT') &&
      migrationSql.includes("= 'PUBLISHED'"),
    'car_images public SELECT policy must verify linked vehicle status is PUBLISHED'
  );

  for (const [name, sql] of [
    ['security-hardening-phase2a.sql', migrationSql],
    ['vehicle-images-and-dealer-slugs.sql', storageSql],
  ] as const) {
    assert.ok(
      sql.includes('"Public read published vehicle images"') &&
        sql.includes('"Dealers read own vehicle images"') &&
        sql.includes('"Admins read all vehicle images"'),
      `${name} must harden storage.objects read policies to published / dealer-owned / admin`
    );
  }

  // 6. Real transactional PostgreSQL verification suite exists & validates all personas
  const pgTestSql = readProjectFile('src/db/tests/phase2a_rls_verification.sql');
  assert.ok(pgTestSql.includes('BEGIN;') && pgTestSql.includes('ROLLBACK;'));
  for (const expectedSection of [
    'PERSONA 1: anon',
    'PERSONA 2: authenticated player',
    'PERSONA 3: authenticated approved dealer A',
    'PERSONA 4: authenticated approved dealer B',
    'PERSONA 5: editor & inspector',
    'PERSONA 6: suspended admin & non-admin privilege escalation denial',
    'PERSONA 7: authenticated active admin',
    'PERSONA 8: service_role',
    'pg_policies',
  ]) {
    assert.ok(
      pgTestSql.includes(expectedSection),
      `phase2a_rls_verification.sql must include section/check: ${expectedSection}`
    );
  }
  assert.equal(
    /VALUES\s*\(\s*NULL\b/i.test(pgTestSql),
    false,
    'phase2a_rls_verification.sql must NEVER insert NULL user_id into admin_users'
  );
  assert.ok(
    pgTestSql.includes('v_suspended_admin_uid') &&
      pgTestSql.includes('v_non_admin_uid') &&
      pgTestSql.includes('INSERT INTO public.admin_users') &&
      pgTestSql.includes('UPDATE public.admin_users') &&
      pgTestSql.includes('DELETE FROM public.admin_users') &&
      pgTestSql.includes("c.table_name = 'dealers'") &&
      pgTestSql.includes("'business_name'") &&
      pgTestSql.includes('pg_catalog.pg_enum') &&
      pgTestSql.includes('v_cm_video_type') &&
      pgTestSql.includes("c.table_name = 'vehicle_verifications'") &&
      pgTestSql.includes('v_seeded_verif'),
    'phase2a_rls_verification.sql must test non-admin mutation denial, valid UUID checks, dynamic dealers/optional table seeding, and pg_enum resolution for car_media'
  );

  // 7. Verify fresh-install baseline & companion migration fixes from 6-file review
  assert.ok(
    !schemaSql.includes('CREATE POLICY "Public and dealers query knowledge base" ON public.knowledge_base\n  FOR SELECT USING (true)'),
    'supabase-schema.sql must NOT expose unapproved knowledge_base entries with USING (true)'
  );
  assert.ok(
    schemaSql.includes("status TEXT NOT NULL DEFAULT 'approved'") &&
      schemaSql.includes('CREATE POLICY "Public and dealers query knowledge base" ON public.knowledge_base\n  FOR SELECT TO anon, authenticated USING (status = \'approved\')'),
    'supabase-schema.sql must enforce status = approved on knowledge_base'
  );
  assert.ok(
    schemaSql.includes('crawl_enabled BOOLEAN DEFAULT false'),
    'supabase-schema.sql market_data_sources.crawl_enabled must default to false'
  );
  assert.ok(
    schemaSql.includes('REVOKE ALL ON FUNCTION public.current_dealer_id() FROM PUBLIC, anon') &&
      schemaSql.includes('REVOKE ALL ON FUNCTION public.is_approved_dealer() FROM PUBLIC, anon'),
    'supabase-schema.sql must lock down dealer helper functions from PUBLIC and anon'
  );
  const marketSql = readProjectFile('src/db/market-intelligence-migration.sql');
  assert.ok(
    !marketSql.includes('GRANT SELECT ON public.market_data_submissions TO anon') &&
      !marketSql.includes('GRANT SELECT ON public.market_crawl_jobs TO anon') &&
      !marketSql.includes('GRANT SELECT ON public.market_observation_revisions TO anon'),
    'market-intelligence-migration.sql must not grant anon SELECT on admin-only tables'
  );
  const gameSql = readProjectFile('src/db/game-world-social-migration.sql');
  assert.ok(
    !gameSql.includes("adm.role = 'admin'::admin_role"),
    'game-world-social-migration.sql must use TEXT allowlist instead of hardcoded ::admin_role cast'
  );

  console.log('✓ Phase 2A SQL policy reconciliation, dealer CRUD, storage RLS, FORCE RLS & Pg test suite checks passed');
}

async function testRuntimePublicDealersAndCarsCallers() {
  const prevUrl = process.env.VITE_SUPABASE_URL;
  const prevKey = process.env.VITE_SUPABASE_ANON_KEY;

  process.env.VITE_SUPABASE_URL = 'https://demo-phase2a.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'anon-demo-key';

  try {
    const { supabase } = await import('../src/lib/supabase');
    const { dealerService } = await import('../src/services/dealerService');
    const { carService } = await import('../src/services/carService');

    const originalFrom = supabase.from.bind(supabase);

    try {
      const queriedTables: string[] = [];
      (supabase as any).from = (table: string) => {
        queriedTables.push(table);
        return {
          select: async (cols: string) => {
            assert.equal(table, 'public_dealers', 'getPublicDealers must query public_dealers first');
            assert.ok(!cols.includes('phone') && !cols.includes('email') && !cols.includes('address'));
            return {
              data: [
                {
                  id: 'dlr-1',
                  name: 'Prestige Motors',
                  business_name: 'Prestige Motors',
                  slug: 'prestige-motors',
                  city: 'Lekki',
                  state: 'Lagos',
                  is_verified: true,
                  dealer_status: 'approved',
                  joined_year: 2024,
                },
                {
                  id: 'dlr-2',
                  name: 'Suspended Auto',
                  business_name: 'Suspended Auto',
                  slug: 'suspended-auto',
                  city: 'Abuja',
                  state: 'FCT',
                  is_verified: false,
                  dealer_status: 'suspended',
                  joined_year: 2024,
                },
              ],
              error: null,
            };
          },
        };
      };

      const publicDealers = await dealerService.getPublicDealers();
      assert.equal(publicDealers.length, 1);
      assert.equal(publicDealers[0].name, 'Prestige Motors');
      assert.deepEqual(queriedTables, ['public_dealers']);
      assert.equal((publicDealers[0] as any).phone, undefined);
      assert.equal((publicDealers[0] as any).email, undefined);

      const fallbackTables: string[] = [];
      (supabase as any).from = (table: string) => {
        fallbackTables.push(table);
        return {
          select: async (cols: string) => {
            if (table === 'public_dealers') {
              return {
                data: null,
                error: { code: '42P01', message: 'relation "public.public_dealers" does not exist' },
              };
            }
            assert.equal(table, 'dealers');
            assert.ok(!cols.includes('*'), 'Fallback dealers select must never use select(*)');
            return {
              data: [
                {
                  id: 'dlr-3',
                  name: 'Legacy Motors',
                  slug: 'legacy-motors',
                  city: 'Ikeja',
                  state: 'Lagos',
                  is_verified: true,
                  joined_year: 2023,
                },
              ],
              error: null,
            };
          },
        };
      };

      const legacyDealers = await dealerService.getPublicDealers();
      assert.equal(legacyDealers.length, 1);
      assert.equal(legacyDealers[0].name, 'Legacy Motors');
      assert.deepEqual(fallbackTables, ['public_dealers', 'dealers']);

      const carQueries: Array<{ table: string; cols: string }> = [];
      (supabase as any).from = (table: string) => ({
        select: (cols: string) => {
          carQueries.push({ table, cols });
          if (table === 'cars') {
            assert.equal(
              cols.includes('dealers ('),
              false,
              'carService must not join locked-down public.dealers in PostgREST select'
            );
            return {
              order: async () => ({
                data: [
                  {
                    id: 'car-101',
                    slug: '2024-lexus-rx350',
                    title: '2024 Lexus RX350',
                    year: 2024,
                    make: 'Lexus',
                    model: 'RX350',
                    price: 85000000,
                    status: 'PUBLISHED',
                    dealer_id: 'dlr-1',
                    car_media: [],
                    car_images: [],
                  },
                ],
                error: null,
              }),
            };
          }
          if (table === 'public_dealers') {
            return {
              in: async () => ({
                data: [
                  {
                    id: 'dlr-1',
                    name: 'Prestige Motors',
                    business_name: 'Prestige Motors',
                    city: 'Lekki',
                    state: 'Lagos',
                    is_verified: true,
                    dealer_status: 'approved',
                    joined_year: 2024,
                  },
                ],
                error: null,
              }),
            };
          }
          throw new Error(`Unexpected table queried during carService.getCars(): ${table}`);
        },
      });

      const cars = await carService.getCars();
      assert.equal(cars.length, 1);
      assert.equal(cars[0].dealer.name, 'Prestige Motors');
      assert.equal(cars[0].dealer.verified_partner, true);
      assert.equal((cars[0].dealer as any).phone, undefined);
      assert.equal((cars[0].dealer as any).email, undefined);
      assert.deepEqual(
        carQueries.map((q) => q.table),
        ['cars', 'public_dealers']
      );

      const mockLockedDealersClient = {
        from(table: string) {
          return {
            select(cols: string) {
              if (table === 'cars' && cols.includes('dealers (')) {
                return {
                  order: async () => ({
                    data: null,
                    error: { code: '42501', message: 'permission denied for table dealers' },
                  }),
                };
              }
              if (table === 'cars') {
                return {
                  order: async () => ({
                    data: [
                      {
                        id: 'car-srv-1',
                        slug: 'mercedes-gle',
                        title: 'Mercedes GLE',
                        status: 'PUBLISHED',
                        dealer_id: 'dlr-srv-1',
                      },
                    ],
                    error: null,
                  }),
                };
              }
              if (table === 'car_media' || table === 'car_images') {
                return { in: async () => ({ data: [], error: null }) };
              }
              if (table === 'public_dealers') {
                return {
                  in: async () => ({
                    data: [
                      {
                        id: 'dlr-srv-1',
                        name: 'Apex Auto VI',
                        business_name: 'Apex Auto VI',
                        city: 'Victoria Island',
                        state: 'Lagos',
                        is_verified: true,
                        dealer_status: 'approved',
                        joined_year: 2024,
                      },
                    ],
                    error: null,
                  }),
                };
              }
              throw new Error(`Unexpected direct query to ${table} when public_dealers is available`);
            },
          };
        },
      } as any;

      const srvResult = await fetchPublicCarsFromSupabase(mockLockedDealersClient);
      assert.equal(srvResult.ok, true);
      if (srvResult.ok) {
        assert.equal(srvResult.cars.length, 1);
        assert.equal(srvResult.cars[0].dealers?.name, 'Apex Auto VI');
        assert.equal(srvResult.cars[0].dealers?.phone, undefined);
        assert.equal(srvResult.cars[0].dealers?.email, undefined);
      }

      console.log('✓ Runtime public_dealers & PII-safe car/dealer service checks passed');
    } finally {
      (supabase as any).from = originalFrom;
    }
  } finally {
    if (prevUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = prevKey;
  }
}

async function testSchemaDriftMigrationResilienceAndCommissionCompatibility() {
  const schemaSql = readProjectFile('src/db/supabase-schema.sql');
  const adminFixSql = readProjectFile('src/db/admin-auth-fix.sql');
  const marketSql = readProjectFile('src/db/market-intelligence-migration.sql');
  const phase2aSql = readProjectFile('src/db/security-hardening-phase2a.sql');
  const preflightSql = readProjectFile('src/db/tests/phase2a_schema_preflight_inspect.sql');

  // 1. admin_users must NEVER unconditionally assume email column or ON CONFLICT (email)
  for (const [name, sql] of [
    ['src/db/supabase-schema.sql', schemaSql],
    ['src/db/admin-auth-fix.sql', adminFixSql],
  ] as const) {
    assert.equal(
      sql.includes('INSERT INTO public.admin_users (email,'),
      false,
      `${name} must NOT unconditionally INSERT INTO public.admin_users (email, ...)`
    );
    assert.equal(
      sql.includes('ON CONFLICT (email)'),
      false,
      `${name} must NOT rely on ON CONFLICT (email) on public.admin_users`
    );
    assert.ok(
      sql.includes('FROM auth.users') && sql.includes('newwavereporters@gmail.com'),
      `${name} must resolve lead administrator UUID from auth.users`
    );
    assert.ok(
      sql.includes("column_name = 'email'"),
      `${name} must inspect information_schema.columns before referencing admin_users.email`
    );
  }

  assert.equal(
    schemaSql.includes('\nCREATE INDEX IF NOT EXISTS idx_admin_users_email'),
    false,
    'supabase-schema.sql must guard idx_admin_users_email with column existence check'
  );

  // 2. market_data_sources CHECK constraint preservation & canonical source_type reconciliation
  assert.ok(
    marketSql.includes('market_data_sources_source_type_check') &&
      marketSql.includes("pg_catalog.regexp_matches(v_con.def") &&
      marketSql.includes("'marketplace'") &&
      marketSql.includes("'classifieds'") &&
      marketSql.includes("'dealer_site'") &&
      marketSql.includes('ADD CONSTRAINT market_data_sources_source_type_check'),
    'market-intelligence-migration.sql must preserve existing constraint values and recreate market_data_sources_source_type_check'
  );
  assert.ok(
    marketSql.includes('crawl_frequency_hours') &&
      marketSql.includes('fetch_settings') &&
      marketSql.includes('created_by') &&
      marketSql.includes('updated_by'),
    'market-intelligence-migration.sql must ensure expected market_data_sources columns exist'
  );

  // 3. commission_rules.active vs is_active + helper existence + dynamic drops in Phase 2A
  for (const [name, sql] of [
    ['src/db/security-hardening-phase2a.sql', phase2aSql],
    ['src/db/supabase-schema.sql', schemaSql],
  ] as const) {
    assert.equal(
      /\n\s*USING\s*\(\s*is_active\s*=\s*true\s*\)/.test(sql),
      false,
      `${name} must NOT hardcode unguarded USING (is_active = true) on commission_rules`
    );
    assert.ok(
      sql.includes("column_name = 'active'") &&
        sql.includes('USING (active = true)') &&
        sql.includes('USING (is_active = true)'),
      `${name} must support both commission_rules.active and commission_rules.is_active`
    );
  }
  assert.ok(
    schemaSql.includes("c.table_name = 'commission_rules' AND c.column_name = 'id'") &&
      schemaSql.includes("IF v_id_type = 'uuid' THEN") &&
      schemaSql.includes('11111111-1111-4111-8111-000000000001'),
    'supabase-schema.sql commission_rules seed must inspect id data_type and seed UUIDs when id is uuid'
  );

  for (const [name, sql] of [
    ['src/db/security-hardening-phase2a.sql', phase2aSql],
    ['src/db/supabase-schema.sql', schemaSql],
  ] as const) {
    assert.ok(
      sql.includes('CREATE OR REPLACE FUNCTION public.current_dealer_id()') &&
        sql.includes('pg_catalog.format_type(p.prorettype, NULL)') &&
        sql.includes('RETURNS uuid') &&
        sql.includes('REVOKE ALL ON FUNCTION public.current_dealer_id() FROM PUBLIC, anon'),
      `${name} must inspect existing current_dealer_id() return type and preserve RETURNS uuid without dropping`
    );
    assert.equal(
      /DROP\s+FUNCTION\s+(IF\s+EXISTS\s+)?public\.current_dealer_id/i.test(sql),
      false,
      `${name} must NOT drop public.current_dealer_id() (or use CASCADE)`
    );
  }

  assert.ok(
    phase2aSql.includes('CREATE OR REPLACE FUNCTION public.is_approved_dealer()'),
    'security-hardening-phase2a.sql must ensure dealer helper functions exist before conditional policies'
  );

  for (const tbl of ['sales', 'commissions', 'commission_rules', 'knowledge_base']) {
    assert.ok(
      phase2aSql.includes(`tablename = '${tbl}'`) &&
        phase2aSql.includes(`DROP POLICY IF EXISTS %I ON public.${tbl}`),
      `security-hardening-phase2a.sql must dynamically drop ALL pg_policies on public.${tbl}`
    );
  }

  // 4. Read-only preflight inspection script contains zero write statements & covers current_dealer_id / admin_users
  assert.equal(
    /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE)\b/i.test(preflightSql),
    false,
    'phase2a_schema_preflight_inspect.sql must be strictly read-only'
  );
  assert.ok(
    preflightSql.includes('pg_catalog.format_type(p.prorettype, NULL)') &&
      preflightSql.includes('pg_catalog.pg_depend') &&
      preflightSql.includes('c.is_nullable'),
    'phase2a_schema_preflight_inspect.sql must inspect current_dealer_id return type, dependencies, and admin_users.user_id nullability'
  );

  // 5. CommissionService runtime compatibility when DB returns active instead of is_active
  const prevUrl = process.env.VITE_SUPABASE_URL;
  const prevKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = 'https://demo-commission.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'anon-demo-key';

  try {
    const { supabase } = await import('../src/lib/supabase');
    const { commissionService } = await import('../src/services/commissionService');
    const originalFrom = supabase.from.bind(supabase);
    try {
      (supabase as any).from = (table: string) => {
        assert.equal(table, 'commission_rules');
        return {
          select: () => ({
            order: async () => ({
              data: [
                {
                  id: 'crule-live-1',
                  name: 'Live Active Tier',
                  min_price: 5000000,
                  max_price: 20000000,
                  commission_percentage: 2.0,
                  fixed_fee: 0,
                  currency: 'NGN',
                  active: true,
                  effective_from: '2024-01-01T00:00:00Z',
                  effective_until: null,
                },
                {
                  id: 'crule-live-2',
                  name: 'Live Inactive Tier',
                  min_price: 20000001,
                  max_price: null,
                  commission_percentage: 1.0,
                  fixed_fee: 0,
                  currency: 'NGN',
                  active: false,
                  effective_from: '2024-01-01T00:00:00Z',
                  effective_until: null,
                },
              ],
              error: null,
            }),
          }),
        };
      };

      const allRules = await commissionService.getRules(true);
      assert.equal(allRules.length, 2);
      assert.equal(allRules[0].is_active, true, 'row.active=true must map to is_active=true');
      assert.equal(allRules[1].is_active, false, 'row.active=false must map to is_active=false');

      const activeRules = await commissionService.getActiveRules('NGN');
      assert.equal(activeRules.length, 1);
      assert.equal(activeRules[0].id, 'crule-live-1');
    } finally {
      (supabase as any).from = originalFrom;
    }
  } finally {
    if (prevUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = prevKey;
  }

  console.log('✓ Schema-drift migration resilience & commission_rules.active compatibility checks passed');
}

async function main() {
  testHardenedUuidOnlyAdminAuthAcrossSqlAndTs();
  testPhase2aMigrationPolicyReconciliationMediaStorageAndForceRls();
  await testRuntimePublicDealersAndCarsCallers();
  await testSchemaDriftMigrationResilienceAndCommissionCompatibility();
  console.log('\nALL PHASE 2A DATABASE SECURITY REGRESSION TESTS PASSED.');
}

main().catch((err) => {
  console.error('Phase 2A DB security regression test failed:', err);
  process.exit(1);
});
