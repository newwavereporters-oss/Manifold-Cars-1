import crypto from 'node:crypto';
import { Router } from 'express';
import type { Response } from 'express';
import { z } from 'zod';
import { getSupabaseAdminClient, getSupabaseClient } from '../lib/supabaseServer.js';
import {
  optionalAuth,
  requireAdmin,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { standardApiLimiter } from '../middleware/rateLimit.js';

const router = Router();

const CreateSaleSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  car_id: z.string().trim().min(1, 'Vehicle ID is required.'),
  buyer_name: z.string().trim().min(2, 'Buyer name is required.').max(160),
  buyer_phone: z.string().trim().max(40).optional().default(''),
  buyer_email: z.string().trim().max(160).optional().default(''),
  sale_price: z.number().finite().positive('Sale price must be greater than zero.'),
  status: z.enum(['pending', 'completed', 'cancelled']).optional().default('completed'),
  notes: z.string().trim().max(500).optional(),
});

const CommissionRuleInputSchema = z.object({
  name: z.string().trim().min(2, 'Rule name is required.').max(120),
  min_price: z.number().finite().min(0, 'Minimum price cannot be negative.'),
  max_price: z.number().finite().positive().nullable().optional().default(null),
  commission_percentage: z.number().finite().min(0).max(100),
  fixed_fee: z.number().finite().min(0).optional().default(0),
  currency: z.string().trim().min(3).max(8).optional().default('NGN'),
  is_active: z.boolean().optional().default(true),
  effective_from: z.string().trim().optional(),
  effective_until: z.string().trim().nullable().optional().default(null),
});

const CommissionRulePatchSchema = CommissionRuleInputSchema.partial();

function isMissingColumnOrRpcError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST202' ||
    code === '42883' ||
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find') ||
    msg.includes('does not exist')
  );
}

