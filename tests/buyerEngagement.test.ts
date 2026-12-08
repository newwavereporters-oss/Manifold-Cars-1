import assert from 'node:assert/strict';
import http from 'node:http';

process.env.VITE_SUPABASE_URL = 'https://mock-buyer-engagement.supabase.co';
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key-buyer-engagement';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock-service-role-key-buyer-engagement';

const IDS = {
  adminUid: '11111111-1111-4111-8111-111111111111',
  dealerAUid: '22222222-2222-4222-8222-222222222222',
  dealerBUid: '33333333-3333-4333-8333-333333333333',
  dealerAId: 'dlr-alpha-001',
  dealerBId: 'dlr-beta-002',
  dealerNoPhoneId: 'dlr-nophone-003',
  carAId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  carNoPhoneId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
  soldCarId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
  carMissingId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5',
  draftCarId: 'ffffffff-ffff-4fff-8fff-fffffffffff6',
  legacyTextCarId: 'car-legacy-text-007',
  orphanRefCarId: '99999999-9999-4999-8999-999999999999',
  dealerProfilePhoneId: 'dlr-profile-phone-004',
  carProfilePhoneId: '77777777-7777-4777-8777-777777777707',
};

const TOKENS: Record<string, { id: string; email: string }> = {
  'token-admin': { id: IDS.adminUid, email: 'admin@manifold.ng' },
  'token-dealer-a': { id: IDS.dealerAUid, email: 'dealer-a@manifold.ng' },
  'token-dealer-b': { id: IDS.dealerBUid, email: 'dealer-b@manifold.ng' },
};

interface MockDbState {
  cars: any[];
  dealers: any[];
  dealer_accounts: any[];
  admin_users: any[];
  buyer_inquiries: any[];
  vehicle_negotiations: any[];
  vehicle_negotiation_messages: any[];
  vehicle_negotiation_offers: any[];
  phone_reveal_events: any[];
  audit_logs: any[];
  ai_usage_logs: any[];
  dealer_business_profiles: any[];
  simulateConsumeRateLimitRpc: boolean;
  consumeRateLimitDecision: { allowed: boolean; request_count: number; remaining: number };
  disabledColumns: Record<string, string[]>;
  disabledTables: string[];
  forcedTableErrors: Record<string, { code: string; message: string; status?: number }>;
  enforceInquiryUuidId?: boolean;
  enforceInquiryRoutingConstraint?: boolean;
  enforceInquiryNonEmptyPhone?: boolean;
  requiredNonNullColumns?: Record<string, string[]>;
}

