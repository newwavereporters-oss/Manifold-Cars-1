import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';

// Configure deterministic mock Supabase environment BEFORE importing server app
process.env.VITE_SUPABASE_URL = 'https://mock-phase2a.supabase.co';
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key-phase2a';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock-service-role-key-phase2a';

interface MockDbState {
  cars: any[];
  dealers: any[];
  dealer_accounts: any[];
  admin_users: any[];
  player_profiles: any[];
  commission_rules: any[];
  commission_agreements: any[];
  sales: any[];
  commissions: any[];
  buyer_inquiries: any[];
  ai_search_analytics: any[];
  ai_usage_logs: any[];
  ai_feature_settings: any[];
  audit_logs: any[];
  car_media: any[];
  car_images: any[];
  simulateInquiryMissingRoutingCols?: boolean;
  simulateConsumeRateLimitRpc?: boolean;
  consumeRateLimitDecision?: { allowed: boolean; request_count: number; remaining: number };
  simulateSaleRpc?: boolean;
  simulatePublicCarsDenied?: boolean;
}

const IDS = {
  adminUid: '11111111-1111-4111-8111-111111111111',
  dealerAUid: '22222222-2222-4222-8222-222222222222',
  dealerBUid: '33333333-3333-4333-8333-333333333333',
  unapprovedDealerUid: '44444444-4444-4444-8444-444444444444',
  playerUid: '55555555-5555-4555-8555-555555555555',
  dealerAId: 'dlr-alpha-001',
  dealerBId: 'dlr-beta-002',
  dealerPendingId: 'dlr-pending-003',
  publishedCarAId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  publishedCarBId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
  draftCarAId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
  soldCarAId: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4',
  analyticsId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5',
};

const TOKENS: Record<string, { id: string; email: string }> = {
  'token-admin': { id: IDS.adminUid, email: 'admin@manifold.ng' },
  'token-dealer-a': { id: IDS.dealerAUid, email: 'dealer-a@manifold.ng' },
  'token-dealer-b': { id: IDS.dealerBUid, email: 'dealer-b@manifold.ng' },
  'token-dealer-pending': { id: IDS.unapprovedDealerUid, email: 'pending@manifold.ng' },
  'token-player': { id: IDS.playerUid, email: 'player@manifold.ng' },
};