function mapCommissionRuleRow(row: any) {
  return {
    id: row.id,
    name: row.name || 'Standard Tier',
    min_price: Number(row.min_price) || 0,
    max_price: row.max_price !== null && row.max_price !== undefined ? Number(row.max_price) : null,
    commission_percentage: Number(row.commission_percentage ?? 0),
    fixed_fee: Number(row.fixed_fee) || 0,
    currency: row.currency || 'NGN',
    is_active: Boolean(row.is_active ?? row.active ?? true),
    effective_from: row.effective_from || new Date().toISOString(),
    effective_until: row.effective_until || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function resolveAuthoritativeCommission(params: {
  db: any;
  dealerId: string | null;
  salePrice: number;
}): Promise<{
  ok: true;
  commissionType: 'percentage' | 'fixed';
  commissionRate: number;
  fixedFee: number;
  commissionAmount: number;
  netDealerProceeds: number;
  ruleId: string | null;
  ruleName: string;
} | {
  ok: false;
  status: number;
  error: string;
}> {
  const { db, dealerId, salePrice } = params;

  // 1. Check for dealer-specific active commercial/commission agreement first (Phase 2A forward compatibility)
  if (dealerId) {
    try {
      const now = new Date();
      const { data: agreements, error: agreementErr } = await db
        .from('commission_agreements')
        .select('*')
        .eq('dealer_id', dealerId)
        .order('created_at', { ascending: false });

      if (!agreementErr && Array.isArray(agreements)) {
        const agreementRow = agreements.find((row: any) => {
          const activeFlag =
            row.status !== undefined
              ? String(row.status).toLowerCase() === 'active'
              : Boolean(row.is_active ?? row.active ?? true);
          if (!activeFlag) return false;
          if (row.effective_from && new Date(row.effective_from) > now) return false;
          if (row.effective_until && new Date(row.effective_until) < now) return false;
          return true;
        });

        if (agreementRow) {
          const pct = Number(
            agreementRow.custom_percentage ??
              agreementRow.commission_percentage ??
              agreementRow.rate_percentage ??
              0
          );
          const flat = Number(
            agreementRow.custom_fixed_fee ??
              agreementRow.fixed_fee ??
              agreementRow.flat_fee ??
              0
          );
          const amount = Math.round((salePrice * pct) / 100) + Math.round(flat);
          return {
            ok: true,
            commissionType: pct > 0 ? 'percentage' : 'fixed',
            commissionRate: pct,
            fixedFee: flat,
            commissionAmount: amount,
            netDealerProceeds: Math.max(0, salePrice - amount),
            ruleId: agreementRow.id || null,
            ruleName: agreementRow.agreement_name || 'Dealer Commission Agreement',
          };
        }
      }
    } catch {
      // commission_agreements table is optional in Phase 2A; proceed to commission_rules
    }
  }

  // 2. Resolve matching tier from public.commission_rules
  const { data: rules, error: rulesErr } = await db
    .from('commission_rules')
    .select('*')
    .order('min_price', { ascending: true });

  if (rulesErr) {
    return {
      ok: false,
      status: 502,
      error: `Unable to resolve authoritative commission rules: ${rulesErr.message}`,
    };
  }

  const now = new Date();
  const activeRules = (rules || []).filter((r: any) => {
    const activeFlag = Boolean(r.is_active ?? r.active ?? true);
    if (!activeFlag) return false;
    if (r.currency && String(r.currency).toUpperCase() !== 'NGN') return false;
    if (r.effective_from && new Date(r.effective_from) > now) return false;
    if (r.effective_until && new Date(r.effective_until) < now) return false;
    return true;
  });

  const matchingRule = activeRules.find((r: any) => {
    const minP = Number(r.min_price) || 0;
    const maxP = r.max_price !== null && r.max_price !== undefined ? Number(r.max_price) : null;
    if (salePrice < minP) return false;
    if (maxP !== null && salePrice > maxP) return false;
    return true;
  });

  if (!matchingRule) {
    return {
      ok: false,
      status: 400,
      error:
        'No active commission rule matches this sale price. Configure a matching bracket in Commission Control before finalizing.',
    };
  }

  const pct = Number(matchingRule.commission_percentage ?? 0);
  const fixedFee = Number(matchingRule.fixed_fee) || 0;
  const commissionAmount = Math.round((salePrice * pct) / 100) + Math.round(fixedFee);

  return {
    ok: true,
    commissionType: pct > 0 ? 'percentage' : 'fixed',
    commissionRate: pct,
    fixedFee,
    commissionAmount,
    netDealerProceeds: Math.max(0, salePrice - commissionAmount),
    ruleId: matchingRule.id || null,
    ruleName: matchingRule.name || 'Commission Tier',
  };
}

async function writeAuditLog(
  db: any,
  entry: {
    actorUserId: string;
    action: string;
    targetTable: string;
    targetId: string;
    metadata?: Record<string, unknown>;
  }
) {
  try {
    await db.from('audit_logs').insert({
      user_id: entry.actorUserId,
      action: entry.action,
      entity_type: entry.targetTable,
      entity_id: entry.targetId,
      details: entry.metadata || {},
    });
  } catch {
    // Non-blocking audit log attempt when audit_logs schema varies
  }
}

router.get('/', requireAdmin, standardApiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const db = getSupabaseAdminClient() ?? req.auth?.supabase;
  if (!db) {
    res.status(503).json({ error: 'Database service unavailable.' });
    return;
  }

  const { data, error } = await db
    .from('sales')
    .select('id, car_id, dealer_id, buyer_name, buyer_phone, buyer_email, sale_price, status, sale_date, created_at, cars (title), dealers (name, business_name)')
    .order('sale_date', { ascending: false });

  if (error) {
    res.status(502).json({ error: `Failed to load sales: ${error.message}` });
    return;
  }

  const sales = (data || []).map((row: any) => ({
    id: row.id,
    car_id: row.car_id,
    car_title: row.cars?.title || 'Sold Vehicle',
    dealer_id: row.dealer_id,
    buyer_name: row.buyer_name,
    buyer_phone: row.buyer_phone,
    buyer_email: row.buyer_email,
    sale_price: Number(row.sale_price) || 0,
    status: row.status || 'completed',
    sale_date: row.sale_date || row.created_at || new Date().toISOString(),
    created_at: row.created_at || new Date().toISOString(),
  }));

  res.json({ sales });
});

router.get(
  '/commissions',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!db) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const { data, error } = await db
      .from('commissions')
      .select('id, sale_id, dealer_id, commission_type, commission_rate, commission_amount, currency, status, paid_at, created_at')
      .order('created_at', { ascending: false });

    if (error) {
      res.status(502).json({ error: `Failed to load commissions: ${error.message}` });
      return;
    }

    const commissions = (data || []).map((row: any) => ({
      id: row.id,
      sale_id: row.sale_id,
      dealer_id: row.dealer_id,
      commission_type: row.commission_type || 'percentage',
      commission_rate: Number(row.commission_rate ?? 0),
      commission_amount: Number(row.commission_amount ?? 0),
      currency: row.currency || 'NGN',
      status: row.status || 'pending',
      paid_at: row.paid_at,
      created_at: row.created_at || new Date().toISOString(),
    }));

    res.json({ commissions });
  }
);