function createInitialDb(): MockDbState {
  return {
    admin_users: [{ id: 'adm-1', user_id: IDS.adminUid, role: 'admin', status: 'active' }],
    dealers: [
      {
        id: IDS.dealerAId,
        name: 'Alpha Motors Lekki',
        slug: 'alpha-motors-lekki',
        city: 'Lekki',
        state: 'Lagos',
        phone: '08031234567',
        email: 'alpha-private@example.com',
        is_verified: true,
        dealer_status: 'approved',
        joined_year: 2024,
      },
      {
        id: IDS.dealerBId,
        name: 'Beta Autos Abuja',
        slug: 'beta-autos-abuja',
        city: 'Wuse II',
        state: 'Abuja',
        phone: '+2348099988877',
        email: 'beta-private@example.com',
        is_verified: true,
        dealer_status: 'approved',
        joined_year: 2024,
      },
      {
        id: IDS.dealerNoPhoneId,
        name: 'Quiet Motors Ikoyi',
        slug: 'quiet-motors-ikoyi',
        city: 'Ikoyi',
        state: 'Lagos',
        phone: '',
        email: 'quiet@example.com',
        is_verified: true,
        dealer_status: 'approved',
        joined_year: 2025,
      },
      {
        id: IDS.dealerProfilePhoneId,
        name: 'Profile Fallback Autos',
        slug: 'profile-fallback-autos',
        city: 'Victoria Island',
        state: 'Lagos',
        phone: '',
        email: 'profile@example.com',
        is_verified: true,
        dealer_status: 'approved',
        joined_year: 2025,
      },
    ],
    dealer_accounts: [
      { user_id: IDS.dealerAUid, dealer_id: IDS.dealerAId, account_status: 'active' },
      { user_id: IDS.dealerBUid, dealer_id: IDS.dealerBId, account_status: 'active' },
    ],
    dealer_business_profiles: [
      {
        id: 'dbp-1',
        dealer_id: IDS.dealerProfilePhoneId,
        trading_name: 'Profile Fallback Autos',
        contact_phone: '08022223333',
      },
    ],
    cars: [
      {
        id: IDS.carAId,
        slug: '2024-lexus-rx350-alpha',
        title: '2024 Lexus RX 350 F Sport',
        year: 2024,
        make: 'Lexus',
        model: 'RX 350',
        trim: 'F Sport',
        body_type: 'SUV',
        price: 25_000_000,
        minimum_price: 22_500_000,
        currency: 'NGN',
        location: 'Lekki, Lagos',
        state: 'Lagos',
        mileage: 8500,
        condition: 'Foreign Used',
        transmission: 'Automatic',
        fuel_type: 'Petrol',
        drive_type: 'AWD',
        status: 'PUBLISHED',
        is_verified: true,
        is_featured: false,
        views_count: 15,
        dealer_id: IDS.dealerAId,
        created_at: '2026-10-01T10:00:00Z',
        updated_at: '2026-10-01T10:00:00Z',
      },
      {
        id: IDS.carNoPhoneId,
        slug: '2023-toyota-camry-nophone',
        title: '2023 Toyota Camry XSE',
        year: 2023,
        make: 'Toyota',
        model: 'Camry',
        trim: 'XSE',
        body_type: 'Sedan',
        price: 18_500_000,
        minimum_price: 17_200_000,
        currency: 'NGN',
        location: 'Ikoyi, Lagos',
        state: 'Lagos',
        mileage: 14000,
        condition: 'Foreign Used',
        transmission: 'Automatic',
        fuel_type: 'Petrol',
        drive_type: 'FWD',
        status: 'PUBLISHED',
        is_verified: true,
        is_featured: false,
        views_count: 8,
        dealer_id: IDS.dealerNoPhoneId,
        created_at: '2026-10-02T10:00:00Z',
        updated_at: '2026-10-02T10:00:00Z',
      },
      {
        id: IDS.soldCarId,
        slug: '2021-honda-accord-sold',
        title: '2021 Honda Accord Touring',
        year: 2021,
        make: 'Honda',
        model: 'Accord',
        trim: 'Touring',
        body_type: 'Sedan',
        price: 14_500_000,
        minimum_price: 13_500_000,
        currency: 'NGN',
        location: 'Lekki, Lagos',
        state: 'Lagos',
        mileage: 22000,
        condition: 'Foreign Used',
        transmission: 'Automatic',
        fuel_type: 'Petrol',
        drive_type: 'FWD',
        status: 'SOLD',
        is_verified: true,
        is_featured: false,
        views_count: 42,
        dealer_id: IDS.dealerAId,
        created_at: '2026-10-03T10:00:00Z',
        updated_at: '2026-10-03T10:00:00Z',
      },
      {
        id: IDS.carMissingId,
        slug: '2022-kia-sorento-orphan',
        title: '2022 Kia Sorento SX',
        year: 2022,
        make: 'Kia',
        model: 'Sorento',
        trim: 'SX',
        body_type: 'SUV',
        price: 19_000_000,
        minimum_price: 17_500_000,
        currency: 'NGN',
        location: 'Lekki, Lagos',
        state: 'Lagos',
        mileage: 18000,
        condition: 'Foreign Used',
        transmission: 'Automatic',
        fuel_type: 'Petrol',
        drive_type: 'AWD',
        status: 'PUBLISHED',
        is_verified: true,
        is_featured: false,
        views_count: 5,
        dealer_id: null,
        created_at: '2026-10-04T10:00:00Z',
        updated_at: '2026-10-04T10:00:00Z',
      },
      {
        id: IDS.draftCarId,
        slug: '2025-mercedes-gle-draft',
        title: '2025 Mercedes-Benz GLE 450',
        year: 2025,
        make: 'Mercedes-Benz',
        model: 'GLE 450',
        trim: '4MATIC',
        body_type: 'SUV',
        price: 92_000_000,
        minimum_price: 88_000_000,
        currency: 'NGN',
        location: 'Lekki, Lagos',
        state: 'Lagos',
        mileage: 1200,
        condition: 'Brand New',
        transmission: 'Automatic',
        fuel_type: 'Petrol',
        drive_type: 'AWD',
        status: 'DRAFT',
        is_verified: false,
        is_featured: false,
        views_count: 0,
        dealer_id: IDS.dealerAId,
        created_at: '2026-10-05T10:00:00Z',
        updated_at: '2026-10-05T10:00:00Z',
      },
      {
        id: IDS.legacyTextCarId,
        slug: '2020-range-rover-velar-textid',
        title: '2020 Range Rover Velar R-Dynamic',
        year: 2020,
        make: 'Land Rover',
        model: 'Range Rover Velar',
        trim: 'R-Dynamic',
        body_type: 'SUV',
        price: 45_000_000,
        minimum_price: 42_000_000,
        currency: 'NGN',
        location: 'Wuse II, Abuja',
        state: 'Abuja',
        mileage: 28000,
        condition: 'Foreign Used',
        transmission: 'Automatic',
        fuel_type: 'Petrol',
        drive_type: 'AWD',
        status: 'PUBLISHED',
        is_verified: true,
        is_featured: false,
        views_count: 11,
        dealer_id: IDS.dealerBId,
        created_at: '2026-10-06T10:00:00Z',
        updated_at: '2026-10-06T10:00:00Z',
      },
      {
        id: IDS.orphanRefCarId,
        slug: '2022-bmw-x5-missing-dealer',
        title: '2022 BMW X5 xDrive40i',
        year: 2022,
        make: 'BMW',
        model: 'X5',
        trim: 'xDrive40i',
        body_type: 'SUV',
        price: 55_000_000,
        minimum_price: 52_000_000,
        currency: 'NGN',
        location: 'Lekki, Lagos',
        state: 'Lagos',
        mileage: 19000,
        condition: 'Foreign Used',
        transmission: 'Automatic',
        fuel_type: 'Petrol',
        drive_type: 'AWD',
        status: 'PUBLISHED',
        is_verified: true,
        is_featured: false,
        views_count: 3,
        dealer_id: 'dlr-nonexistent-999',
        created_at: '2026-10-07T10:00:00Z',
        updated_at: '2026-10-07T10:00:00Z',
      },
      {
        id: IDS.carProfilePhoneId,
        slug: '2024-toyota-prado-profile-phone',
        title: '2024 Toyota Land Cruiser Prado',
        year: 2024,
        make: 'Toyota',
        model: 'Land Cruiser Prado',
        trim: 'TX-L',
        body_type: 'SUV',
        price: 78_000_000,
        minimum_price: 74_000_000,
        currency: 'NGN',
        location: 'Victoria Island, Lagos',
        state: 'Lagos',
        mileage: 4500,
        condition: 'Foreign Used',
        transmission: 'Automatic',
        fuel_type: 'Petrol',
        drive_type: '4WD',
        status: 'PUBLISHED',
        is_verified: true,
        is_featured: false,
        views_count: 9,
        dealer_id: IDS.dealerProfilePhoneId,
        created_at: '2026-10-08T10:00:00Z',
        updated_at: '2026-10-08T10:00:00Z',
      },
    ],
    buyer_inquiries: [],
    vehicle_negotiations: [],
    vehicle_negotiation_messages: [],
    vehicle_negotiation_offers: [],
    phone_reveal_events: [],
    audit_logs: [],
    ai_usage_logs: [],
    simulateConsumeRateLimitRpc: true,
    consumeRateLimitDecision: { allowed: true, request_count: 1, remaining: 14 },
    disabledColumns: {
      // Authoritative public.cars has NO dealer_name, authoritative public.dealers has NO business_name
      cars: ['dealer_name'],
      dealers: ['business_name'],
      dealer_business_profiles: ['phone'],
    },
    disabledTables: [],
    forcedTableErrors: {},
  };
}

function applyFilters(rows: any[], searchParams: URLSearchParams): any[] {
  let result = [...rows];
  for (const [key, rawVal] of searchParams.entries()) {
    if (key === 'select' || key === 'order' || key === 'limit' || key === 'offset') continue;
    if (rawVal.startsWith('eq.')) {
      const expected = rawVal.slice(3);
      result = result.filter((r) => String(r[key] ?? '') === expected);
    } else if (rawVal.startsWith('in.(') && rawVal.endsWith(')')) {
      const items = rawVal
        .slice(4, -1)
        .split(',')
        .map((s) => s.replace(/^"|"$/g, '').trim());
      result = result.filter((r) => items.includes(String(r[key] ?? '')));
    }
  }

  const order = searchParams.get('order');
  if (order) {
    const [col, dir] = order.split('.');
    const desc = dir === 'desc';
    result.sort((a, b) => {
      if (a[col] === b[col]) return 0;
      if (a[col] == null) return 1;
      if (b[col] == null) return -1;
      return (a[col] > b[col] ? 1 : -1) * (desc ? -1 : 1);
    });
  }

  const limit = searchParams.get('limit');
  if (limit && !Number.isNaN(Number(limit))) {
    result = result.slice(0, Number(limit));
  }
  return result;
}