function createInitialDb(): MockDbState {
  return {
    admin_users: [
      { id: 'adm-1', user_id: IDS.adminUid, role: 'admin', status: 'active' },
    ],
    player_profiles: [
      { id: 'plr-1', user_id: IDS.playerUid, nickname: 'RoadRunner', account_status: 'active' },
    ],
    dealers: [
      {
        id: IDS.dealerAId,
        name: 'Alpha Motors Lekki',
        business_name: 'Alpha Motors Lekki',
        slug: 'alpha-motors-lekki',
        city: 'Lekki',
        state: 'Lagos',
        phone: '+2348001111111',
        email: 'private-alpha@example.com',
        address: '14 Admiralty Way, Lekki',
        is_verified: true,
        dealer_status: 'approved',
        joined_year: 2024,
      },
      {
        id: IDS.dealerBId,
        name: 'Beta Autos Abuja',
        business_name: 'Beta Autos Abuja',
        slug: 'beta-autos-abuja',
        city: 'Wuse II',
        state: 'Abuja',
        phone: '+2348002222222',
        email: 'private-beta@example.com',
        address: '22 Aminu Kano Crescent',
        is_verified: true,
        dealer_status: 'approved',
        joined_year: 2024,
      },
      {
        id: IDS.dealerPendingId,
        name: 'Pending Motors',
        business_name: 'Pending Motors',
        slug: 'pending-motors',
        city: 'Ikeja',
        state: 'Lagos',
        is_verified: false,
        dealer_status: 'pending',
        joined_year: 2026,
      },
    ],
    dealer_accounts: [
      { user_id: IDS.dealerAUid, dealer_id: IDS.dealerAId, account_status: 'active' },
      { user_id: IDS.dealerBUid, dealer_id: IDS.dealerBId, account_status: 'active' },
      { user_id: IDS.unapprovedDealerUid, dealer_id: IDS.dealerPendingId, account_status: 'pending' },
    ],
    cars: [
      {
        id: IDS.publishedCarAId,
        slug: '2024-lexus-rx350-alpha',
        title: '2024 Lexus RX 350 F Sport',
        year: 2024,
        make: 'Lexus',
        model: 'RX 350',
        price: 25000000,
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
        views_count: 10,
        dealer_id: IDS.dealerAId,
        // Simulated commercial/private columns that MUST NEVER leak publicly
        minimum_price: 22500000,
        cost_price: 20000000,
        reserve_price: 23000000,
        wholesale_price: 21000000,
        private_notes: 'Confidential dealer floor pricing',
        commission_rate: 1.25,
        created_at: '2026-10-01T10:00:00Z',
      },
      {
        id: IDS.publishedCarBId,
        slug: '2023-mercedes-gle-beta',
        title: '2023 Mercedes-Benz GLE 450',
        year: 2023,
        make: 'Mercedes-Benz',
        model: 'GLE 450',
        price: 58000000,
        currency: 'NGN',
        location: 'Wuse II, Abuja',
        state: 'Abuja',
        mileage: 12000,
        condition: 'Foreign Used',
        transmission: 'Automatic',
        fuel_type: 'Petrol',
        drive_type: 'AWD',
        status: 'PUBLISHED',
        is_verified: true,
        is_featured: true,
        views_count: 25,
        dealer_id: IDS.dealerBId,
        created_at: '2026-10-02T10:00:00Z',
      },
      {
        id: IDS.draftCarAId,
        slug: '2022-toyota-camry-draft',
        title: '2022 Toyota Camry XSE',
        year: 2022,
        make: 'Toyota',
        model: 'Camry',
        price: 18500000,
        currency: 'NGN',
        location: 'Lekki, Lagos',
        state: 'Lagos',
        mileage: 19000,
        condition: 'Foreign Used',
        status: 'DRAFT',
        is_verified: false,
        is_featured: false,
        views_count: 0,
        dealer_id: IDS.dealerAId,
        created_at: '2026-10-03T10:00:00Z',
      },
      {
        id: IDS.soldCarAId,
        slug: '2021-honda-accord-sold',
        title: '2021 Honda Accord Touring',
        year: 2021,
        make: 'Honda',
        model: 'Accord',
        price: 14500000,
        currency: 'NGN',
        location: 'Lekki, Lagos',
        state: 'Lagos',
        mileage: 22000,
        condition: 'Foreign Used',
        status: 'SOLD',
        is_verified: true,
        is_featured: false,
        views_count: 42,
        dealer_id: IDS.dealerAId,
        created_at: '2026-10-04T10:00:00Z',
      },
    ],
    commission_rules: [
      {
        id: 'crule-tier-2',
        name: 'Tier 2 (10M - 20M)',
        min_price: 10000000,
        max_price: 19999999,
        commission_percentage: 1.5,
        fixed_fee: 0,
        currency: 'NGN',
        is_active: true,
        effective_from: '2024-01-01T00:00:00Z',
        effective_until: null,
      },
      {
        id: 'crule-tier-3',
        name: 'Tier 3 (20M - 30M)',
        min_price: 20000000,
        max_price: 29999999,
        commission_percentage: 1.25,
        fixed_fee: 0,
        currency: 'NGN',
        is_active: true,
        effective_from: '2024-01-01T00:00:00Z',
        effective_until: null,
      },
      {
        id: 'crule-tier-5',
        name: 'Tier 5 (50M+)',
        min_price: 50000000,
        max_price: null,
        commission_percentage: 0.8,
        fixed_fee: 0,
        currency: 'NGN',
        is_active: true,
        effective_from: '2024-01-01T00:00:00Z',
        effective_until: null,
      },
    ],
    commission_agreements: [],
    sales: [],
    commissions: [],
    buyer_inquiries: [
      {
        id: 'inq-released-a',
        car_id: IDS.publishedCarAId,
        car_title: '2024 Lexus RX 350 F Sport',
        car_price: 25000000,
        dealer_id: IDS.dealerAId,
        full_name: 'Chidi Okafor',
        phone_number: '+2348011122233',
        email: 'chidi@example.com',
        notes: 'Interested in inspection tomorrow.',
        status: 'new',
        routing_mode: 'dealer_direct',
        dealer_visibility: 'released',
        released_to_dealer_at: '2026-10-05T10:00:00Z',
        created_at: '2026-10-05T10:00:00Z',
      },
      {
        id: 'inq-hidden-a',
        car_id: IDS.publishedCarAId,
        car_title: '2024 Lexus RX 350 F Sport',
        car_price: 25000000,
        dealer_id: IDS.dealerAId,
        full_name: 'Secret Concierge Lead',
        phone_number: '+2348099988877',
        email: 'secret@example.com',
        notes: 'Model B concierge callback request',
        status: 'new',
        routing_mode: 'manifold_concierge',
        dealer_visibility: 'hidden_manifold_managed',
        released_to_dealer_at: null,
        created_at: '2026-10-05T11:00:00Z',
      },
      {
        id: 'inq-released-b',
        car_id: IDS.publishedCarBId,
        car_title: '2023 Mercedes-Benz GLE 450',
        car_price: 58000000,
        dealer_id: IDS.dealerBId,
        full_name: 'Amaka Bello',
        phone_number: '+2348033344455',
        email: 'amaka@example.com',
        notes: 'Can pay cash this week.',
        status: 'new',
        routing_mode: 'dealer_direct',
        dealer_visibility: 'released',
        released_to_dealer_at: '2026-10-05T12:00:00Z',
        created_at: '2026-10-05T12:00:00Z',
      },
    ],
    ai_search_analytics: [
      {
        id: IDS.analyticsId,
        query_text: 'lexus rx 350 lagos',
        parsed_make: 'Lexus',
        parsed_model: 'RX 350',
        parsed_body_type: 'SUV',
        parsed_location: 'Lagos',
        parsed_condition: 'Foreign Used',
        zero_results: false,
        clicked_car_id: null,
        enquiry_converted: false,
      },
      {
        id: 'ffffffff-ffff-4fff-8fff-fffffffffff6',
        query_text: 'john doe private phone 08012345678 porsche gt3',
        parsed_make: 'Porsche',
        parsed_model: '911',
        parsed_body_type: 'Coupe',
        parsed_location: 'Abuja',
        parsed_condition: 'Foreign Used',
        zero_results: true,
        clicked_car_id: null,
        enquiry_converted: false,
      },
    ],
    ai_usage_logs: [],
    ai_feature_settings: [
      {
        module_key: 'vehicle_search',
        display_name: 'Vehicle Intelligence Search',
        description: 'Natural-language search',
        enabled: true,
        model_override: 'gpt-4o-mini',
        max_requests_per_min: 40,
        max_output_tokens: 600,
        monthly_budget_usd: 999,
      },
    ],
    audit_logs: [],
    car_media: [],
    car_images: [],
  };
}

function applyPostgrestFilters(rows: any[], searchParams: URLSearchParams): any[] {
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
      const av = a[col];
      const bv = b[col];
      if (av === bv) return 0;
      if (av === undefined || av === null) return 1;
      if (bv === undefined || bv === null) return -1;
      return (av > bv ? 1 : -1) * (desc ? -1 : 1);
    });
  }

  const limit = searchParams.get('limit');
  if (limit && !Number.isNaN(Number(limit))) {
    result = result.slice(0, Number(limit));
  }

  return result;
}

function projectRowColumns(row: Record<string, any>, selectParam: string | null, db: MockDbState, table: string) {
  if (!selectParam || selectParam.trim() === '*') {
    return { ...row };
  }

  // Handle nested relations used by /api/cars & /api/dealer/cars & /api/sales
  const topFields: string[] = [];
  let buf = '';
  let depth = 0;
  for (const ch of selectParam) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      topFields.push(buf.trim());
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) topFields.push(buf.trim());

  const out: Record<string, any> = {};
  for (const field of topFields) {
    if (field === '*') {
      Object.assign(out, row);
    } else if (field.includes('(')) {
      const relMatch = field.match(/^([a-z0-9_]+)\s*\(([\s\S]*)\)$/i);
      if (relMatch) {
        const rel = relMatch[1];
        if (rel === 'dealers') {
          const dealer = db.dealers.find((d) => String(d.id) === String(row.dealer_id));
          out.dealers = dealer ? { ...dealer } : null;
        } else if (rel === 'cars') {
          const car = db.cars.find((c) => String(c.id) === String(row.car_id));
          out.cars = car ? { ...car } : null;
        } else if (rel === 'car_media') {
          out.car_media = db.car_media.filter((m) => String(m.car_id) === String(row.car_id || row.id));
        } else if (rel === 'car_images') {
          out.car_images = db.car_images.filter((i) => String(i.car_id) === String(row.car_id || row.id));
        }
      }
    } else if (field in row) {
      out[field] = row[field];
    }
  }

  if (table === 'public_dealers' && !('dealer_status' in out)) {
    out.dealer_status = row.dealer_status;
  }

  return out;
}

