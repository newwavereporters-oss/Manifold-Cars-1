import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { getSupabaseAdminClient, getSupabaseClient } from '../lib/supabaseServer.js';
import { requireAdmin, requireDealer, type AuthenticatedRequest } from '../middleware/auth.js';
import { standardApiLimiter } from '../middleware/rateLimit.js';
import {
  adminActivateDealerSubscription,
  adminCancelDealerSubscription,
  adminSaveSubscriptionPlan,
  getAdminSubscriptionOverview,
  getDealerSubscriptionOverview,
  listSubscriptionPlans,
  submitManualPaymentRequest,
} from '../services/subscriptionService.js';

const UUID_OR_ID_REGEX = /^[a-zA-Z0-9_-]{3,80}$/;

const ManualPaymentRequestSchema = z.object({
  planId: z.string().trim().regex(UUID_OR_ID_REGEX, 'Valid subscription plan ID is required.'),
  paymentReference: z
    .string()
    .trim()
    .min(4, 'Payment reference must be at least 4 characters.')
    .max(120, 'Payment reference cannot exceed 120 characters.'),
  paymentNotes: z.string().trim().max(1000).optional().nullable(),
  paymentEvidenceUrl: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .refine(
      (val) => !val || /^https?:\/\//i.test(val),
      'Evidence URL must begin with http:// or https://'
    ),
});

const AdminSavePlanSchema = z.object({
  id: z.string().trim().optional().nullable(),
  name: z.string().trim().min(2, 'Plan name is required.').max(120),
  slug: z.string().trim().max(100).optional().nullable(),
  priceNgn: z.coerce.number().finite().min(0, 'Price must be zero or greater.'),
  listingLimit: z.coerce.number().int().min(1, 'Listing allowance must be at least 1.'),
  durationDays: z.coerce.number().int().min(1, 'Duration must be at least 1 day.').max(3650),
  description: z.string().trim().max(600).optional().nullable(),
  features: z.array(z.string().trim().max(200)).max(20).optional(),
  isActive: z.boolean().optional(),
});

const AdminActivateSubscriptionSchema = z
  .object({
    subscriptionId: z.string().trim().optional().nullable(),
    dealerId: z.string().trim().optional().nullable(),
    planId: z.string().trim().optional().nullable(),
    paymentReference: z.string().trim().max(120).optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .refine(
    (v) => Boolean(v.subscriptionId || (v.dealerId && v.planId)),
    'Either subscriptionId or both dealerId and planId are required.'
  );

const AdminCancelSubscriptionSchema = z.object({
  reason: z.string().trim().max(500).optional().nullable(),
});

export const subscriptionPlansRouter = Router();

subscriptionPlansRouter.get(
  '/',
  standardApiLimiter,
  async (_req: Request, res: Response) => {
    const db = getSupabaseAdminClient() ?? getSupabaseClient();
    if (!db) {
      res.status(503).json({ error: 'Subscription service is unavailable.' });
      return;
    }

    try {
      const plans = await listSubscriptionPlans(db, false);
      res.json({ plans });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Unable to load subscription plans.' });
    }
  }
);

export const dealerSubscriptionRouter = Router();

dealerSubscriptionRouter.get(
  '/',
  requireDealer,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const dealerId = req.auth?.dealerId;
    const userSupabase = req.auth?.supabase;
    const db = getSupabaseAdminClient() ?? userSupabase;
    if (!dealerId || !userSupabase || !db) {
      res.status(403).json({ error: 'Dealership authorization required.' });
      return;
    }

    try {
      const overview = await getDealerSubscriptionOverview(db, userSupabase, dealerId);
      res.json(overview);
    } catch (err: any) {
      res.status(502).json({
        error: err?.message || 'Unable to load dealership subscription status.',
      });
    }
  }
);

dealerSubscriptionRouter.get(
  '/plans',
  requireDealer,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!db) {
      res.status(503).json({ error: 'Subscription plans are temporarily unavailable.' });
      return;
    }

    try {
      const plans = await listSubscriptionPlans(db, false);
      res.json({ plans });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Unable to load subscription plans.' });
    }
  }
);