router.post('/', requireAdmin, standardApiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = CreateSaleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid sale payload.' });
    return;
  }

  const db = getSupabaseAdminClient() ?? req.auth?.supabase;
  if (!db || !req.auth?.user) {
    res.status(503).json({ error: 'Database or admin authentication context unavailable.' });
    return;
  }

  const salePrice = Math.round(parsed.data.sale_price);
  const saleId = parsed.data.id || `sale-${crypto.randomUUID()}`;
  const saleDateIso = new Date().toISOString();

  // 1. Verify car exists & resolve authoritative dealer ownership
  const { data: carRow, error: carErr } = await db
    .from('cars')
    .select('id, title, price, dealer_id, status')
    .eq('id', parsed.data.car_id)
    .maybeSingle();

  if (carErr) {
    res.status(502).json({ error: `Unable to verify vehicle record: ${carErr.message}` });
    return;
  }
  if (!carRow) {
    res.status(404).json({ error: 'Vehicle not found.' });
    return;
  }
  if (String(carRow.status || '').trim().toUpperCase() === 'SOLD') {
    res.status(409).json({ error: 'This vehicle is already marked as SOLD.' });
    return;
  }

  const authoritativeDealerId = carRow.dealer_id ? String(carRow.dealer_id) : null;

  // 2. Attempt atomic transactional PostgreSQL RPC if installed
  const { data: rpcData, error: rpcError } = await db.rpc('admin_finalize_vehicle_sale', {
    p_sale_id: saleId,
    p_car_id: carRow.id,
    p_buyer_name: parsed.data.buyer_name,
    p_buyer_phone: parsed.data.buyer_phone || '',
    p_buyer_email: parsed.data.buyer_email || '',
    p_sale_price: salePrice,
    p_status: parsed.data.status,
    p_actor_user_id: req.auth.user.id,
  });

  if (!rpcError && rpcData) {
    res.status(201).json({
      sale: rpcData.sale || {
        id: saleId,
        car_id: carRow.id,
        car_title: carRow.title,
        dealer_id: authoritativeDealerId,
        buyer_name: parsed.data.buyer_name,
        buyer_phone: parsed.data.buyer_phone,
        buyer_email: parsed.data.buyer_email,
        sale_price: salePrice,
        status: parsed.data.status,
        sale_date: saleDateIso,
        created_at: saleDateIso,
      },
      commission: rpcData.commission || null,
      authority: 'postgres_rpc',
    });
    return;
  }

  if (rpcError) {
    const code = String(rpcError.code || '').toUpperCase();
    if (code === 'P0002') {
      res.status(404).json({ error: rpcError.message || 'Vehicle not found.' });
      return;
    }
    if (code === '23505') {
      res.status(409).json({ error: rpcError.message || 'This vehicle already has a completed sale.' });
      return;
    }
    if (code === '42501') {
      res.status(403).json({ error: rpcError.message || 'Administrator authorization required.' });
      return;
    }
    if (code === '22023' || code === '22P02') {
      res.status(400).json({ error: rpcError.message || 'Invalid sale parameters.' });
      return;
    }
    if (!isMissingColumnOrRpcError(rpcError)) {
      res.status(400).json({ error: rpcError.message || 'Sale finalization failed.' });
      return;
    }
  }

  // 3. Server-side authoritative calculation & compensated write sequence (when RPC migration not yet applied)
  const { data: existingCompletedSales } = await db
    .from('sales')
    .select('id, status')
    .eq('car_id', carRow.id)
    .eq('status', 'completed')
    .limit(1);

  if (Array.isArray(existingCompletedSales) && existingCompletedSales.length > 0) {
    res.status(409).json({ error: 'A completed sale already exists for this vehicle.' });
    return;
  }

  const calc = await resolveAuthoritativeCommission({
    db,
    dealerId: authoritativeDealerId,
    salePrice,
  });
  if (!calc.ok) {
    res.status(calc.status).json({ error: calc.error });
    return;
  }

  const commissionStatus = parsed.data.status === 'cancelled' ? 'cancelled' : 'pending';

  const { error: saleInsertErr } = await db.from('sales').insert({
    id: saleId,
    car_id: carRow.id,
    dealer_id: authoritativeDealerId,
    buyer_name: parsed.data.buyer_name,
    buyer_phone: parsed.data.buyer_phone || '',
    buyer_email: parsed.data.buyer_email || '',
    sale_price: salePrice,
    status: parsed.data.status,
    sale_date: saleDateIso,
  });

  if (saleInsertErr) {
    res.status(502).json({ error: `Failed to record sale: ${saleInsertErr.message}` });
    return;
  }

  const commissionId = `comm-${saleId}`;
  const { error: commInsertErr } = await db.from('commissions').insert({
    id: commissionId,
    sale_id: saleId,
    dealer_id: authoritativeDealerId,
    commission_type: calc.commissionType,
    commission_rate: calc.commissionRate,
    commission_amount: calc.commissionAmount,
    currency: 'NGN',
    status: commissionStatus,
  });

  if (commInsertErr) {
    await db.from('sales').delete().eq('id', saleId);
    res.status(502).json({ error: `Failed to persist commission ledger: ${commInsertErr.message}` });
    return;
  }

  if (parsed.data.status === 'completed') {
    const { error: carUpdateErr } = await db
      .from('cars')
      .update({ status: 'SOLD', updated_at: new Date().toISOString() })
      .eq('id', carRow.id);

    if (carUpdateErr) {
      await db.from('commissions').delete().eq('id', commissionId);
      await db.from('sales').delete().eq('id', saleId);
      res.status(502).json({ error: `Failed to mark vehicle as SOLD: ${carUpdateErr.message}` });
      return;
    }
  }

  await writeAuditLog(db, {
    actorUserId: req.auth.user.id,
    action: 'ADMIN_FINALIZE_SALE',
    targetTable: 'sales',
    targetId: saleId,
    metadata: {
      actor_user_id: req.auth.user.id,
      car_id: carRow.id,
      dealer_id: authoritativeDealerId,
      sale_status: parsed.data.status,
      sale_price: salePrice,
      commission_rate: calc.commissionRate,
      commission_amount: calc.commissionAmount,
      commission_status: commissionStatus,
      net_dealer_proceeds: calc.netDealerProceeds,
      rule_name: calc.ruleName,
    },
  });

  res.status(201).json({
    sale: {
      id: saleId,
      car_id: carRow.id,
      car_title: carRow.title,
      dealer_id: authoritativeDealerId,
      buyer_name: parsed.data.buyer_name,
      buyer_phone: parsed.data.buyer_phone || '',
      buyer_email: parsed.data.buyer_email || '',
      sale_price: salePrice,
      status: parsed.data.status,
      sale_date: saleDateIso,
      created_at: saleDateIso,
    },
    commission: {
      id: commissionId,
      sale_id: saleId,
      dealer_id: authoritativeDealerId,
      commission_type: calc.commissionType,
      commission_rate: calc.commissionRate,
      commission_amount: calc.commissionAmount,
      currency: 'NGN',
      status: commissionStatus,
      created_at: saleDateIso,
    },
    authority: 'server_route',
  });
});

