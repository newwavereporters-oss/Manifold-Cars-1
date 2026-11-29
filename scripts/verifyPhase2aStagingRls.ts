import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

/**
 * Automated STAGING verification runner for Phase 2A PostgreSQL RLS & auth.
 *
 * Strictly requires STAGING_SUPABASE_URL + STAGING_SUPABASE_ANON_KEY +
 * STAGING_SUPABASE_SERVICE_ROLE_KEY so it NEVER executes against production
 * unless explicitly directed at a staging project.
 */

function signStagingJwt(payload: Record<string, unknown>, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

async function main() {
  const url = process.env.STAGING_SUPABASE_URL?.trim();
  const anonKey = process.env.STAGING_SUPABASE_ANON_KEY?.trim();
  const serviceKey = process.env.STAGING_SUPABASE_SERVICE_ROLE_KEY?.trim();
  const jwtSecret = process.env.STAGING_SUPABASE_JWT_SECRET?.trim();

  if (!url || !anonKey || !serviceKey) {
    console.log(
      [
        'Skipping live staging RLS check because STAGING_SUPABASE_URL /',
        'STAGING_SUPABASE_ANON_KEY / STAGING_SUPABASE_SERVICE_ROLE_KEY are not set.',
        '',
        'To run real PostgreSQL RLS verification against a staging database:',
        '  1. Execute src/db/security-hardening-phase2a.sql in your staging Supabase SQL Editor.',
        '  2. Run the transactional PostgreSQL test suite in staging SQL Editor or psql:',
        `     ${path.join('src', 'db', 'tests', 'phase2a_rls_verification.sql')}`,
        '  3. Optionally run this HTTP/PostgREST staging verifier with:',
        '     STAGING_SUPABASE_URL=... STAGING_SUPABASE_ANON_KEY=... STAGING_SUPABASE_SERVICE_ROLE_KEY=... STAGING_SUPABASE_JWT_SECRET=... npx tsx scripts/verifyPhase2aStagingRls.ts',
      ].join('\n')
    );
    return;
  }

  // Verify local transactional SQL test script exists
  const sqlSuitePath = path.join(process.cwd(), 'src/db/tests/phase2a_rls_verification.sql');
  assert.ok(fs.existsSync(sqlSuitePath), 'Missing src/db/tests/phase2a_rls_verification.sql');

  const anonClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Anon must be denied public.dealers, public.admin_users, public.audit_logs, public.profiles
  for (const restrictedTable of ['dealers', 'admin_users', 'audit_logs', 'profiles']) {
    const res = await anonClient.from(restrictedTable).select('*').limit(1);
    assert.ok(
      res.error !== null,
      `Expected anon SELECT on ${restrictedTable} to fail, got data: ${JSON.stringify(res.data)}`
    );
  }

  // 2. Anon must be able to read public.public_dealers without PII fields
  const dirRes = await anonClient.from('public_dealers').select('*').limit(5);
  assert.equal(dirRes.error, null, `Expected public_dealers SELECT to succeed: ${dirRes.error?.message}`);
  for (const row of dirRes.data || []) {
    assert.equal((row as any).phone, undefined);
    assert.equal((row as any).email, undefined);
    assert.equal((row as any).address, undefined);
  }

  // 3. Anon must never read unpublished cars
  const draftCarsRes = await anonClient.from('cars').select('id, status').neq('status', 'PUBLISHED').limit(5);
  assert.equal(draftCarsRes.error, null);
  assert.equal((draftCarsRes.data || []).length, 0, 'Anon must never see non-PUBLISHED cars');

  // 4. If JWT secret is configured, verify authenticated JWT persona enforcement
  if (jwtSecret) {
    const now = Math.floor(Date.now() / 1000);
    const randomPlayerJwt = signStagingJwt(
      {
        aud: 'authenticated',
        role: 'authenticated',
        sub: crypto.randomUUID(),
        email: 'player-probe@example.invalid',
        iat: now,
        exp: now + 300,
      },
      jwtSecret
    );
    const playerClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${randomPlayerJwt}` } },
    });

    const isAdminRes = await playerClient.rpc('is_active_admin');
    assert.equal(isAdminRes.data, false, 'Authenticated non-admin JWT must get is_active_admin() = false');
  }

  console.log('✓ Live staging PostgREST Phase 2A RLS smoke checks passed.');
}

main().catch((err) => {
  console.error('Staging Phase 2A RLS verification failed:', err);
  process.exit(1);
});
