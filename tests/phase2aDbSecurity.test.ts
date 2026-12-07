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
          if (table === 'public_cars') {
            assert.equal(
              cols.includes('minimum_price') || cols.includes('dealers ('),
              false,
              'carService must query non-commercial public_cars without private columns or locked dealers join'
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
          throw new Error(`Unexpected table queried during unauthenticated carService.getCars(): ${table}`);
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
        ['public_cars', 'car_media', 'car_images', 'public_dealers']
      );

      // Verify security_invoker 42501 permission denied on public_cars falls back to get_public_cars() RPC (never public.cars)
      const originalRpc = (supabase as any).rpc?.bind(supabase);
      const rpcFallbackQueries: string[] = [];
      (supabase as any).from = (table: string) => {
        rpcFallbackQueries.push(table);
        if (table === 'public_cars') {
          return {
            select: () => ({
              order: async () => ({
                data: null,
                error: { code: '42501', message: 'permission denied for table cars' },
              }),
            }),
          };
        }
        if (table === 'car_media' || table === 'car_images') {
          return { select: () => ({ in: async () => ({ data: [], error: null }) }) };
        }
        if (table === 'public_dealers') {
          return {
            select: () => ({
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
            }),
          };
        }
        throw new Error(`Unauthenticated carService.getCars() must never fall back to ${table} on 42501`);
      };
      (supabase as any).rpc = async (fn: string) => {
        assert.equal(fn, 'get_public_cars');
        return {
          data: [
            {
              id: 'car-rpc-1',
              slug: '2025-toyota-prado',
              title: '2025 Toyota Prado',
              year: 2025,
              make: 'Toyota',
              model: 'Prado',
              price: 92000000,
              status: 'PUBLISHED',
              dealer_id: 'dlr-1',
            },
          ],
          error: null,
        };
      };
      try {
        const rpcCars = await carService.getCars();
        assert.equal(rpcCars.length, 1);
        assert.equal(rpcCars[0].id, 'car-rpc-1');
        assert.equal(rpcFallbackQueries.includes('cars'), false);
      } finally {
        (supabase as any).rpc = originalRpc;
      }

      const mockLockedDealersClient = {
        from(table: string) {
          return {
            select(cols: string) {
              if ((table === 'cars' || table === 'public_cars') && cols.includes('dealers (')) {
                return {
                  order: async () => ({
                    data: null,
                    error: { code: '42501', message: 'permission denied for table dealers' },
                  }),
                };
              }
              if (table === 'public_cars') {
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
              throw new Error(`Unexpected direct query to ${table} when public_cars & public_dealers are available`);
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

      console.log('✓ Runtime public_cars, get_public_cars & public_dealers checks passed');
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

function testPhase2a1MigrationSecurityDefectRemediations() {
  const phase2a1Sql = readProjectFile('src/db/phase2a-server-authority-hardening.sql');
  const preflightSql = readProjectFile('src/db/tests/phase2a_schema_preflight_inspect.sql');
  const rlsVerifSql = readProjectFile('src/db/tests/phase2a1_rls_verification.sql');

  // 1. admin_finalize_vehicle_sale overload drop (no CASCADE), 6-column UUID checks, status handling, audit actor
  assert.ok(
    phase2a1Sql.includes(
      'DROP FUNCTION IF EXISTS public.admin_finalize_vehicle_sale(TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT);'
    ),
    'Must drop previous 7-arg admin_finalize_vehicle_sale overload explicitly'
  );
  assert.equal(
    /DROP\s+FUNCTION[\s\S]*admin_finalize_vehicle_sale[\s\S]*CASCADE/i.test(phase2a1Sql),
    false,
    'Must NEVER use DROP ... CASCADE on admin_finalize_vehicle_sale'
  );
  assert.ok(
    phase2a1Sql.includes('p_actor_user_id UUID DEFAULT NULL') &&
      phase2a1Sql.includes('v_sale_car_id_type') &&
      phase2a1Sql.includes('v_sale_dealer_id_type') &&
      phase2a1Sql.includes('v_comm_id_type') &&
      phase2a1Sql.includes('v_comm_sale_id_type') &&
      phase2a1Sql.includes('v_comm_dealer_id_type') &&
      phase2a1Sql.includes("'22P02'") &&
      phase2a1Sql.includes("'23505'") &&
      phase2a1Sql.includes("'pending', 'completed', 'cancelled'") &&
      phase2a1Sql.includes("IF v_sale_status = 'completed' THEN\n    UPDATE public.cars\n    SET status = 'SOLD'") &&
      phase2a1Sql.includes("'actor_user_id', v_actor_uid"),
    'admin_finalize_vehicle_sale must verify all 6 FK types, enforce completed/pending/cancelled state machine, and audit actor UUID'
  );

  // 2. consume_rate_limit bounded inputs + bounded cleanup
  assert.ok(
    phase2a1Sql.includes('v_window_ms BIGINT := GREATEST(1000::BIGINT, LEAST(86400000::BIGINT, COALESCE(p_window_ms, 60000)))') &&
      phase2a1Sql.includes('v_max_requests INTEGER := GREATEST(1, LEAST(100000, COALESCE(p_max_requests, 60)))') &&
      phase2a1Sql.includes('LIMIT 100'),
    'consume_rate_limit must clamp window/max_requests and perform bounded opportunistic cleanup'
  );

  // 3. buyer_inquiries NULL-first legacy backfill, FORCE RLS & column-level trigger/privileges
  const addColsIdx = phase2a1Sql.indexOf('ADD COLUMN IF NOT EXISTS routing_mode TEXT,');
  const legacyBackfillIdx = phase2a1Sql.indexOf('WHERE bi.dealer_visibility IS NULL');
  const setDefaultsIdx = phase2a1Sql.indexOf("ALTER COLUMN routing_mode SET DEFAULT 'manifold_concierge'");
  assert.ok(
    addColsIdx !== -1 && legacyBackfillIdx > addColsIdx && setDefaultsIdx > legacyBackfillIdx,
    'buyer_inquiries must add columns without defaults, backfill NULL legacy rows, then apply defaults'
  );
  assert.ok(
    phase2a1Sql.includes('ALTER TABLE public.buyer_inquiries FORCE ROW LEVEL SECURITY') &&
      phase2a1Sql.includes('GRANT UPDATE (status, updated_at) ON public.buyer_inquiries TO authenticated') &&
      phase2a1Sql.includes('trg_enforce_buyer_inquiries_column_governance'),
    'buyer_inquiries must enable FORCE RLS, restrict authenticated UPDATE to (status, updated_at), and enforce governance trigger'
  );

  // 4. AI tables FORCE RLS + non-PII RPCs
  for (const tbl of ['ai_usage_logs', 'ai_search_analytics', 'ai_feature_settings']) {
    assert.ok(
      phase2a1Sql.includes(`ALTER TABLE public.${tbl} FORCE ROW LEVEL SECURITY`),
      `public.${tbl} must have FORCE ROW LEVEL SECURITY`
    );
  }
  assert.equal(
    phase2a1Sql.includes('Approved dealers read anonymized search analytics'),
    false,
    'Dealers must NOT have direct SELECT policy on raw ai_search_analytics'
  );
  assert.ok(
    phase2a1Sql.includes('CREATE OR REPLACE FUNCTION public.get_dealer_search_analytics_summary()') &&
      phase2a1Sql.includes('CREATE OR REPLACE FUNCTION public.get_public_ai_feature_flags()'),
    'Migration must define grouped dealer analytics RPC and sanitized public AI flags RPC'
  );

  // 5. public_cars security_invoker without to_jsonb(c), is_car_published(), get_public_cars(), REVOKE public.cars
  assert.ok(
    phase2a1Sql.includes('CREATE OR REPLACE FUNCTION public.is_car_published(p_car_id TEXT)') &&
      phase2a1Sql.includes('public.is_car_published(car_id::TEXT)') &&
      phase2a1Sql.includes('WITH (security_invoker = true)') &&
      phase2a1Sql.includes('CREATE OR REPLACE FUNCTION public.get_public_cars()') &&
      phase2a1Sql.includes('REVOKE ALL ON public.cars FROM PUBLIC, anon;') &&
      phase2a1Sql.includes('DROP POLICY IF EXISTS "Public read published cars" ON public.cars;'),
    'Migration must deploy is_car_published(), security_invoker public_cars, get_public_cars(), and revoke anon public.cars SELECT'
  );
  const executablePhase2a1Sql = phase2a1Sql.replace(/--.*$/gm, '');
  assert.equal(
    executablePhase2a1Sql.includes('to_jsonb(c)'),
    false,
    'public_cars dynamic SQL builder must NEVER reference to_jsonb(c)'
  );

  // 6. Read-only preflight inspection & transactional Phase 2A.1 verification scripts
  assert.equal(
    /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE)\b/i.test(preflightSql),
    false,
    'phase2a_schema_preflight_inspect.sql must remain strictly read-only'
  );
  assert.ok(
    preflightSql.includes("c.table_name IN ('sales', 'commissions')") &&
      preflightSql.includes("c.relname = 'public_cars'"),
    'Preflight script must inspect sales/commissions FK types and public_cars options'
  );
  assert.ok(
    rlsVerifSql.includes('BEGIN;') &&
      rlsVerifSql.includes('ROLLBACK;') &&
      rlsVerifSql.includes('security_invoker=true') &&
      rlsVerifSql.includes('get_public_cars()') &&
      rlsVerifSql.includes('get_dealer_search_analytics_summary()') &&
      rlsVerifSql.includes('23505'),
    'phase2a1_rls_verification.sql must cover transactional security_invoker, RPCs, column lock, and sale state machine'
  );

  console.log('✓ Phase 2A.1 SQL defect remediation & read-only/transactional verification suite checks passed');
}

function testBuyerEngagementMigrationSecurityAndCompatibility() {
  const migrationSql = readProjectFile('src/db/buyer-engagement-negotiation-migration.sql');
  const preflightSql = readProjectFile('src/db/buyer-engagement-preflight.sql');
  const verificationSql = readProjectFile('src/db/tests/buyer_engagement_verification.sql');

  // 1. No hardcoded UUID FK assumption on cars.id or buyer_inquiries.id; inspect live types dynamically
  const executableMigSql = migrationSql.replace(/--.*$/gm, '');
  assert.equal(
    /car_id\s+UUID\s+NOT\s+NULL\s+REFERENCES\s+public\.cars/i.test(executableMigSql),
    false,
    'buyer-engagement-negotiation-migration.sql must NOT hardcode car_id UUID FK'
  );
  assert.ok(
    migrationSql.includes("pg_catalog.format_type(a.atttypid, a.atttypmod)") &&
      migrationSql.includes("a.attname = 'dealer_id'") &&
      migrationSql.includes("cl.relname = 'buyer_inquiries'"),
    'Migration must dynamically inspect cars.id, cars.dealer_id, dealers.id, and buyer_inquiries.id types'
  );

  // 2. No bare admin_users status-only policy (must use public.is_active_admin())
  assert.equal(
    /au\.user_id\s*=\s*auth\.uid\(\)\s+AND\s+au\.status\s*=\s*'active'/i.test(executableMigSql),
    false,
    'Migration must NEVER check bare admin_users.status without role allowlist (must use public.is_active_admin())'
  );
  assert.ok(
    migrationSql.includes('USING (public.is_active_admin())'),
    'Admin policies must use public.is_active_admin()'
  );

  // 3. FORCE RLS, zero authenticated mutation grants, session_secret_hash column lockdown
  for (const tbl of [
    'phone_reveal_events',
    'vehicle_negotiations',
    'vehicle_negotiation_messages',
    'vehicle_negotiation_offers',
  ]) {
    assert.ok(
      migrationSql.includes(`'${tbl}'`) &&
        migrationSql.includes("ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY") &&
        migrationSql.includes("ALTER TABLE public.%I FORCE ROW LEVEL SECURITY"),
      `Migration must enable and FORCE RLS on public.${tbl}`
    );
  }
  assert.equal(
    /GRANT\s+[^;]*\b(INSERT|UPDATE|DELETE)\b[^;]*TO\s+[^;]*authenticated/i.test(executableMigSql),
    false,
    'authenticated role must NEVER be granted INSERT/UPDATE/DELETE directly on engagement/negotiation tables'
  );
  assert.ok(
    !migrationSql.includes('GRANT SELECT ON public.vehicle_negotiations TO authenticated') &&
      migrationSql.includes('decided_at,\n  created_at,\n  updated_at\n) ON public.vehicle_negotiations TO authenticated;') &&
      !executableMigSql.match(/GRANT\s+SELECT\s*\([^)]*session_secret_hash[^)]*\)\s*ON\s+public\.vehicle_negotiations\s+TO\s+authenticated/i),
    'vehicle_negotiations must use column-level SELECT grant excluding session_secret_hash'
  );

  // 4. Composite ownership FK, minimum_price <= price constraint, normalized tables & anti-AI approval check
  assert.ok(
    migrationSql.includes('uq_cars_id_dealer_id UNIQUE (id, dealer_id)') &&
      migrationSql.includes('FOREIGN KEY (car_id, dealer_id) REFERENCES public.cars(id, dealer_id)') &&
      migrationSql.includes('chk_cars_minimum_price_bounds') &&
      migrationSql.includes('minimum_price <= price') &&
      migrationSql.includes('public.vehicle_negotiation_messages') &&
      migrationSql.includes('public.vehicle_negotiation_offers') &&
      migrationSql.includes("actor_type TEXT NOT NULL CHECK (actor_type IN ('buyer', 'dealer', 'admin'))") &&
      migrationSql.includes("'phone_number_reveal'") &&
      migrationSql.includes("'whatsapp_click_intent'") &&
      migrationSql.includes("'intent_only'"),
    'Migration must enforce composite car/dealer FKs, minimum_price <= price, normalized message/offer tables, and phone/WhatsApp event distinction'
  );

  // 5. Phase 2A.1 buyer_inquiries routing_mode preservation + public_cars sanity check
  assert.ok(
    migrationSql.includes("'legacy_dealer_direct'") &&
      migrationSql.includes("'legacy_unattributed_review'") &&
      migrationSql.includes("'ai_negotiation'") &&
      migrationSql.includes("NOTIFY pgrst, 'reload schema';"),
    'Migration must preserve Phase 2A.1 routing_mode values and notify PostgREST schema reload'
  );

  // 6. Preflight strictly read-only, structured into Sections A-H, and verification script transactional
  assert.equal(
    /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE)\b/i.test(preflightSql),
    false,
    'buyer-engagement-preflight.sql must remain strictly read-only (zero DML/DDL/DCL)'
  );
  assert.equal(
    /BOOL_OR\s*\(\s*p\.prosecdef/i.test(preflightSql),
    false,
    'Section A must NOT aggregate prosecdef across function overloads with BOOL_OR'
  );
  assert.ok(
    preflightSql.includes("'A_PREREQUISITES'") &&
      preflightSql.includes("fn_overloads AS") &&
      preflightSql.includes("p.oid AS function_oid") &&
      preflightSql.includes("COUNT(f.function_oid) OVER (PARTITION BY p.object_name) AS overload_count") &&
      preflightSql.includes("'B1_CARS_ATTRIBUTION_AND_PRICE'") &&
      preflightSql.includes("'B3_MINIMUM_PRICE_INTEGRITY'") &&
      preflightSql.includes("'B3B_MINIMUM_PRICE_OFFENDING_ROWS'") &&
      preflightSql.includes("MAX(cp.price_format_type) IN ('bigint', 'integer')") &&
      preflightSql.includes("NON_NUMERIC_ADVERTISED_PRICE_WITH_MINIMUM_PRICE") &&
      preflightSql.includes("'C2_FK_TYPE_PAIRING_CHECK'") &&
      preflightSql.includes("'D1_PUBLIC_VIEWS_ISOLATION'") &&
      preflightSql.includes("'D3_GET_PUBLIC_CARS_DEEP_AUDIT'") &&
      preflightSql.includes("'D4_PUBLIC_VIEW_AND_RPC_GRANTS'") &&
      preflightSql.includes("tr.proacl") &&
      preflightSql.includes("tv.relacl") &&
      preflightSql.includes("assessment_explanation") &&
      preflightSql.includes("'E3_TABLE_GRANTS'") &&
      preflightSql.includes("'E4_RAW_TABLE_ACL'") &&
      preflightSql.includes("'E5_COLUMN_PRIVILEGES'") &&
      preflightSql.includes("'F1_FUNCTION_DEFINITIONS'") &&
      preflightSql.includes("'F2_ROUTINE_EXECUTE_GRANTS'") &&
      preflightSql.includes("'F3_EXISTING_TRIGGERS'") &&
      preflightSql.includes("'G1_MIGRATION_OBJECT_CONFLICT_CHECK'") &&
      preflightSql.includes("'G2_EXISTING_ENGAGEMENT_TABLE_COLUMNS'") &&
      preflightSql.includes("'G3_EXISTING_ENGAGEMENT_CONSTRAINTS_AND_INDEXES'") &&
      preflightSql.includes("'G4_EXISTING_ENGAGEMENT_RLS_POLICIES_AND_GRANTS'") &&
      preflightSql.includes("'H_MIGRATION_READINESS'") &&
      preflightSql.includes("has_ambiguous_function_overloads") &&
      preflightSql.includes("has_unreadable_definitions") &&
      preflightSql.includes("engagement_tables_compatible") &&
      preflightSql.includes("cl.relforcerowsecurity = true") &&
      preflightSql.includes("BOOL_OR(cp.column_name = 'session_secret_hash')") &&
      preflightSql.includes("to_jsonb(c) ->> 'minimum_price'") &&
      preflightSql.includes("'NON_NUMERIC_MINIMUM_PRICE'") &&
      preflightSql.includes("'NEGATIVE_MINIMUM_PRICE'") &&
      preflightSql.includes("'NULL_ADVERTISED_PRICE_WITH_MINIMUM_PRICE'") &&
      preflightSql.includes("'MINIMUM_EXCEEDS_ADVERTISED_PRICE'") &&
      preflightSql.includes("'Safe to proceed to migration review'") &&
      preflightSql.includes("'Requires correction'") &&
      preflightSql.includes("'Cannot be verified'") &&
      !preflightSql.includes("\\b(") &&
      !preflightSql.includes("cars\\b"),
    'buyer-engagement-preflight.sql must implement per-OID overload audits, exact monetary checks, proacl/relacl inspection, G2-G4 deep compatibility, FORCE RLS checks, and 3 readiness verdicts'
  );
  assert.ok(
    verificationSql.includes('BEGIN;') &&
      verificationSql.includes('ROLLBACK;') &&
      verificationSql.includes("INSERT INTO public.vehicle_negotiation_offers") &&
      verificationSql.includes("'ai'") &&
      verificationSql.includes('session_secret_hash'),
    'buyer_engagement_verification.sql must run inside BEGIN/ROLLBACK and verify RLS, session_secret_hash, and AI offer rejection'
  );

  console.log('✓ Buyer engagement & negotiation migration security and schema-compatibility checks passed');
}

async function main() {
  testHardenedUuidOnlyAdminAuthAcrossSqlAndTs();
  testPhase2aMigrationPolicyReconciliationMediaStorageAndForceRls();
  testPhase2a1MigrationSecurityDefectRemediations();
  testBuyerEngagementMigrationSecurityAndCompatibility();
  await testRuntimePublicDealersAndCarsCallers();
  await testSchemaDriftMigrationResilienceAndCommissionCompatibility();
  console.log('\nALL PHASE 2A & 2A.1 DATABASE SECURITY REGRESSION TESTS PASSED.');
}

main().catch((err) => {
  console.error('Phase 2A DB security regression test failed:', err);
  process.exit(1);
});