router.get(
  '/commission-rules',
  optionalAuth,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const db = getSupabaseAdminClient() ?? req.auth?.supabase ?? getSupabaseClient();
    if (!db) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const { data, error } = await db
      .from('commission_rules')
      .select('*')
      .order('min_price', { ascending: true });

    if (error) {
      res.status(502).json({ error: `Failed to fetch commission rules: ${error.message}` });
      return;
    }

    res.json({ rules: (data || []).map(mapCommissionRuleRow) });
  }
);

router.post(
  '/commission-rules',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = CommissionRuleInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid commission rule payload.' });
      return;
    }

    if (
      parsed.data.max_price !== null &&
      parsed.data.max_price !== undefined &&
      parsed.data.max_price <= parsed.data.min_price
    ) {
      res.status(400).json({ error: 'Maximum price must be greater than minimum price.' });
      return;
    }

    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!db || !req.auth?.user) {
      res.status(503).json({ error: 'Database or admin authentication context unavailable.' });
      return;
    }

    const payload = {
      id: `crule-${crypto.randomUUID()}`,
      name: parsed.data.name,
      min_price: parsed.data.min_price,
      max_price: parsed.data.max_price ?? null,
      commission_percentage: parsed.data.commission_percentage,
      fixed_fee: parsed.data.fixed_fee,
      currency: parsed.data.currency,
      is_active: parsed.data.is_active,
      effective_from: parsed.data.effective_from || new Date().toISOString(),
      effective_until: parsed.data.effective_until ?? null,
    };

    let { data, error } = await db.from('commission_rules').insert(payload).select().single();

    if (
      error &&
      (error.code === '42703' || error.code === 'PGRST204' || /is_active/i.test(error.message || ''))
    ) {
      const { is_active, ...rest } = payload;
      const retry = await db
        .from('commission_rules')
        .insert({ ...rest, active: is_active })
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      res.status(502).json({ error: error?.message || 'Failed to persist commission rule.' });
      return;
    }

    await writeAuditLog(db, {
      actorUserId: req.auth.user.id,
      action: 'ADMIN_CREATE_COMMISSION_RULE',
      targetTable: 'commission_rules',
      targetId: data.id,
      metadata: payload,
    });

    res.status(201).json({ rule: mapCommissionRuleRow(data) });
  }
);