dealerSubscriptionRouter.post(
  '/requests',
  requireDealer,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const dealerId = req.auth?.dealerId;
    const userId = req.auth?.user?.id;
    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!dealerId || !userId || !db) {
      res.status(403).json({ error: 'Dealership authorization required.' });
      return;
    }

    const parsed = ManualPaymentRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid subscription payment request.',
      });
      return;
    }

    try {
      const result = await submitManualPaymentRequest(db, {
        dealerId,
        userId,
        input: {
          planId: parsed.data.planId,
          paymentReference: parsed.data.paymentReference,
          paymentNotes: parsed.data.paymentNotes,
          paymentEvidenceUrl: parsed.data.paymentEvidenceUrl,
        },
      });

      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      res.status(201).json({
        subscription: result.subscription,
        message:
          'Payment request submitted for administrator verification. Your dealership plan will update once payment is confirmed.',
      });
    } catch (err: any) {
      res.status(502).json({
        error: err?.message || 'Unable to submit subscription payment request.',
      });
    }
  }
);

export const adminSubscriptionsRouter = Router();

adminSubscriptionsRouter.get(
  '/',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!db) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    try {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const overview = await getAdminSubscriptionOverview(db, search);
      res.json(overview);
    } catch (err: any) {
      res.status(502).json({
        error: err?.message || 'Unable to load subscription management overview.',
      });
    }
  }
);

adminSubscriptionsRouter.post(
  '/plans',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const userSupabase = req.auth?.supabase;
    const auditDb = getSupabaseAdminClient() ?? userSupabase;
    const adminUserId = req.auth?.user?.id;
    if (!userSupabase || !auditDb || !adminUserId) {
      res.status(403).json({ error: 'Administrator authorization required.' });
      return;
    }

    const parsed = AdminSavePlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid subscription plan payload.',
      });
      return;
    }

    const result = await adminSaveSubscriptionPlan(
      userSupabase,
      auditDb,
      adminUserId,
      parsed.data
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({ plan: result.plan ?? null, result: result.data ?? null });
  }
);

adminSubscriptionsRouter.patch(
  '/plans/:id',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const userSupabase = req.auth?.supabase;
    const auditDb = getSupabaseAdminClient() ?? userSupabase;
    const adminUserId = req.auth?.user?.id;
    const planId = String(req.params.id || '').trim();
    if (!userSupabase || !auditDb || !adminUserId || !planId) {
      res.status(403).json({ error: 'Administrator authorization required.' });
      return;
    }

    const parsed = AdminSavePlanSchema.safeParse({ ...req.body, id: planId });
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid subscription plan payload.',
      });
      return;
    }

    const result = await adminSaveSubscriptionPlan(userSupabase, auditDb, adminUserId, {
      ...parsed.data,
      id: planId,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({ plan: result.plan ?? null, result: result.data ?? null });
  }
);

adminSubscriptionsRouter.post(
  '/activate',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const userSupabase = req.auth?.supabase;
    const auditDb = getSupabaseAdminClient() ?? userSupabase;
    const adminUserId = req.auth?.user?.id;
    if (!userSupabase || !auditDb || !adminUserId) {
      res.status(403).json({ error: 'Administrator authorization required.' });
      return;
    }

    const parsed = AdminActivateSubscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid activation payload.',
      });
      return;
    }

    const result = await adminActivateDealerSubscription(
      userSupabase,
      auditDb,
      adminUserId,
      parsed.data
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({ success: true, result: result.data ?? null });
  }
);

adminSubscriptionsRouter.post(
  '/:id/activate',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const userSupabase = req.auth?.supabase;
    const auditDb = getSupabaseAdminClient() ?? userSupabase;
    const adminUserId = req.auth?.user?.id;
    const subscriptionId = String(req.params.id || '').trim();
    if (!userSupabase || !auditDb || !adminUserId || !subscriptionId) {
      res.status(403).json({ error: 'Administrator authorization required.' });
      return;
    }

    const parsed = AdminActivateSubscriptionSchema.safeParse({
      ...req.body,
      subscriptionId,
    });
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid activation payload.',
      });
      return;
    }

    const result = await adminActivateDealerSubscription(userSupabase, auditDb, adminUserId, {
      ...parsed.data,
      subscriptionId,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({ success: true, result: result.data ?? null });
  }
);

adminSubscriptionsRouter.post(
  '/:id/cancel',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const userSupabase = req.auth?.supabase;
    const auditDb = getSupabaseAdminClient() ?? userSupabase;
    const adminUserId = req.auth?.user?.id;
    const subscriptionId = String(req.params.id || '').trim();
    if (!userSupabase || !auditDb || !adminUserId || !subscriptionId) {
      res.status(403).json({ error: 'Administrator authorization required.' });
      return;
    }

    const parsed = AdminCancelSubscriptionSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid cancellation payload.',
      });
      return;
    }

    const result = await adminCancelDealerSubscription(userSupabase, auditDb, adminUserId, {
      subscriptionId,
      reason: parsed.data.reason,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({ success: true, result: result.data ?? null });
  }
);