function projectColumns(row: Record<string, any>, selectParam: string | null, db: MockDbState) {
  if (!selectParam || selectParam.trim() === '*') {
    return { ...row };
  }
  const fields: string[] = [];
  let buf = '';
  let depth = 0;
  for (const ch of selectParam) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      fields.push(buf.trim());
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) fields.push(buf.trim());

  const out: Record<string, any> = {};
  for (const f of fields) {
    if (f === '*') {
      Object.assign(out, row);
    } else if (f.includes('(')) {
      const m = f.match(/^([a-z0-9_]+)\s*\(([\s\S]*)\)$/i);
      if (m) {
        const rel = m[1];
        if (rel === 'dealers') {
          const d = db.dealers.find((item) => String(item.id) === String(row.dealer_id));
          out.dealers = d ? { ...d } : null;
        } else if (rel === 'car_media' || rel === 'car_images') {
          out[rel] = [];
        }
      }
    } else if (f in row) {
      out[f] = row[f];
    }
  }
  return out;
}

function installSupabaseFetchMock(dbRef: { current: MockDbState }) {
  const originalFetch = globalThis.fetch.bind(globalThis);

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(rawUrl);

    if (url.hostname !== 'mock-buyer-engagement.supabase.co') {
      return originalFetch(input as any, init);
    }

    const db = dbRef.current;
    const method = (init?.method || (typeof input !== 'string' && !(input instanceof URL) ? input.method : 'GET')).toUpperCase();
    const headersObj: Record<string, string> = {};
    if (init?.headers) {
      new Headers(init.headers).forEach((v, k) => {
        headersObj[k.toLowerCase()] = v;
      });
    }

    if (url.pathname === '/auth/v1/user') {
      const token = (headersObj.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const user = TOKENS[token];
      if (!user) {
        return new Response(JSON.stringify({ message: 'Invalid JWT' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ id: user.id, email: user.email, user_metadata: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const fnName = url.pathname.replace('/rest/v1/rpc/', '');
      if (fnName === 'consume_rate_limit') {
        if (!db.simulateConsumeRateLimitRpc) {
          return new Response(
            JSON.stringify({ code: 'PGRST202', message: 'Could not find consume_rate_limit' }),
            { status: 404, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            ...db.consumeRateLimitDecision,
            reset_at: new Date(Date.now() + 60_000).toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (fnName === 'get_public_cars') {
        return new Response(JSON.stringify(db.cars.filter((c) => c.status === 'PUBLISHED')), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(true), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const table = url.pathname.replace('/rest/v1/', '');
    const isSingle = (headersObj.accept || '').includes('application/vnd.pgrst.object+json');
    const selectParam = url.searchParams.get('select');

    if (db.forcedTableErrors[table]) {
      const forced = db.forcedTableErrors[table];
      return new Response(
        JSON.stringify({ code: forced.code, message: forced.message }),
        { status: forced.status || 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const rows = db.disabledTables.includes(table)
      ? null
      : table === 'public_cars'
      ? db.cars.filter((c) => c.status === 'PUBLISHED')
      : table === 'public_dealers'
      ? db.dealers
      : (db as any)[table] || null;

    if (!rows) {
      return new Response(
        JSON.stringify({ code: '42P01', message: `relation "public.${table}" does not exist` }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (method === 'GET') {
      // Strictly simulate Postgres 42703 errors when querying nonexistent/disabled columns
      const disabledForTable = new Set(db.disabledColumns[table] || []);
      if (selectParam && selectParam.trim() !== '*' && disabledForTable.size > 0) {
        const requested = selectParam
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s && !s.includes('('));
        for (const col of requested) {
          if (disabledForTable.has(col)) {
            return new Response(
              JSON.stringify({
                code: '42703',
                message: `column ${table}.${col} does not exist`,
              }),
              { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
          }
        }
      }

      const filtered = applyFilters(rows, url.searchParams).map((r) => projectColumns(r, selectParam, db));
      if (isSingle) {
        return new Response(JSON.stringify(filtered[0] ?? null), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(filtered), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (method === 'POST') {
      const payload = init?.body ? JSON.parse(String(init.body)) : {};
      const items = Array.isArray(payload) ? payload : [payload];
      const prefer = (headersObj.prefer || '').toLowerCase();
      const isUpsert = prefer.includes('resolution=merge-duplicates');
      const written: any[] = [];

      const disabledForInsert = new Set(db.disabledColumns[table] || []);

      for (const item of items) {
        if (disabledForInsert.size > 0) {
          for (const key of Object.keys(item)) {
            if (disabledForInsert.has(key)) {
              return new Response(
                JSON.stringify({
                  code: '42703',
                  message: `column "${key}" of relation "${table}" does not exist`,
                }),
                { status: 400, headers: { 'Content-Type': 'application/json' } }
              );
            }
          }
        }
        if (table === 'buyer_inquiries' && db.enforceInquiryUuidId && item.id) {
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(item.id))) {
            return new Response(
              JSON.stringify({
                code: '22P02',
                message: `invalid input syntax for type uuid: "${item.id}"`,
              }),
              { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
          }
        }
        if (table === 'buyer_inquiries' && db.enforceInquiryRoutingConstraint && item.routing_mode) {
          if (!['manifold_concierge', 'dealer_direct', 'legacy_dealer_direct', 'legacy_unattributed_review'].includes(String(item.routing_mode))) {
            return new Response(
              JSON.stringify({
                code: '23514',
                message: 'new row for relation "buyer_inquiries" violates check constraint "chk_buyer_inquiries_routing_mode"',
              }),
              { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
          }
        }
        if (table === 'buyer_inquiries' && db.enforceInquiryNonEmptyPhone) {
          for (const pCol of ['phone_number', 'customer_phone', 'phone']) {
            if (pCol in item && String(item[pCol] ?? '').trim() === '') {
              return new Response(
                JSON.stringify({
                  code: '23514',
                  message: `new row for relation "buyer_inquiries" violates check constraint "chk_buyer_inquiries_phone_nonempty"`,
                }),
                { status: 400, headers: { 'Content-Type': 'application/json' } }
              );
            }
          }
        }
        const requiredForTable = db.requiredNonNullColumns?.[table] || [];
        for (const reqCol of requiredForTable) {
          if (item[reqCol] === undefined || item[reqCol] === null) {
            return new Response(
              JSON.stringify({
                code: '23502',
                message: `null value in column "${reqCol}" of relation "${table}" violates not-null constraint`,
              }),
              { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
          }
        }
        const existingIdx = isUpsert && item.id ? rows.findIndex((r: any) => String(r.id) === String(item.id)) : -1;
        if (existingIdx >= 0) {
          rows[existingIdx] = { ...rows[existingIdx], ...item };
          written.push(rows[existingIdx]);
        } else {
          const rec = {
            id: item.id || `${table}-${Math.random().toString(36).slice(2, 10)}`,
            created_at: item.created_at || new Date().toISOString(),
            ...item,
          };
          rows.push(rec);
          written.push(rec);
        }
      }

      if (isSingle) {
        return new Response(JSON.stringify(written[0]), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(written), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (method === 'PATCH') {
      const updates = init?.body ? JSON.parse(String(init.body)) : {};
      const targets = applyFilters(rows, url.searchParams);
      for (const t of targets) {
        Object.assign(t, updates);
      }
      if (isSingle) {
        return new Response(JSON.stringify(targets[0] ?? null), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(targets), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (method === 'DELETE') {
      const toRemove = new Set(applyFilters(rows, url.searchParams));
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (toRemove.has(rows[i])) {
          rows.splice(i, 1);
        }
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  return () => {
    globalThis.fetch = originalFetch;
  };
}

async function runTests() {
  const dbRef = { current: createInitialDb() };
  const restoreFetch = installSupabaseFetchMock(dbRef);

  const { createApp } = await import('../server/app.js');
  const { resetRateLimitDbBackoff } = await import('../server/middleware/rateLimit.js');
  resetRateLimitDbBackoff();
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Public list vs Direct SOLD lookup & secrecy guarantees
    {
      const listRes = await fetch(`${baseUrl}/api/cars`);
      assert.equal(listRes.status, 200);
      const listBody = await listRes.json();
      assert.equal(listBody.cars.length, 6, 'Marketplace list should only return PUBLISHED vehicles');
      assert.equal(
        listBody.cars.some((c: any) => c.id === IDS.soldCarId || c.id === IDS.draftCarId),
        false,
        'SOLD and DRAFT cars must remain excluded from /api/cars browse feed'
      );
      const rawListJson = JSON.stringify(listBody);
      assert.equal(rawListJson.includes('22500000'), false, 'minimum_price must never leak publicly');
      assert.equal(rawListJson.includes('08031234567'), false, 'dealer phone must never leak in car list');

      const soldDetailRes = await fetch(`${baseUrl}/api/cars/2021-honda-accord-sold`);
      assert.equal(soldDetailRes.status, 200, 'Direct /api/cars/:slug should resolve SOLD vehicles safely');
      const soldDetailBody = await soldDetailRes.json();
      assert.equal(soldDetailBody.car.status, 'SOLD');
      assert.equal(
        JSON.stringify(soldDetailBody).includes('13500000'),
        false,
        'minimum_price must never leak on SOLD car detail'
      );
      console.log('✓ Test 1 passed: Public list filtering, direct SOLD resolution, and private pricing isolation');
    }

    // 2. Action 1: Reveal Phone Number (owning dealer resolution, fail-closed unattributed car, missing phone honesty, SOLD lockout, rate limits)
    {
      const unattributedRes = await fetch(`${baseUrl}/api/cars/${IDS.carMissingId}/reveal-phone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(unattributedRes.status, 404, 'Vehicle without owning dealer_id must fail closed');
      assert.equal(dbRef.current.phone_reveal_events.length, 0);

      const res = await fetch(`${baseUrl}/api/cars/${IDS.carAId}/reveal-phone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-manifold-session': 'buyer-session-01' },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.available, true);
      assert.equal(body.dealerId, IDS.dealerAId);
      assert.equal(body.telHref, 'tel:+2348031234567');
      assert.equal(body.eventKind, 'phone_number_reveal');
      assert.equal(body.deliveryStatus, 'revealed');
      assert.equal(dbRef.current.phone_reveal_events.length, 1);
      assert.equal(dbRef.current.phone_reveal_events[0].channel, 'phone');
      assert.equal(dbRef.current.phone_reveal_events[0].event_kind, 'phone_number_reveal');
      assert.equal(dbRef.current.phone_reveal_events[0].delivery_status, 'revealed');

      // Vehicle owned by dealer without phone must NEVER return another dealer's phone or MANIFOLD's number
      const noPhoneRes = await fetch(`${baseUrl}/api/cars/${IDS.carNoPhoneId}/reveal-phone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(noPhoneRes.status, 200);
      const noPhoneBody = await noPhoneRes.json();
      assert.equal(noPhoneBody.available, false);
      assert.equal(noPhoneBody.telHref, undefined);
      assert.equal(JSON.stringify(noPhoneBody).includes('2348169664607'), false);

      // SOLD lockout returns 409
      const soldRes = await fetch(`${baseUrl}/api/cars/2021-honda-accord-sold/reveal-phone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(soldRes.status, 409);
      const soldBody = await soldRes.json();
      assert.equal(soldBody.code, 'VEHICLE_SOLD');

      // Rate limiter fail-closed when DB store unavailable + 429 when limit exceeded
      dbRef.current.simulateConsumeRateLimitRpc = false;
      const unavailableRes = await fetch(`${baseUrl}/api/cars/${IDS.carAId}/reveal-phone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(unavailableRes.status, 503);

      dbRef.current.simulateConsumeRateLimitRpc = true;
      resetRateLimitDbBackoff();
      dbRef.current.consumeRateLimitDecision = { allowed: false, request_count: 16, remaining: 0 };
      const rateLimitedRes = await fetch(`${baseUrl}/api/cars/${IDS.carAId}/reveal-phone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(rateLimitedRes.status, 429);
      dbRef.current.consumeRateLimitDecision = { allowed: true, request_count: 1, remaining: 14 };
      resetRateLimitDbBackoff();

      console.log('✓ Test 2 passed: Reveal Phone Number resolves owning dealer, logs events, blocks SOLD, and enforces rate limits');
    }

    // 3. Action 2: Chat on WhatsApp (exact owning dealer WhatsApp URL + prefilled vehicle message, no MANIFOLD fallback)
    {
      const res = await fetch(`${baseUrl}/api/cars/2024-lexus-rx350-alpha/whatsapp-contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingUrl: 'https://manifold.ng/cars/2024-lexus-rx350-alpha' }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.available, true);
      assert.equal(body.eventKind, 'whatsapp_click_intent');
      assert.equal(body.deliveryStatus, 'intent_only');
      assert.ok(body.whatsappUrl.startsWith('https://wa.me/2348031234567?text='));
      assert.equal(body.whatsappUrl.includes('2348169664607'), false);
      assert.ok(
        body.prefilledMessage.includes(
          'Hello, I found your 2024 Lexus RX 350 on MANIFOLD. I am interested in this vehicle and would like to know more.'
        )
      );
      assert.ok(body.prefilledMessage.includes('https://manifold.ng/cars/2024-lexus-rx350-alpha'));

      const waEvent = dbRef.current.phone_reveal_events.find((e) => e.channel === 'whatsapp');
      assert.ok(waEvent, 'WhatsApp intent event should be recorded');
      assert.equal(waEvent.event_kind, 'whatsapp_click_intent');
      assert.equal(waEvent.delivery_status, 'intent_only');

      const soldRes = await fetch(`${baseUrl}/api/cars/${IDS.soldCarId}/whatsapp-contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(soldRes.status, 409);
      console.log('✓ Test 3 passed: Chat on WhatsApp targets owning dealer only, logs intent_only, and pre-fills vehicle message');
    }

    // 4. Action 3: Bargain with AI (lead creation, dealer + admin visibility, non-owning isolation, floor price secrecy)
    {
      // Requires valid buyer name & email
      const invalidRes = await fetch(`${baseUrl}/api/negotiations/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ carIdOrSlug: IDS.carAId, buyerName: 'A', buyerEmail: 'not-an-email' }),
      });
      assert.equal(invalidRes.status, 400);

      // Sold car rejected
      const soldStartRes = await fetch(`${baseUrl}/api/negotiations/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          carIdOrSlug: IDS.soldCarId,
          buyerName: 'Tunde Adeyemi',
          buyerEmail: 'tunde@example.com',
          initialOffer: 13_800_000,
        }),
      });
      assert.equal(soldStartRes.status, 409);

      // Valid start creates released lead in buyer_inquiries + negotiation session
      const startRes = await fetch(`${baseUrl}/api/negotiations/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          carIdOrSlug: IDS.carAId,
          buyerName: 'Tunde Adeyemi',
          buyerEmail: 'tunde@example.com',
          buyerPhone: '08055566677',
          initialOffer: 23_000_000,
          message: 'Can I close at 23m this week?',
        }),
      });
      assert.equal(startRes.status, 201);
      const startBody = await startRes.json();
      assert.ok(startBody.sessionSecret);
      assert.equal(startBody.negotiation.status, 'offer_pending');
      assert.equal(startBody.negotiation.latestOfferAmount, 23_000_000);
      assert.equal(
        JSON.stringify(startBody).includes('22500000') || JSON.stringify(startBody).includes('22,500,000'),
        false,
        'Private minimum_price must NEVER leak in negotiation start response'
      );

      // Normalized tables populated (no AI actor_type in offers; session_secret_hash omitted from API payloads)
      assert.equal(startBody.negotiation.session_secret_hash, undefined);
      assert.equal(dbRef.current.vehicle_negotiation_messages.length, 2);
      assert.equal(dbRef.current.vehicle_negotiation_offers.length, 1);
      assert.equal(dbRef.current.vehicle_negotiation_offers[0].actor_type, 'buyer');
      assert.equal(dbRef.current.vehicle_negotiation_offers[0].offer_type, 'buyer_offer');

      // Lead created for owning dealer + admin
      assert.equal(dbRef.current.buyer_inquiries.length, 1);
      assert.equal(dbRef.current.buyer_inquiries[0].dealer_id, IDS.dealerAId);
      assert.equal(dbRef.current.buyer_inquiries[0].dealer_visibility, 'released');

      // Wrong sessionSecret rejected
      const forgedMsgRes = await fetch(`${baseUrl}/api/negotiations/${startBody.negotiation.id}/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionSecret: 'forged-secret-token-value-123456',
          offerAmount: 22_000_000,
        }),
      });
      assert.equal(forgedMsgRes.status, 403);

      // Follow-up offer turn never exposes minimum_price and supersedes prior buyer offer
      const turnRes = await fetch(`${baseUrl}/api/negotiations/${startBody.negotiation.id}/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionSecret: startBody.sessionSecret,
          offerAmount: 21_500_000,
          message: 'What about 21.5m?',
        }),
      });
      assert.equal(turnRes.status, 200);
      const turnBody = await turnRes.json();
      assert.equal(
        JSON.stringify(turnBody).includes('22500000') || JSON.stringify(turnBody).includes('22,500,000'),
        false,
        'Private minimum_price must NEVER leak in AI turn reply'
      );
      assert.equal(dbRef.current.vehicle_negotiation_messages.length, 4);
      assert.equal(
        dbRef.current.vehicle_negotiation_offers.some((o) => o.actor_type === 'ai'),
        false,
        'AI must never appear as an offer/decision actor'
      );

      // Owning Dealer A sees negotiation AND private minimum_price (never session_secret_hash)
      const dealerANegRes = await fetch(`${baseUrl}/api/dealer/negotiations`, {
        headers: { Authorization: 'Bearer token-dealer-a' },
      });
      assert.equal(dealerANegRes.status, 200);
      const dealerANegBody = await dealerANegRes.json();
      assert.equal(dealerANegBody.negotiations.length, 1);
      assert.equal(dealerANegBody.negotiations[0].minimum_price, 22_500_000);
      assert.equal(dealerANegBody.negotiations[0].buyer_email, 'tunde@example.com');
      assert.equal(dealerANegBody.negotiations[0].session_secret_hash, undefined);
      assert.equal(dealerANegBody.negotiations[0].messages_json.length, 4);

      // Non-owning Dealer B gets ZERO negotiations for Dealer A and 403 on decision
      const dealerBNegRes = await fetch(`${baseUrl}/api/dealer/negotiations`, {
        headers: { Authorization: 'Bearer token-dealer-b' },
      });
      assert.equal(dealerBNegRes.status, 200);
      const dealerBNegBody = await dealerBNegRes.json();
      assert.equal(dealerBNegBody.negotiations.length, 0);

      const unauthorizedDecisionRes = await fetch(
        `${baseUrl}/api/dealer/negotiations/${startBody.negotiation.id}/decision`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer token-dealer-b',
          },
          body: JSON.stringify({ action: 'accept' }),
        }
      );
      assert.equal(unauthorizedDecisionRes.status, 403);

      // Admin sees full negotiation oversight without session_secret_hash
      const adminNegRes = await fetch(`${baseUrl}/api/admin/negotiations`, {
        headers: { Authorization: 'Bearer token-admin' },
      });
      assert.equal(adminNegRes.status, 200);
      const adminNegBody = await adminNegRes.json();
      assert.equal(adminNegBody.negotiations.length, 1);
      assert.equal(adminNegBody.negotiations[0].dealer_name, 'Alpha Motors Lekki');
      assert.equal(adminNegBody.negotiations[0].session_secret_hash, undefined);

      // Owning Dealer A sends counter-offer then accepts, locking further turns
      const counterRes = await fetch(
        `${baseUrl}/api/dealer/negotiations/${startBody.negotiation.id}/decision`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer token-dealer-a',
          },
          body: JSON.stringify({
            action: 'counter',
            counterAmount: 23_800_000,
            note: 'Available for physical inspection tomorrow.',
          }),
        }
      );
      assert.equal(counterRes.status, 200);
      const counterBody = await counterRes.json();
      assert.equal(counterBody.negotiation.status, 'countered');
      assert.equal(counterBody.negotiation.dealer_counter_amount, 23_800_000);

      const acceptRes = await fetch(
        `${baseUrl}/api/dealer/negotiations/${startBody.negotiation.id}/decision`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer token-dealer-a',
          },
          body: JSON.stringify({ action: 'accept', note: 'Confirmed for inspection.' }),
        }
      );
      assert.equal(acceptRes.status, 200);
      const acceptBody = await acceptRes.json();
      assert.equal(acceptBody.negotiation.status, 'accepted');

      // Post-acceptance double-decision and buyer turn are rejected (409)
      const doubleDecideRes = await fetch(
        `${baseUrl}/api/dealer/negotiations/${startBody.negotiation.id}/decision`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer token-dealer-a',
          },
          body: JSON.stringify({ action: 'reject' }),
        }
      );
      assert.equal(doubleDecideRes.status, 409);

      const postAcceptMsgRes = await fetch(`${baseUrl}/api/negotiations/${startBody.negotiation.id}/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionSecret: startBody.sessionSecret,
          offerAmount: 20_000_000,
        }),
      });
      assert.equal(postAcceptMsgRes.status, 409);

      console.log('✓ Test 4 passed: Normalized lead/message/offer persistence, dealer/admin routing, floor-price secrecy, and decision lock');
    }

    // 5. Owning Dealer updates minimum_price safely & invalid floor (> asking price) / cross-dealer edits are rejected
    {
      // Cross-dealer update denied
      const crossDealerRes = await fetch(`${baseUrl}/api/dealer/cars/${IDS.carAId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-dealer-b',
        },
        body: JSON.stringify({ minimum_price: 20_000_000 }),
      });
      assert.equal(crossDealerRes.status, 403);

      // Dealer minimum_price > price rejected (400)
      const invalidDealerFloorRes = await fetch(`${baseUrl}/api/dealer/cars/${IDS.carAId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-dealer-a',
        },
        body: JSON.stringify({ minimum_price: 26_000_000 }),
      });
      assert.equal(invalidDealerFloorRes.status, 400);

      // Admin minimum_price > price rejected (400) on PATCH & POST
      const invalidAdminPatchRes = await fetch(`${baseUrl}/api/admin/cars/${IDS.carAId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-admin',
        },
        body: JSON.stringify({ minimum_price: 30_000_000 }),
      });
      assert.equal(invalidAdminPatchRes.status, 400);

      const invalidAdminPostRes = await fetch(`${baseUrl}/api/admin/cars`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-admin',
        },
        body: JSON.stringify({
          make: 'Lexus',
          model: 'IS350',
          price: 15_000_000,
          minimum_price: 16_000_000,
          status: 'DRAFT',
        }),
      });
      assert.equal(invalidAdminPostRes.status, 400);

      // Valid floor price <= asking price succeeds & stays hidden publicly
      const patchRes = await fetch(`${baseUrl}/api/dealer/cars/${IDS.carAId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-dealer-a',
        },
        body: JSON.stringify({ minimum_price: 22_900_000 }),
      });
      assert.equal(patchRes.status, 200);
      const carRow = dbRef.current.cars.find((c) => c.id === IDS.carAId);
      assert.equal(carRow.minimum_price, 22_900_000);

      const publicRes = await fetch(`${baseUrl}/api/cars/${IDS.carAId}`);
      assert.equal(publicRes.status, 200);
      const publicBody = await publicRes.json();
      assert.equal(publicBody.car.minimum_price, undefined);

      // Anti-AI false approval guardrail unit check
      const { containsUnauthorizedAiApprovalClaim } = await import('../server/routes/buyerEngagement.js');
      assert.equal(containsUnauthorizedAiApprovalClaim('Your offer has been accepted and finalized!'), true);
      assert.equal(
        containsUnauthorizedAiApprovalClaim('Your offer was forwarded to Alpha Motors Lekki for review.'),
        false
      );

      console.log('✓ Test 5 passed: Private minimum_price bounds (<= price), cross-dealer lock, public isolation & anti-AI approval check');
    }

    // 6. Comprehensive Regression Suite for Production Repair:
    //    - ID (UUID + text ID) and slug lookups
    //    - Missing optional columns (minimum_price, make, model, body_type) + title fallback
    //    - Secondary dealer_business_profiles phone fallback
    //    - DRAFT vehicle rejection & missing dealer rejection
    //    - Database query failures returning 503 (never 404)
    //    - Missing service-role config returning 503 (never anon fallback)
    //    - Negotiation persistence failure returning 503 + cleaning up buyer_inquiries (no fake 201 in memory)
    {
      // 6a. Lookup by UUID ID and non-UUID TEXT ID on WhatsApp + Bargain with AI
      const waByUuid = await fetch(`${baseUrl}/api/cars/${IDS.carAId}/whatsapp-contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(waByUuid.status, 200);
      const waByUuidBody = await waByUuid.json();
      assert.ok(waByUuidBody.whatsappUrl.startsWith('https://wa.me/2348031234567?text='));

      const waByTextId = await fetch(`${baseUrl}/api/cars/${IDS.legacyTextCarId}/whatsapp-contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(waByTextId.status, 200);
      const waByTextBody = await waByTextId.json();
      assert.ok(waByTextBody.whatsappUrl.startsWith('https://wa.me/2348099988877?text='));

      // 6b. Secondary dealer_business_profiles phone fallback when dealers.phone is empty
      const waProfileFallback = await fetch(`${baseUrl}/api/cars/${IDS.carProfilePhoneId}/whatsapp-contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(waProfileFallback.status, 200);
      const waProfileBody = await waProfileFallback.json();
      assert.equal(waProfileBody.available, true);
      assert.ok(waProfileBody.whatsappUrl.startsWith('https://wa.me/2348022223333?text='));

      // 6c. Missing optional columns (minimum_price, make, model, body_type) do NOT break resolution and safely use car.title
      dbRef.current.disabledColumns.cars = ['dealer_name', 'minimum_price', 'make', 'model', 'body_type'];
      const waNoOptional = await fetch(`${baseUrl}/api/cars/2024-lexus-rx350-alpha/whatsapp-contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(waNoOptional.status, 200, 'Missing optional columns on cars must degrade gracefully');
      const waNoOptionalBody = await waNoOptional.json();
      assert.ok(
        waNoOptionalBody.prefilledMessage.includes('2024 Lexus RX 350 F Sport'),
        'Should safely fall back to car.title instead of bare year when make/model are absent'
      );

      const startNoOptional = await fetch(`${baseUrl}/api/negotiations/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          carIdOrSlug: '2024-lexus-rx350-alpha',
          buyerName: 'Adaeze Obi',
          buyerEmail: 'adaeze@example.com',
          initialOffer: 23_500_000,
        }),
      });
      assert.equal(startNoOptional.status, 201, 'Bargain with AI must succeed even when optional columns are absent');
      const startNoOptBody = await startNoOptional.json();
      assert.equal(startNoOptBody.negotiation.carTitle, '2024 Lexus RX 350 F Sport');

      const contNoOptional = await fetch(`${baseUrl}/api/negotiations/${startNoOptBody.negotiation.id}/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionSecret: startNoOptBody.sessionSecret,
          offerAmount: 24_000_000,
        }),
      });
      assert.equal(contNoOptional.status, 200, 'Negotiation continuation must resolve car without optional columns');
      dbRef.current.disabledColumns.cars = ['dealer_name'];

      // 6d. DRAFT vehicle and nonexistent dealer_id reference reject with distinct error codes
      const draftWaRes = await fetch(`${baseUrl}/api/cars/${IDS.draftCarId}/whatsapp-contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(draftWaRes.status, 404);
      assert.equal((await draftWaRes.json()).code, 'VEHICLE_UNAVAILABLE');

      const draftNegRes = await fetch(`${baseUrl}/api/negotiations/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          carIdOrSlug: IDS.draftCarId,
          buyerName: 'Buyer Draft',
          buyerEmail: 'draft@example.com',
        }),
      });
      assert.equal(draftNegRes.status, 404);
      assert.equal((await draftNegRes.json()).code, 'VEHICLE_UNAVAILABLE');

      const orphanDealerWa = await fetch(`${baseUrl}/api/cars/${IDS.orphanRefCarId}/whatsapp-contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(orphanDealerWa.status, 404);
      assert.equal((await orphanDealerWa.json()).code, 'DEALER_UNAVAILABLE');

      // 6e. Database query errors (cars or dealers) return 503 DATABASE_ERROR, NEVER 404
      dbRef.current.forcedTableErrors.cars = { code: '42501', message: 'permission denied for table cars', status: 403 };
      const carsDbErrRes = await fetch(`${baseUrl}/api/cars/2024-lexus-rx350-alpha/whatsapp-contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(carsDbErrRes.status, 503, 'Cars DB error must return 503, not 404');
      assert.equal((await carsDbErrRes.json()).code, 'DATABASE_ERROR');
      delete dbRef.current.forcedTableErrors.cars;

      dbRef.current.forcedTableErrors.dealers = { code: '42501', message: 'permission denied for table dealers', status: 403 };
      const dealersDbErrRes = await fetch(`${baseUrl}/api/negotiations/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          carIdOrSlug: IDS.carAId,
          buyerName: 'Chidi Nnadi',
          buyerEmail: 'chidi@example.com',
        }),
      });
      assert.equal(dealersDbErrRes.status, 503, 'Dealers DB error must return 503, not 404');
      assert.equal((await dealersDbErrRes.json()).code, 'DATABASE_ERROR');
      delete dbRef.current.forcedTableErrors.dealers;

      // 6f. Missing negotiation persistence tables return 503 and roll back buyer_inquiries (no fake 201 in-memory store)
      const prevInqCount = dbRef.current.buyer_inquiries.length;
      dbRef.current.disabledTables = ['vehicle_negotiations'];
      const missingTableNegRes = await fetch(`${baseUrl}/api/negotiations/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          carIdOrSlug: IDS.carAId,
          buyerName: 'Sadiq Bello',
          buyerEmail: 'sadiq@example.com',
          initialOffer: 23_000_000,
        }),
      });
      assert.equal(
        missingTableNegRes.status,
        503,
        'Missing vehicle_negotiations table must return 503 instead of pretending 201 success in memory'
      );
      assert.equal((await missingTableNegRes.json()).code, 'NEGOTIATION_STORAGE_UNAVAILABLE');
      assert.equal(
        dbRef.current.buyer_inquiries.length,
        prevInqCount,
        'Failed negotiation creation must roll back newly inserted buyer_inquiries lead'
      );
      dbRef.current.disabledTables = [];

      // 6g. Missing SUPABASE_SERVICE_ROLE_KEY returns 503 (never silently falls back to anon client)
      const savedServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      process.env.SUPABASE_SERVICE_ROLE_KEY = '';
      try {
        const waNoSvcKey = await fetch(`${baseUrl}/api/cars/2024-lexus-rx350-alpha/whatsapp-contact`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        assert.equal(waNoSvcKey.status, 503);
        const waNoSvcBody = await waNoSvcKey.json();
        assert.equal(
          JSON.stringify(waNoSvcBody).includes(String(savedServiceKey)),
          false,
          '503 payload must never expose secret key material'
        );

        const negNoSvcKey = await fetch(`${baseUrl}/api/negotiations/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            carIdOrSlug: IDS.carAId,
            buyerName: 'Kemi Fashola',
            buyerEmail: 'kemi@example.com',
          }),
        });
        assert.equal(negNoSvcKey.status, 503);
      } finally {
        process.env.SUPABASE_SERVICE_ROLE_KEY = savedServiceKey;
      }

      // 6h. Schema-adaptive dealers fallback when live public.dealers uses business_name instead of name or omits phone
      const dealerA = dbRef.current.dealers.find((d) => d.id === IDS.dealerAId);
      const dealerProfile = dbRef.current.dealers.find((d) => d.id === IDS.dealerProfilePhoneId);
      assert.ok(dealerA && dealerProfile);
      dealerA.business_name = 'Alpha Motors Lekki';
      dealerProfile.business_name = 'Profile Fallback Autos';
      dbRef.current.disabledColumns.dealers = ['name', 'phone'];
      try {
        const waDealerSchemaDrift = await fetch(`${baseUrl}/api/cars/${IDS.carProfilePhoneId}/whatsapp-contact`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        assert.equal(
          waDealerSchemaDrift.status,
          200,
          'WhatsApp contact should fall back cleanly when dealers.name and dealers.phone are absent'
        );
        const driftWaBody = await waDealerSchemaDrift.json();
        assert.equal(driftWaBody.available, true);
        assert.ok(driftWaBody.whatsappUrl.startsWith('https://wa.me/2348022223333?text='));

        dbRef.current.disabledColumns.dealers = ['name'];
        const negDealerSchemaDrift = await fetch(`${baseUrl}/api/negotiations/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            carIdOrSlug: IDS.carAId,
            buyerName: 'Bola Tinubu-Tester',
            buyerEmail: 'bola-drift@example.com',
            initialOffer: 23_200_000,
          }),
        });
        assert.equal(
          negDealerSchemaDrift.status,
          201,
          'Negotiation start should fall back to dealers.business_name when dealers.name is absent'
        );
        const driftNegBody = await negDealerSchemaDrift.json();
        assert.ok(driftNegBody.negotiation.id);
        assert.ok(
          JSON.stringify(driftNegBody.negotiation.messages || []).includes('Alpha Motors Lekki'),
          'Assistant reply should include resolved dealer business_name'
        );

        const adminDriftRes = await fetch(`${baseUrl}/api/admin/negotiations`, {
          headers: { Authorization: 'Bearer token-admin' },
        });
        assert.equal(adminDriftRes.status, 200);
        const adminDriftBody = await adminDriftRes.json();
        assert.equal(adminDriftBody.negotiations[0].dealer_name, 'Alpha Motors Lekki');
      } finally {
        delete dealerA.business_name;
        delete dealerProfile.business_name;
        dbRef.current.disabledColumns.dealers = ['business_name'];
      }

      // 6i. buyer_inquiries adaptive registration handles UUID id, missing optional columns (preserving dealer_id), and 23514 routing_mode constraint
      dbRef.current.enforceInquiryUuidId = true;
      dbRef.current.enforceInquiryRoutingConstraint = true;
      dbRef.current.disabledColumns.buyer_inquiries = ['released_to_dealer_at', 'needs_financing', 'car_price'];
      try {
        const adaptiveNegRes = await fetch(`${baseUrl}/api/negotiations/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            carIdOrSlug: IDS.carAId,
            buyerName: 'Ngozi Okafor',
            buyerEmail: 'ngozi@example.com',
            initialOffer: 23_400_000,
          }),
        });
        assert.equal(
          adaptiveNegRes.status,
          201,
          'buyer_inquiries adaptive registration should handle missing columns, UUID ids, and routing_mode check constraint'
        );
        const adaptiveBody = await adaptiveNegRes.json();
        const createdInquiry = dbRef.current.buyer_inquiries.find(
          (inq) => inq.id === adaptiveBody.negotiation.inquiryId
        );
        assert.ok(createdInquiry);
        assert.match(
          createdInquiry.id,
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
          'Inquiry ID should be valid UUID format'
        );
        assert.equal(createdInquiry.dealer_id, IDS.dealerAId, 'dealer_id must be preserved when unrelated columns are missing');
        assert.equal(createdInquiry.dealer_visibility, 'released');
        assert.equal(createdInquiry.routing_mode, 'dealer_direct');
      } finally {
        dbRef.current.enforceInquiryUuidId = false;
        dbRef.current.enforceInquiryRoutingConstraint = false;
        delete dbRef.current.disabledColumns.buyer_inquiries;
      }

      // 6j. buyer_inquiries alias schema (customer_name, customer_phone, customer_email, message) + 23502 NOT NULL source + 23514 non-empty phone check
      dbRef.current.enforceInquiryNonEmptyPhone = true;
      dbRef.current.disabledColumns.buyer_inquiries = ['full_name', 'phone_number', 'email', 'notes'];
      dbRef.current.requiredNonNullColumns = { buyer_inquiries: ['customer_name', 'customer_email', 'source'] };
      try {
        const aliasNegRes = await fetch(`${baseUrl}/api/negotiations/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            carIdOrSlug: IDS.carAId,
            buyerName: 'Yemi Alade',
            buyerEmail: 'yemi@example.com',
            initialOffer: 23_600_000,
          }),
        });
        assert.equal(
          aliasNegRes.status,
          201,
          'buyer_inquiries registration should map full_name/phone_number/email/notes to customer_*/message and populate NOT NULL columns'
        );
        const aliasBody = await aliasNegRes.json();
        const aliasInquiry = dbRef.current.buyer_inquiries.find(
          (inq) => inq.id === aliasBody.negotiation.inquiryId
        );
        assert.ok(aliasInquiry);
        assert.equal(aliasInquiry.customer_name, 'Yemi Alade');
        assert.equal(aliasInquiry.customer_email, 'yemi@example.com');
        assert.equal(aliasInquiry.customer_phone, '08000000000');
        assert.equal(aliasInquiry.source, 'MANIFOLD AI Bargaining');
        assert.ok(typeof aliasInquiry.message === 'string' && aliasInquiry.message.length > 0);
      } finally {
        dbRef.current.enforceInquiryNonEmptyPhone = false;
        delete dbRef.current.disabledColumns.buyer_inquiries;
        delete dbRef.current.requiredNonNullColumns;
      }

      console.log('✓ Test 6 passed: ID/slug lookups, schema fallbacks, DRAFT/orphan handling, 503 DB/config errors, and atomic negotiation persistence');
    }
  } finally {
    resetRateLimitDbBackoff();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreFetch();
  }
}

runTests().catch((err) => {
  console.error('❌ buyerEngagement.test.ts failed:', err);
  process.exit(1);
});