router.patch(
  '/commission-rules/:id',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const ruleId = String(req.params.id || '').trim();
    if (!ruleId) {
      res.status(400).json({ error: 'Rule ID is required.' });
      return;
    }

    const parsed = CommissionRulePatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid commission rule updates.' });
      return;
    }

    if (
      parsed.data.min_price !== undefined &&
      parsed.data.max_price !== null &&
      parsed.data.max_price !== undefined &&
      parsed.data.max_price <= parsed.data.min_price
    ) {
      res.status(400).json({ error: 'Maximum price must be greater than minimum price.' });
      return;
    }

    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!db || !req.auth?.user) {
      res.status(503).json({ error: 'Database or admin authentication context unavailable.' });
      return;
    }

    const updatePayload: Record<string, unknown> = {
      ...parsed.data,
      updated_at: new Date().toISOString(),
    };

    let { data, error } = await db
      .from('commission_rules')
      .update(updatePayload)
      .eq('id', ruleId)
      .select()
      .maybeSingle();

    if (
      error &&
      updatePayload.is_active !== undefined &&
      (error.code === '42703' || error.code === 'PGRST204' || /is_active/i.test(error.message || ''))
    ) {
      const { is_active, ...rest } = updatePayload;
      const retry = await db
        .from('commission_rules')
        .update({ ...rest, active: is_active })
        .eq('id', ruleId)
        .select()
        .maybeSingle();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      res.status(502).json({ error: error.message || 'Failed to update commission rule.' });
      return;
    }

    if (!data) {
      res.status(404).json({ error: 'Commission rule not found.' });
      return;
    }

    await writeAuditLog(db, {
      actorUserId: req.auth.user.id,
      action: 'ADMIN_UPDATE_COMMISSION_RULE',
      targetTable: 'commission_rules',
      targetId: ruleId,
      metadata: updatePayload,
    });

    res.json({ rule: mapCommissionRuleRow(data) });
  }
);

router.delete(
  '/commission-rules/:id',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const ruleId = String(req.params.id || '').trim();
    if (!ruleId) {
      res.status(400).json({ error: 'Rule ID is required.' });
      return;
    }

    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!db || !req.auth?.user) {
      res.status(503).json({ error: 'Database or admin authentication context unavailable.' });
      return;
    }

    const { error } = await db.from('commission_rules').delete().eq('id', ruleId);
    if (error) {
      res.status(502).json({ error: error.message || 'Failed to delete commission rule.' });
      return;
    }

    await writeAuditLog(db, {
      actorUserId: req.auth.user.id,
      action: 'ADMIN_DELETE_COMMISSION_RULE',
      targetTable: 'commission_rules',
      targetId: ruleId,
    });

    res.json({ deleted: true });
  }
);

export const salesRouter = router;