function installSupabaseFetchMock(dbStateRef: { current: MockDbState }) {
  const originalFetch = globalThis.fetch.bind(globalThis);

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(rawUrl);

    if (url.hostname !== 'mock-phase2a.supabase.co') {
      return originalFetch(input as any, init);
    }

    const db = dbStateRef.current;
    const method = (init?.method || (typeof input !== 'string' && !(input instanceof URL) ? input.method : 'GET')).toUpperCase();
    const headersObj: Record<string, string> = {};
    if (init?.headers) {
      new Headers(init.headers).forEach((v, k) => {
        headersObj[k.toLowerCase()] = v;
      });
    }

    // 1. Supabase Auth verification: /auth/v1/user
    if (url.pathname === '/auth/v1/user') {
      const auth = headersObj.authorization || '';
      const token = auth.replace(/^Bearer\s+/i, '').trim();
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

    // 2. Supabase RPC endpoints: /rest/v1/rpc/<name>
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const fnName = url.pathname.replace('/rest/v1/rpc/', '');
      const body = init?.body ? JSON.parse(String(init.body)) : {};

      if (fnName === 'consume_rate_limit') {
        if (!db.simulateConsumeRateLimitRpc) {
          return new Response(
            JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.consume_rate_limit' }),
            { status: 404, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const decision = db.consumeRateLimitDecision || {
          allowed: true,
          request_count: 1,
          remaining: 10,
        };
        return new Response(
          JSON.stringify({
            ...decision,
            reset_at: new Date(Date.now() + 60_000).toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (fnName === 'admin_finalize_vehicle_sale') {
        if (!db.simulateSaleRpc) {
          return new Response(
            JSON.stringify({
              code: 'PGRST202',
              message: 'Could not find the function public.admin_finalize_vehicle_sale',
            }),
            { status: 404, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const car = db.cars.find((c) => c.id === body.p_car_id);
        if (!car) {
          return new Response(JSON.stringify({ code: 'P0002', message: 'Vehicle not found.' }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const reqStatus = String(body.p_status || 'completed').toLowerCase();
        const hasCompleted = db.sales.some((s) => s.car_id === car.id && s.status === 'completed');
        if (String(car.status).toUpperCase() === 'SOLD' || (reqStatus === 'completed' && hasCompleted)) {
          return new Response(
            JSON.stringify({ code: '23505', message: 'Vehicle already has a finalized completed sale.' }),
            { status: 409, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (reqStatus === 'completed') {
          car.status = 'SOLD';
        }
        const sale = {
          id: body.p_sale_id,
          car_id: car.id,
          car_title: car.title,
          dealer_id: car.dealer_id,
          buyer_name: body.p_buyer_name,
          sale_price: body.p_sale_price,
          status: reqStatus,
        };
        const commStatus = reqStatus === 'cancelled' ? 'cancelled' : 'pending';
        const commission = {
          id: `comm-${body.p_sale_id}`,
          sale_id: body.p_sale_id,
          dealer_id: car.dealer_id,
          commission_type: 'percentage',
          commission_rate: 1.25,
          commission_amount: Math.round((body.p_sale_price * 1.25) / 100),
          currency: 'NGN',
          status: commStatus,
        };
        db.sales.push(sale);
        db.commissions.push(commission);
        db.audit_logs.push({
          user_id: body.p_actor_user_id || null,
          action: 'ADMIN_FINALIZE_SALE',
          entity_type: 'sales',
          entity_id: sale.id,
          details: { actor_user_id: body.p_actor_user_id || null, sale_status: reqStatus },
        });
        return new Response(JSON.stringify({ sale, commission }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (fnName === 'get_public_cars') {
        return new Response(JSON.stringify(db.cars.filter((c) => c.status === 'PUBLISHED')), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (fnName === 'get_dealer_search_analytics_summary') {
        return new Response(
          JSON.stringify(
            db.ai_search_analytics.map((r) => ({
              parsed_make: r.parsed_make || null,
              parsed_model: r.parsed_model || null,
              parsed_body_type: r.parsed_body_type || null,
              parsed_location: r.parsed_location || null,
              parsed_condition: r.parsed_condition || null,
              search_count: 1,
              zero_result_count: r.zero_results ? 1 : 0,
            }))
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (fnName === 'get_public_ai_feature_flags') {
        return new Response(
          JSON.stringify(
            db.ai_feature_settings.map((f) => ({
              module_key: f.module_key,
              display_name: f.display_name,
              description: f.description,
              enabled: f.enabled,
            }))
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify(false), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // 3. PostgREST table/view operations: /rest/v1/<table>
    const table = url.pathname.replace('/rest/v1/', '');
    const acceptHeader = headersObj.accept || '';
    const isSingleObject = acceptHeader.includes('application/vnd.pgrst.object+json');
    const selectParam = url.searchParams.get('select');

    if (table === 'public_cars' && db.simulatePublicCarsDenied) {
      return new Response(
        JSON.stringify({ code: '42501', message: 'permission denied for table cars' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const getTableArray = (name: string): any[] | null => {
      if (name === 'public_dealers') return db.dealers;
      if (name === 'public_cars') return db.cars.filter((c) => c.status === 'PUBLISHED');
      return (db as any)[name] || null;
    };

    const rows = getTableArray(table);
    if (!rows) {
      return new Response(
        JSON.stringify({ code: '42P01', message: `relation "public.${table}" does not exist` }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (
      table === 'buyer_inquiries' &&
      db.simulateInquiryMissingRoutingCols &&
      selectParam &&
      selectParam.includes('routing_mode')
    ) {
      return new Response(
        JSON.stringify({
          code: '42703',
          message: 'column buyer_inquiries.routing_mode does not exist',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (method === 'GET') {
      const filtered = applyPostgrestFilters(rows, url.searchParams).map((r) =>
        projectRowColumns(r, selectParam, db, table)
      );

      if (isSingleObject) {
        if (filtered.length === 0) {
          return new Response(JSON.stringify(null), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify(filtered[0]), {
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
      if (table === 'buyer_inquiries' && db.simulateInquiryMissingRoutingCols) {
        for (const item of items) {
          if ('routing_mode' in item || 'dealer_visibility' in item) {
            return new Response(
              JSON.stringify({
                code: 'PGRST204',
                message: "Could not find the 'routing_mode' column of 'buyer_inquiries'",
              }),
              { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
          }
        }
      }

      const inserted = items.map((item) => {
        const rec = {
          id: item.id || `${table}-${Math.random().toString(36).slice(2, 10)}`,
          created_at: item.created_at || new Date().toISOString(),
          ...item,
        };
        rows.push(rec);
        return rec;
      });

      const bodyOut = isSingleObject ? inserted[0] : inserted;
      return new Response(JSON.stringify(bodyOut), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (method === 'PATCH') {
      const updates = init?.body ? JSON.parse(String(init.body)) : {};
      const matched = applyPostgrestFilters(rows, url.searchParams);
      for (const m of matched) {
        Object.assign(m, updates);
      }
      const projected = matched.map((r) => projectRowColumns(r, selectParam, db, table));
      const bodyOut = isSingleObject ? projected[0] || null : projected;
      return new Response(JSON.stringify(bodyOut), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (method === 'DELETE') {
      const matched = new Set(applyPostgrestFilters(rows, url.searchParams));
      const remaining = rows.filter((r) => !matched.has(r));
      (db as any)[table] = remaining;
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Unsupported mock method' }), { status: 405 });
  }) as typeof fetch;

  return () => {
    globalThis.fetch = originalFetch;
  };
}

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

async function startTestServer(app: express.Express): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as any;
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise((resClose) => {
            server.close(() => resClose());
          }),
      });
    });
  });
}

async function main() {
  const dbRef = { current: createInitialDb() };
  const restoreFetch = installSupabaseFetchMock(dbRef);
  const { createApp } = await import('../server/app');
  const {
    createRateLimiter,
    createSignedRateLimitSessionToken,
    normalizeClientIp,
    resetRateLimitDbBackoff,
  } = await import('../server/middleware/rateLimit');
  const app = createApp();
  const { baseUrl, close } = await startTestServer(app);

  try {
    // ------------------------------------------------------------------------
    // TEST 1: All 5 /migration-sql endpoints require active Admin auth
    // ------------------------------------------------------------------------
    const migrationEndpoints = [
      '/api/ai/migration-sql',
      '/api/dealers/migration-sql',
      '/api/market-intelligence/migration-sql',
      '/api/market-intelligence/agent/migration-sql',
      '/api/world/migration-sql',
    ];

    for (const endpoint of migrationEndpoints) {
      const anonRes = await fetch(`${baseUrl}${endpoint}`);
      assert.equal(anonRes.status, 401, `${endpoint} must reject unauthenticated requests with 401`);

      const playerRes = await fetch(`${baseUrl}${endpoint}`, {
        headers: { Authorization: 'Bearer token-player' },
      });
      assert.equal(playerRes.status, 403, `${endpoint} must reject player users with 403`);

      const dealerRes = await fetch(`${baseUrl}${endpoint}`, {
        headers: { Authorization: 'Bearer token-dealer-a' },
      });
      assert.equal(dealerRes.status, 403, `${endpoint} must reject dealers with 403`);

      const adminRes = await fetch(`${baseUrl}${endpoint}`, {
        headers: { Authorization: 'Bearer token-admin' },
      });
      assert.equal(adminRes.status, 200, `${endpoint} must allow active admins with 200`);
    }
    console.log('✓ Test 1: All 5 /migration-sql endpoints enforce active admin auth (401/403/200)');

    // ------------------------------------------------------------------------
    // TEST 2: Public /api/cars & /api/cars/:slug omit commercial fields & PII
    // ------------------------------------------------------------------------
    const carsRes = await fetch(`${baseUrl}/api/cars`);
    assert.equal(carsRes.status, 200);
    const carsPayload = (await carsRes.json()) as any;
    assert.equal(carsPayload.cars.length, 2, 'Only PUBLISHED cars should appear in public /api/cars');

    const leakedCar = carsPayload.cars.find((c: any) => c.id === IDS.publishedCarAId);
    assert.ok(leakedCar);
    for (const privateField of [
      'minimum_price',
      'cost_price',
      'reserve_price',
      'wholesale_price',
      'private_notes',
      'commission_rate',
    ]) {
      assert.equal(
        leakedCar[privateField],
        undefined,
        `Public /api/cars must never expose ${privateField}`
      );
    }
    assert.equal(leakedCar.dealers?.phone, undefined, 'Public /api/cars must omit dealer phone');
    assert.equal(leakedCar.dealers?.email, undefined, 'Public /api/cars must omit dealer email');
    assert.equal(leakedCar.dealers?.address, undefined, 'Public /api/cars must omit dealer address');

    const detailRes = await fetch(`${baseUrl}/api/cars/2024-lexus-rx350-alpha`);
    assert.equal(detailRes.status, 200);
    const detailPayload = (await detailRes.json()) as any;
    assert.equal(detailPayload.car.minimum_price, undefined);
    assert.equal(detailPayload.car.dealers?.phone, undefined);
    console.log('✓ Test 2: Public /api/cars & /:slug strip commercial fields & dealer PII');

    // ------------------------------------------------------------------------
    // TEST 3: Production client localStorage override guard
    // ------------------------------------------------------------------------
    const supabaseClientTs = readProjectFile('src/lib/supabase.ts');
    assert.ok(
      supabaseClientTs.includes('isProductionEnvironment()') &&
        supabaseClientTs.includes('import.meta.env.PROD') &&
        supabaseClientTs.includes('if (!isProd)'),
      'src/lib/supabase.ts must disable localStorage credential overrides in production builds'
    );
    const modalTs = readProjectFile('src/components/admin/SupabaseSettingsModal.tsx');
    assert.equal(
      /CREATE POLICY[\s\S]*USING\s*\(\s*true\s*\)/i.test(modalTs),
      false,
      'SupabaseSettingsModal must never embed permissive USING (true) policy snippets'
    );
    assert.ok(
      modalTs.includes('isProdLocked'),
      'SupabaseSettingsModal must lock credential overrides in production builds'
    );
    console.log('✓ Test 3: Production localStorage credential override guard & modal SQL hygiene passed');

    // ------------------------------------------------------------------------
    // TEST 4: Rate limiter rejects forged session rotation, enforces HMAC sessions,
    //         resists X-Forwarded-For spoofing, and fails closed (503) when configured
    // ------------------------------------------------------------------------
    const rlApp = express();
    rlApp.set('trust proxy', 1);
    const ipLimiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 2,
      keyPrefix: 'phase2a-ip-test',
      keyMode: 'ip',
    });
    const sessionLimiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 1,
      keyPrefix: 'phase2a-sess-test',
      keyMode: 'session_or_ip',
    });
    const failClosedLimiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 5,
      keyPrefix: 'phase2a-failclosed-test',
      keyMode: 'ip',
      failClosed: true,
    });
    rlApp.get('/ip-test', ipLimiter, (_req, res) => res.json({ ok: true }));
    rlApp.post('/sess-test', sessionLimiter, (_req, res) => res.json({ ok: true }));
    rlApp.post('/failclosed-test', failClosedLimiter, (_req, res) => res.json({ ok: true }));
    const rlServer = await startTestServer(rlApp);

    try {
      // Multi-hop spoofed prefix before trusted proxy IP (rightmost IP 198.51.100.77)
      const r1 = await fetch(`${rlServer.baseUrl}/ip-test`, {
        headers: { 'x-forwarded-for': '8.8.8.8, 198.51.100.77' },
      });
      const r2 = await fetch(`${rlServer.baseUrl}/ip-test`, {
        headers: { 'x-forwarded-for': '9.9.9.9, 198.51.100.77' },
      });
      const r3 = await fetch(`${rlServer.baseUrl}/ip-test`, {
        headers: { 'x-forwarded-for': '1.1.1.1, 198.51.100.77' },
      });
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 429, 'Spoofing X-Forwarded-For prefix must not bypass IP rate limit');
      assert.equal(normalizeClientIp('::ffff:192.0.2.1'), '192.0.2.1');
      assert.equal(normalizeClientIp('::1'), '127.0.0.1');

      // Forged/arbitrary x-manifold-session strings CANNOT rotate quota on session_or_ip
      const forged1 = await fetch(`${rlServer.baseUrl}/sess-test`, {
        method: 'POST',
        headers: { 'x-manifold-session': 'forged-session-A', 'x-forwarded-for': '198.51.100.88' },
      });
      const forged2 = await fetch(`${rlServer.baseUrl}/sess-test`, {
        method: 'POST',
        headers: { 'x-manifold-session': 'forged-session-B', 'x-forwarded-for': '198.51.100.88' },
      });
      assert.equal(forged1.status, 200);
      assert.equal(
        forged2.status,
        429,
        'Unsigned/forged x-manifold-session headers must NOT bypass IP quota on session_or_ip'
      );

      // Valid HMAC-signed token on distinct IP isolates session bucket AND enforces IP bucket
      const signedTok = createSignedRateLimitSessionToken('buyer-session-verified');
      const signedOk = await fetch(`${rlServer.baseUrl}/sess-test`, {
        method: 'POST',
        headers: { 'x-manifold-session': signedTok, 'x-forwarded-for': '198.51.100.89' },
      });
      const signedRepeat = await fetch(`${rlServer.baseUrl}/sess-test`, {
        method: 'POST',
        headers: { 'x-manifold-session': signedTok, 'x-forwarded-for': '198.51.100.90' },
      });
      assert.equal(signedOk.status, 200);
      assert.equal(signedRepeat.status, 429, 'Verified HMAC session token enforces per-session ceiling across IPs');

      // Fail-closed limiter returns 503 when PostgreSQL store is unavailable
      resetRateLimitDbBackoff();
      dbRef.current.simulateConsumeRateLimitRpc = false;
      const fcUnavailableRes = await fetch(`${rlServer.baseUrl}/failclosed-test`, {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.91' },
      });
      assert.equal(
        fcUnavailableRes.status,
        503,
        'failClosed rate limiter must return HTTP 503 when distributed store RPC is unavailable'
      );

      // Distributed PostgreSQL consume_rate_limit RPC enforcement (when enabled)
      resetRateLimitDbBackoff();
      dbRef.current.simulateConsumeRateLimitRpc = true;
      dbRef.current.consumeRateLimitDecision = { allowed: false, request_count: 99, remaining: 0 };
      const rpcBlockedApp = express();
      rpcBlockedApp.set('trust proxy', 1);
      rpcBlockedApp.get(
        '/rpc-check',
        createRateLimiter({ windowMs: 60_000, maxRequests: 10, keyPrefix: 'rpc-only', keyMode: 'ip' }),
        (_req, res) => res.json({ ok: true })
      );
      const rpcServer = await startTestServer(rpcBlockedApp);
      try {
        const rpcRes = await fetch(`${rpcServer.baseUrl}/rpc-check`);
        assert.equal(rpcRes.status, 429, 'PostgreSQL consume_rate_limit RPC deny decision must enforce 429');
      } finally {
        await rpcServer.close();
        dbRef.current.simulateConsumeRateLimitRpc = false;
      }
    } finally {
      await rlServer.close();
    }
    console.log('✓ Test 4: Rate limiter HMAC session integrity, spoof-resistance & fail-closed 503 passed');

    // ------------------------------------------------------------------------
    // TEST 5: POST /api/sales enforces admin auth, ignores forged client rate/dealer,
    //         rejects duplicates, and marks car SOLD
    // ------------------------------------------------------------------------
    const unauthSale = await fetch(`${baseUrl}/api/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        car_id: IDS.publishedCarAId,
        buyer_name: 'Buyer One',
        sale_price: 25000000,
      }),
    });
    assert.equal(unauthSale.status, 401);

    const dealerSale = await fetch(`${baseUrl}/api/sales`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-dealer-a',
      },
      body: JSON.stringify({
        car_id: IDS.publishedCarAId,
        buyer_name: 'Buyer One',
        sale_price: 25000000,
      }),
    });
    assert.equal(dealerSale.status, 403, 'Dealers must NOT finalize sales via POST /api/sales');

    // Legitimate Admin sale with attempted client tampering (dealer_id, commission_rate, commission_amount)
    const adminSaleRes = await fetch(`${baseUrl}/api/sales`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-admin',
      },
      body: JSON.stringify({
        car_id: IDS.publishedCarAId,
        buyer_name: 'Chinedu Eze',
        buyer_phone: '+2348055566677',
        sale_price: 25000000,
        dealer_id: 'forged-dealer-id',
        commission_rate: 0.01,
        commission_amount: 100,
      }),
    });
    assert.equal(adminSaleRes.status, 201);
    const adminSaleJson = (await adminSaleRes.json()) as any;
    assert.equal(adminSaleJson.sale.dealer_id, IDS.dealerAId, 'Server must derive dealer_id from DB car');
    assert.equal(adminSaleJson.commission.commission_rate, 1.25, 'Server must use Tier 3 1.25% from DB');
    assert.equal(adminSaleJson.commission.commission_amount, 312500, 'Server must compute authoritative fee');
    assert.equal(
      dbRef.current.cars.find((c) => c.id === IDS.publishedCarAId)?.status,
      'SOLD',
      'Finalized sale must mark vehicle SOLD'
    );
    assert.ok(
      dbRef.current.audit_logs.some((a) => a.entity_type === 'sales' && a.action === 'ADMIN_FINALIZE_SALE'),
      'Sale must record audit_logs entry with entity_type & details'
    );

    // Duplicate sale attempt on SOLD car must return 409
    const dupSaleRes = await fetch(`${baseUrl}/api/sales`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-admin',
      },
      body: JSON.stringify({
        car_id: IDS.publishedCarAId,
        buyer_name: 'Duplicate Buyer',
        sale_price: 25000000,
      }),
    });
    assert.equal(dupSaleRes.status, 409, 'Already SOLD vehicle must return 409 Conflict');

    // Commission agreement override check on Dealer B car
    dbRef.current.commission_agreements.push({
      id: 'cagr-beta-1',
      dealer_id: IDS.dealerBId,
      custom_percentage: 2.0,
      custom_fixed_fee: 50000,
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
    });
    const agreedSaleRes = await fetch(`${baseUrl}/api/sales`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-admin',
      },
      body: JSON.stringify({
        car_id: IDS.publishedCarBId,
        buyer_name: 'VIP Buyer',
        sale_price: 50000000,
      }),
    });
    assert.equal(agreedSaleRes.status, 201);
    const agreedSaleJson = (await agreedSaleRes.json()) as any;
    assert.equal(agreedSaleJson.commission.commission_rate, 2.0);
    assert.equal(agreedSaleJson.commission.commission_amount, 1050000);
    console.log('✓ Test 5: Authoritative /api/sales commission math, dealer derivation & 409 duplicate guard passed');

    // ------------------------------------------------------------------------
    // TEST 6: commissionService admin write methods fail transparently on DB errors
    // ------------------------------------------------------------------------
    const { supabase: clientSb } = await import('../src/lib/supabase');
    const originalGetSession = clientSb.auth.getSession.bind(clientSb.auth);
    (clientSb.auth as any).getSession = async () => ({
      data: { session: { access_token: 'token-admin' } },
      error: null,
    });

    const realFetchNow = globalThis.fetch.bind(globalThis);
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (rawUrl.startsWith('/api/sales/commission-rules')) {
        return new Response(JSON.stringify({ error: 'Database constraint violation' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return realFetchNow(input as any, init);
    }) as typeof fetch;

    try {
      const { commissionService } = await import('../src/services/commissionService');
      const createErr = await commissionService.createRule({
        name: 'Failing Tier',
        min_price: 1000000,
        max_price: 2000000,
        commission_percentage: 2.0,
      });
      assert.equal(createErr.data, null);
      assert.ok(createErr.error?.includes('Database constraint violation'));

      const updateErr = await commissionService.updateRule('crule-tier-2', { commission_percentage: 1.9 });
      assert.equal(updateErr.data, null);
      assert.ok(updateErr.error?.includes('Database constraint violation'));

      const delOk = await commissionService.deleteRule('crule-tier-2');
      assert.equal(delOk, false, 'deleteRule must return false on server/DB failure (never fake success)');
    } finally {
      globalThis.fetch = realFetchNow;
      (clientSb.auth as any).getSession = originalGetSession;
    }
    console.log('✓ Test 6: commissionService returns explicit failure instead of faking success');

    // ------------------------------------------------------------------------
    // TEST 7: POST /api/inquiries validates input, blocks non-published cars, avoids fake email
    // ------------------------------------------------------------------------
    // Restore car A status to PUBLISHED for enquiry/dealer tests
    dbRef.current.cars.find((c) => c.id === IDS.publishedCarAId).status = 'PUBLISHED';

    const draftEnqRes = await fetch(`${baseUrl}/api/inquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        car_id: IDS.draftCarAId,
        full_name: 'Tunde Bakare',
        phone_number: '+2348012345678',
      }),
    });
    assert.equal(draftEnqRes.status, 404, 'Enquiry on DRAFT car must return 404');

    const validEnqRes = await fetch(`${baseUrl}/api/inquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        car_id: IDS.publishedCarAId,
        full_name: 'Tunde Bakare',
        phone_number: '+2348012345678',
        email: '',
      }),
    });
    assert.equal(validEnqRes.status, 201);
    const createdEnq = (await validEnqRes.json()) as any;
    const storedEnq = dbRef.current.buyer_inquiries.find((i) => i.id === createdEnq.inquiry.id);
    assert.ok(storedEnq);
    assert.equal(storedEnq.email, '', 'Optional blank email must never synthesize concierge-lead@manifold.ng');
    assert.equal(storedEnq.routing_mode, 'manifold_concierge');
    assert.equal(storedEnq.dealer_visibility, 'hidden_manifold_managed');
    assert.equal(
      readProjectFile('src/components/InquiryModal.tsx').includes('concierge-lead@manifold.ng'),
      false
    );
    console.log('✓ Test 7: POST /api/inquiries validation, published-car check & synthetic email removal passed');

    // ------------------------------------------------------------------------
    // TEST 8: /api/dealer/enquiries enforces ownership, hides unreleased leads & normalizes fields
    // ------------------------------------------------------------------------
    const dealerEnqListRes = await fetch(`${baseUrl}/api/dealer/enquiries`, {
      headers: { Authorization: 'Bearer token-dealer-a' },
    });
    assert.equal(dealerEnqListRes.status, 200);
    const dealerEnqPayload = (await dealerEnqListRes.json()) as any;
    assert.equal(dealerEnqPayload.enquiries.length, 1, 'Dealer A must see only released leads on owned cars');
    assert.equal(dealerEnqPayload.enquiries[0].id, 'inq-released-a');
    assert.equal(dealerEnqPayload.enquiries[0].customer_name, 'Chidi Okafor');
    assert.equal(dealerEnqPayload.enquiries[0].customer_phone, '+2348011122233');

    // Cross-dealer PATCH denial
    const crossDealerPatch = await fetch(`${baseUrl}/api/dealer/enquiries/inq-released-b/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-dealer-a',
      },
      body: JSON.stringify({ status: 'contacted' }),
    });
    assert.equal(crossDealerPatch.status, 403, 'Dealer A cannot mutate Dealer B enquiry');

    // Unreleased Model B concierge lead PATCH denial
    const unreleasedPatch = await fetch(`${baseUrl}/api/dealer/enquiries/inq-hidden-a/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-dealer-a',
      },
      body: JSON.stringify({ status: 'contacted' }),
    });
    assert.equal(unreleasedPatch.status, 403, 'Dealer A cannot mutate unreleased concierge enquiry');

    // Legitimate owner PATCH on released lead (plus pre-migration missing-column fallback)
    const ownPatch = await fetch(`${baseUrl}/api/dealer/enquiries/inq-released-a/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-dealer-a',
      },
      body: JSON.stringify({ status: 'contacted' }),
    });
    assert.equal(ownPatch.status, 200);
    dbRef.current.simulateInquiryMissingRoutingCols = true;
    const legacyPatch = await fetch(`${baseUrl}/api/dealer/enquiries/inq-released-a/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-dealer-a',
      },
      body: JSON.stringify({ status: 'qualified' }),
    });
    assert.equal(legacyPatch.status, 200, 'Pre-migration missing routing columns should fall back gracefully');
    dbRef.current.simulateInquiryMissingRoutingCols = false;
    console.log('✓ Test 8: /api/dealer/enquiries isolation, unreleased lead protection & PATCH ownership passed');

    // ------------------------------------------------------------------------
    // TEST 9: /api/dealer/cars & /api/admin/cars auth, ownership & anti-tampering
    // ------------------------------------------------------------------------
    const pendingCarRes = await fetch(`${baseUrl}/api/dealer/cars`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-dealer-pending',
      },
      body: JSON.stringify({ make: 'Toyota', model: 'Corolla', year: 2022, price: 15000000 }),
    });
    assert.equal(pendingCarRes.status, 403, 'Unapproved dealers cannot create vehicles');

    const zeroPriceRes = await fetch(`${baseUrl}/api/dealer/cars`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-dealer-a',
      },
      body: JSON.stringify({ make: 'Toyota', model: 'Corolla', year: 2022, price: 0, isDraft: false }),
    });
    assert.equal(zeroPriceRes.status, 400, 'Publishing with price <= 0 must be rejected');

    const dealerCreateRes = await fetch(`${baseUrl}/api/dealer/cars`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-dealer-a',
      },
      body: JSON.stringify({
        make: 'Toyota',
        model: 'Highlander',
        year: 2024,
        price: 42000000,
        dealer_id: IDS.dealerBId,
        is_verified: true,
        is_featured: true,
        isDraft: false,
      }),
    });
    assert.equal(dealerCreateRes.status, 201);
    const dealerCreatedJson = (await dealerCreateRes.json()) as any;
    assert.equal(dealerCreatedJson.car.dealer_id, IDS.dealerAId, 'Server must override client dealer_id');
    assert.equal(dealerCreatedJson.car.is_verified, false, 'Dealers cannot self-grant is_verified');
    assert.equal(dealerCreatedJson.car.is_featured, false, 'Dealers cannot self-grant is_featured');

    const crossEditRes = await fetch(`${baseUrl}/api/dealer/cars/${IDS.publishedCarBId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-dealer-a',
      },
      body: JSON.stringify({ price: 10000000 }),
    });
    assert.equal(crossEditRes.status, 403, 'Cross-dealer car edit must be denied');

    const soldEditRes = await fetch(`${baseUrl}/api/dealer/cars/${IDS.soldCarAId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-dealer-a',
      },
      body: JSON.stringify({ price: 15000000 }),
    });
    assert.equal(soldEditRes.status, 409, 'Dealers cannot edit SOLD vehicles');

    const nonAdminCarPost = await fetch(`${baseUrl}/api/admin/cars`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-dealer-a',
      },
      body: JSON.stringify({ make: 'Lexus', model: 'GX 460', year: 2024, price: 65000000, status: 'PUBLISHED' }),
    });
    assert.equal(nonAdminCarPost.status, 403);

    const adminCarPost = await fetch(`${baseUrl}/api/admin/cars`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-admin',
      },
      body: JSON.stringify({ make: 'Lexus', model: 'GX 460', year: 2024, price: 65000000, status: 'PUBLISHED' }),
    });
    assert.equal(adminCarPost.status, 201);
    console.log('✓ Test 9: Dealer & Admin vehicle CRUD authorization, price validation & field locking passed');

    // ------------------------------------------------------------------------
    // TEST 10: POST /api/ai/search/event validates clickedCarId via service_role
    // ------------------------------------------------------------------------
    const badSearchEvent = await fetch(`${baseUrl}/api/ai/search/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        analyticsId: IDS.analyticsId,
        clickedCarId: IDS.draftCarAId,
      }),
    });
    assert.equal(badSearchEvent.status, 400, 'Search event must reject non-PUBLISHED or missing car ID');

    const okSearchEvent = await fetch(`${baseUrl}/api/ai/search/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        analyticsId: IDS.analyticsId,
        clickedCarId: IDS.publishedCarAId,
        enquiryConverted: true,
      }),
    });
    assert.equal(okSearchEvent.status, 200);
    const okSearchJson = (await okSearchEvent.json()) as any;
    assert.equal(okSearchJson.updated, true);
    console.log('✓ Test 10: /api/ai/search/event clickedCarId verification & analytics update passed');

    // ------------------------------------------------------------------------
    // TEST 11: Hardening SQL file & UI regression hygiene checks
    // ------------------------------------------------------------------------
    const phase2aHardeningSql = readProjectFile('src/db/phase2a-server-authority-hardening.sql');
    for (const token of [
      'CREATE TABLE IF NOT EXISTS public.api_rate_limits',
      'CREATE OR REPLACE FUNCTION public.consume_rate_limit',
      'CREATE OR REPLACE FUNCTION public.admin_finalize_vehicle_sale',
      'REVOKE ALL ON public.buyer_inquiries FROM PUBLIC, anon, authenticated',
      'GRANT UPDATE (status, updated_at) ON public.buyer_inquiries TO authenticated',
      'CREATE VIEW public.public_cars WITH (security_invoker = true)',
      'GRANT ALL ON public.ai_usage_logs TO service_role',
      'GRANT ALL ON public.ai_search_analytics TO service_role',
    ]) {
      assert.ok(
        phase2aHardeningSql.includes(token),
        `phase2a-server-authority-hardening.sql must contain: ${token}`
      );
    }

    const adminDashboardTs = readProjectFile('src/pages/admin/AdminDashboardPage.tsx');
    assert.equal(
      adminDashboardTs.includes('2.5% brokerage'),
      false,
      'AdminDashboardPage must not advertise stale hardcoded 2.5% brokerage copy'
    );
    console.log('✓ Test 11: SQL migration coverage & UI copy hygiene checks passed');

    // ------------------------------------------------------------------------
    // TEST 12: Phase 2A.1 RPC sales state machine, public_cars fallback,
    //          AI usage service_role isolation & dealer analytics privacy
    // ------------------------------------------------------------------------
    // 12A. RPC sales path passes p_actor_user_id and respects pending / cancelled / completed
    dbRef.current.simulateSaleRpc = true;
    dbRef.current.cars.find((c) => c.id === IDS.publishedCarAId).status = 'PUBLISHED';
    dbRef.current.sales = dbRef.current.sales.filter((s) => s.car_id !== IDS.publishedCarAId);

    const pendingSaleRes = await fetch(`${baseUrl}/api/sales`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-admin',
      },
      body: JSON.stringify({
        car_id: IDS.publishedCarAId,
        buyer_name: 'Pending Buyer',
        sale_price: 25000000,
        status: 'pending',
      }),
    });
    assert.equal(pendingSaleRes.status, 201);
    const pendingSaleJson = (await pendingSaleRes.json()) as any;
    assert.equal(pendingSaleJson.sale.status, 'pending');
    assert.equal(pendingSaleJson.commission.status, 'pending');
    assert.equal(
      dbRef.current.cars.find((c) => c.id === IDS.publishedCarAId)?.status,
      'PUBLISHED',
      'Pending sale must NOT mark vehicle SOLD'
    );

    const cancelledSaleRes = await fetch(`${baseUrl}/api/sales`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-admin',
      },
      body: JSON.stringify({
        car_id: IDS.publishedCarAId,
        buyer_name: 'Cancelled Buyer',
        sale_price: 25000000,
        status: 'cancelled',
      }),
    });
    assert.equal(cancelledSaleRes.status, 201);
    const cancelledSaleJson = (await cancelledSaleRes.json()) as any;
    assert.equal(cancelledSaleJson.sale.status, 'cancelled');
    assert.equal(cancelledSaleJson.commission.status, 'cancelled');
    assert.equal(
      dbRef.current.cars.find((c) => c.id === IDS.publishedCarAId)?.status,
      'PUBLISHED',
      'Cancelled sale must NOT mark vehicle SOLD'
    );

    const completedRpcSaleRes = await fetch(`${baseUrl}/api/sales`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-admin',
      },
      body: JSON.stringify({
        car_id: IDS.publishedCarAId,
        buyer_name: 'Final Buyer',
        sale_price: 25000000,
        status: 'completed',
      }),
    });
    assert.equal(completedRpcSaleRes.status, 201);
    assert.ok(
      dbRef.current.audit_logs.some(
        (a) => a.action === 'ADMIN_FINALIZE_SALE' && a.details?.actor_user_id === IDS.adminUid
      ),
      'RPC sale must pass p_actor_user_id into audit log'
    );
    dbRef.current.simulateSaleRpc = false;

    // 12B. public_cars 42501 fallback via get_public_cars() RPC preserves public /api/cars
    dbRef.current.cars.find((c) => c.id === IDS.publishedCarAId).status = 'PUBLISHED';
    dbRef.current.simulatePublicCarsDenied = true;
    const rpcCarsRes = await fetch(`${baseUrl}/api/cars`);
    assert.equal(rpcCarsRes.status, 200, '/api/cars must recover via get_public_cars() RPC on 42501');
    const rpcCarsJson = (await rpcCarsRes.json()) as any;
    assert.ok(Array.isArray(rpcCarsJson.cars) && rpcCarsJson.cars.length >= 1);
    assert.equal(rpcCarsJson.cars[0].minimum_price, undefined);
    dbRef.current.simulatePublicCarsDenied = false;

    // 12C. Dealer Market Intelligence uses get_dealer_search_analytics_summary() with zero query_text leak
    const { generateMarketIntelligenceInsights } = await import(
      '../server/services/ai/marketIntelligenceService'
    );
    const { getSupabaseClient } = await import('../server/lib/supabaseServer');
    const dealerClient = getSupabaseClient('Bearer token-dealer-a');
    const dealerInsights = await generateMarketIntelligenceInsights({
      role: 'dealer',
      dealerId: IDS.dealerAId,
      dealerBusinessName: 'Alpha Motors Lekki',
      includeAiSummary: false,
      supabase: dealerClient,
    });
    assert.equal(
      dealerInsights.internalPlatformData.topUnmetQueries.length,
      0,
      'Dealer market intelligence must NOT expose raw buyer query_text strings'
    );
    assert.ok(
      dealerInsights.internalPlatformData.searchVolumeTracked >= 2,
      'Dealer market intelligence must still receive grouped search demand volume from RPC'
    );
    assert.equal(
      JSON.stringify(dealerInsights).includes('john doe private phone'),
      false,
      'Raw search query PII must never appear in dealer insights payload'
    );

    // 12D. aiUsageService: recordAiUsage requires service_role & non-admin getModuleSetting hides monthly_budget_usd
    const { recordAiUsage, getModuleSetting } = await import('../server/services/ai/aiUsageService');
    const prevSrk = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      const skipped = await recordAiUsage({
        request_id: 'ai_test_no_srk',
        user_role: 'anonymous',
        feature_module: 'vehicle_search',
        model: 'gpt-4o-mini',
        input_tokens: 10,
        output_tokens: 10,
        total_tokens: 20,
        latency_ms: 50,
        success: true,
      });
      assert.equal(skipped.recorded, false);
      assert.equal(skipped.error, 'SUPABASE_SERVICE_ROLE_KEY_MISSING');

      const publicSetting = await getModuleSetting('vehicle_search', dealerClient, { isAdmin: false });
      assert.equal(publicSetting.monthly_budget_usd, 0);
      assert.equal(publicSetting.model_override, null);
    } finally {
      if (prevSrk !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevSrk;
    }

    console.log('✓ Test 12: Phase 2A.1 RPC sale state machine, public_cars RPC fallback & AI privacy passed');

    console.log('\nALL PHASE 2A & 2A.1 SERVER-AUTHORITY & APPLICATION HARDENING TESTS PASSED.');
  } finally {
    await close();
    restoreFetch();
  }
}

main().catch((err) => {
  console.error('Phase 2A hardening test failed:', err);
  process.exit(1);
});
