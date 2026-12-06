import crypto from 'node:crypto';
import { Router } from 'express';
import type { Response } from 'express';
import { z } from 'zod';
import { getSupabaseAdminClient, getSupabaseClient } from '../lib/supabaseServer.js';
import {
  optionalAuth,
  requireAdmin,
  requireApprovedDealer,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { inquirySubmitLimiter, standardApiLimiter } from '../middleware/rateLimit.js';

export const INQUIRY_STATUSES = [
  'new',
  'contacted',
  'qualified',
  'viewing_scheduled',
  'negotiating',
  'won',
  'lost',
  'closed',
] as const;

const CreateInquirySchema = z.object({
  car_id: z.string().trim().min(1).max(120).nullable().optional(),
  full_name: z.string().trim().min(2, 'Full name is required.').max(120),
  phone_number: z
    .string()
    .trim()
    .min(6, 'A valid phone or WhatsApp number is required.')
    .max(40),
  email: z
    .string()
    .trim()
    .email('Please provide a valid email address.')
    .max(160)
    .optional()
    .or(z.literal('')),
  location: z.string().trim().max(120).optional().default('Lagos'),
  preferred_contact: z.enum(['call', 'whatsapp', 'email', 'phone']).optional().default('whatsapp'),
  needs_financing: z.boolean().optional().default(false),
  needs_inspection: z.boolean().optional().default(true),
  notes: z.string().trim().max(2000).optional().default(''),
});

const UpdateInquiryStatusSchema = z.object({
  status: z.enum(INQUIRY_STATUSES),
});

function isMissingColumnError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('column') ||
    msg.includes('could not find')
  );
}

function mapAdminInquiryRow(row: any) {
  return {
    id: row.id,
    car_id: row.car_id || null,
    car_title: row.car_title || 'Vehicle Inquiry',
    car_price: Number(row.car_price) || 0,
    full_name: row.full_name || row.customer_name || 'Buyer',
    phone_number: row.phone_number || row.customer_phone || '',
    email: row.email || row.customer_email || '',
    location: row.location || 'Lagos',
    preferred_contact: row.preferred_contact || 'whatsapp',
    needs_financing: Boolean(row.needs_financing),
    needs_inspection: Boolean(row.needs_inspection),
    notes: row.notes || row.message || '',
    status: row.status || 'new',
    routing_mode: row.routing_mode || 'manifold_concierge',
    dealer_visibility: row.dealer_visibility || 'hidden_manifold_managed',
    created_at: row.created_at || new Date().toISOString(),
  };
}

function isDealerReleasedLead(row: any): boolean {
  const visibility = String(row.dealer_visibility || '').trim().toLowerCase();
  const routing = String(row.routing_mode || '').trim().toLowerCase();
  if (visibility === 'hidden_manifold_managed' || visibility === 'hidden' || visibility === 'masked') {
    return false;
  }
  if (routing === 'manifold_concierge' && visibility !== 'released' && !row.released_to_dealer_at) {
    return false;
  }
  return true;
}

function mapDealerEnquiryRow(row: any, car?: { title?: string; price?: number } | null) {
  const released = isDealerReleasedLead(row);
  return {
    id: row.id,
    car_id: row.car_id,
    car_title: car?.title || row.car_title || 'Vehicle Enquiry',
    car_price: car?.price !== undefined ? Number(car.price) : Number(row.car_price) || undefined,
    customer_name: row.customer_name || row.full_name || 'MANIFOLD Buyer Lead',
    customer_phone: released
      ? row.customer_phone || row.phone_number || 'Not provided'
      : 'Protected by MANIFOLD Concierge',
    customer_email: released ? row.customer_email || row.email || undefined : undefined,
    message: row.message || row.notes || 'Buyer requested vehicle availability and inspection.',
    source: row.source || 'MANIFOLD Marketplace',
    status: row.status || 'new',
    pii_protected: !released,
    dealer_visibility: row.dealer_visibility || (released ? 'released' : 'hidden_manifold_managed'),
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at,
  };
}

export const inquiriesRouter = Router();

inquiriesRouter.post(
  '/',
  optionalAuth,
  inquirySubmitLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = CreateInquirySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid enquiry submission.' });
      return;
    }

    const db = getSupabaseAdminClient() ?? req.auth?.supabase ?? getSupabaseClient();
    if (!db) {
      res.status(503).json({ error: 'Enquiry service is currently unavailable.' });
      return;
    }

    let resolvedCarId: string | null = null;
    let resolvedCarTitle: string | null = 'General Vehicle Concierge';
    let resolvedCarPrice = 0;
    let resolvedDealerId: string | null = null;

    if (parsed.data.car_id) {
      const { data: carRow, error: carErr } = await db
        .from('cars')
        .select('id, title, price, dealer_id, status')
        .eq('id', parsed.data.car_id)
        .maybeSingle();

      if (carErr) {
        res.status(502).json({ error: `Unable to verify vehicle: ${carErr.message}` });
        return;
      }

      if (!carRow || String(carRow.status || '').trim().toUpperCase() !== 'PUBLISHED') {
        res.status(404).json({ error: 'Target vehicle listing is not available for enquiries.' });
        return;
      }

      resolvedCarId = String(carRow.id);
      resolvedCarTitle = carRow.title || 'Verified MANIFOLD Vehicle';
      resolvedCarPrice = Number(carRow.price) || 0;
      resolvedDealerId = carRow.dealer_id ? String(carRow.dealer_id) : null;
    }

    const inquiryId = `inq-${crypto.randomUUID()}`;
    const cleanEmail = parsed.data.email?.trim() || null;

    // Server determines lead routing & visibility: general concierge and managed enquiries hide raw PII from dealers
    const routingMode = 'manifold_concierge';
    const dealerVisibility = 'hidden_manifold_managed';

    const insertRow: Record<string, unknown> = {
      id: inquiryId,
      car_id: resolvedCarId,
      car_title: resolvedCarTitle,
      car_price: resolvedCarPrice,
      dealer_id: resolvedDealerId,
      full_name: parsed.data.full_name,
      phone_number: parsed.data.phone_number,
      email: cleanEmail || '',
      location: parsed.data.location || 'Lagos',
      preferred_contact: parsed.data.preferred_contact,
      needs_financing: parsed.data.needs_financing,
      needs_inspection: parsed.data.needs_inspection,
      notes: parsed.data.notes || '',
      status: 'new',
      routing_mode: routingMode,
      dealer_visibility: dealerVisibility,
    };

    let { error } = await db.from('buyer_inquiries').insert(insertRow);

    if (error && isMissingColumnError(error)) {
      const legacyPayload = {
        id: inquiryId,
        car_id: resolvedCarId,
        car_title: resolvedCarTitle,
        car_price: resolvedCarPrice,
        full_name: parsed.data.full_name,
        phone_number: parsed.data.phone_number,
        email: cleanEmail || '',
        location: parsed.data.location || 'Lagos',
        preferred_contact: parsed.data.preferred_contact,
        needs_financing: parsed.data.needs_financing,
        needs_inspection: parsed.data.needs_inspection,
        notes: parsed.data.notes || '',
        status: 'new',
      };
      const retry = await db.from('buyer_inquiries').insert(legacyPayload);
      error = retry.error;
    }

    if (error) {
      res.status(502).json({ error: `Failed to submit enquiry: ${error.message}` });
      return;
    }

    res.status(201).json({
      inquiry: {
        id: inquiryId,
        car_id: resolvedCarId,
        car_title: resolvedCarTitle,
        car_price: resolvedCarPrice,
        full_name: parsed.data.full_name,
        phone_number: parsed.data.phone_number,
        email: cleanEmail || undefined,
        location: parsed.data.location || 'Lagos',
        preferred_contact: parsed.data.preferred_contact,
        needs_financing: parsed.data.needs_financing,
        needs_inspection: parsed.data.needs_inspection,
        notes: parsed.data.notes || '',
        status: 'new',
        created_at: new Date().toISOString(),
      },
    });
  }
);

inquiriesRouter.get(
  '/',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!db) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const { data, error } = await db
      .from('buyer_inquiries')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      res.status(502).json({ error: `Failed to load enquiries: ${error.message}` });
      return;
    }

    res.json({ inquiries: (data || []).map(mapAdminInquiryRow) });
  }
);

inquiriesRouter.patch(
  '/:id/status',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const inquiryId = String(req.params.id || '').trim();
    const parsed = UpdateInquiryStatusSchema.safeParse(req.body);
    if (!inquiryId || !parsed.success) {
      res.status(400).json({ error: 'Valid enquiry ID and status are required.' });
      return;
    }

    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!db) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const { data, error } = await db
      .from('buyer_inquiries')
      .update({ status: parsed.data.status })
      .eq('id', inquiryId)
      .select('id, status')
      .maybeSingle();

    if (error) {
      res.status(502).json({ error: `Failed to update enquiry status: ${error.message}` });
      return;
    }
    if (!data) {
      res.status(404).json({ error: 'Enquiry not found.' });
      return;
    }

    res.json({ inquiry: data });
  }
);

export const dealerEnquiriesRouter = Router();

dealerEnquiriesRouter.get(
  '/',
  requireApprovedDealer,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const dealerId = req.auth?.dealerId;
    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!dealerId || !db) {
      res.status(403).json({ error: 'Approved dealership authorization required.' });
      return;
    }

    const { data: dealerCars, error: carsErr } = await db
      .from('cars')
      .select('id, title, price')
      .eq('dealer_id', dealerId);

    if (carsErr) {
      res.status(502).json({ error: `Unable to load dealership vehicles: ${carsErr.message}` });
      return;
    }

    const carList = Array.isArray(dealerCars) ? dealerCars : [];
    const carIds = carList.map((c: any) => String(c.id)).filter(Boolean);
    if (carIds.length === 0) {
      res.json({ enquiries: [] });
      return;
    }

    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    let query = db
      .from('buyer_inquiries')
      .select('*')
      .in('car_id', carIds)
      .order('created_at', { ascending: false });

    if (statusFilter && statusFilter !== 'ALL') {
      if (statusFilter === 'viewing') {
        query = query.in('status', ['qualified', 'viewing_scheduled']);
      } else {
        query = query.eq('status', statusFilter);
      }
    }

    const { data, error } = await query;
    if (error) {
      res.status(502).json({ error: `Failed to fetch dealer enquiries: ${error.message}` });
      return;
    }

    const carMap = new Map(carList.map((c: any) => [String(c.id), c]));
    const enquiries = (data || [])
      .filter((row: any) => isDealerReleasedLead(row))
      .map((row: any) => mapDealerEnquiryRow(row, carMap.get(String(row.car_id || ''))));

    res.json({ enquiries });
  }
);

dealerEnquiriesRouter.patch(
  '/:id/status',
  requireApprovedDealer,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const inquiryId = String(req.params.id || '').trim();
    const dealerId = req.auth?.dealerId;
    const parsed = UpdateInquiryStatusSchema.safeParse(req.body);

    if (!inquiryId || !parsed.success) {
      res.status(400).json({ error: 'Valid enquiry ID and status are required.' });
      return;
    }

    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!dealerId || !db) {
      res.status(403).json({ error: 'Approved dealership authorization required.' });
      return;
    }

    let { data: inquiryRow, error: fetchErr } = await db
      .from('buyer_inquiries')
      .select('id, car_id, routing_mode, dealer_visibility, released_to_dealer_at')
      .eq('id', inquiryId)
      .maybeSingle();

    if (fetchErr && isMissingColumnError(fetchErr)) {
      const legacyFetch = await db
        .from('buyer_inquiries')
        .select('id, car_id')
        .eq('id', inquiryId)
        .maybeSingle();
      inquiryRow = legacyFetch.data as any;
      fetchErr = legacyFetch.error;
    }

    if (fetchErr) {
      res.status(502).json({ error: `Failed to verify enquiry ownership: ${fetchErr.message}` });
      return;
    }
    if (!inquiryRow) {
      res.status(404).json({ error: 'Enquiry not found.' });
      return;
    }

    if (!isDealerReleasedLead(inquiryRow)) {
      res.status(403).json({
        error: 'This buyer enquiry is managed by MANIFOLD Concierge and has not been released to the dealership.',
      });
      return;
    }

    if (!inquiryRow.car_id) {
      res.status(403).json({ error: 'Unauthorized: Concierge enquiries cannot be modified by dealerships.' });
      return;
    }

    const { data: ownedCar, error: carErr } = await db
      .from('cars')
      .select('id, dealer_id')
      .eq('id', inquiryRow.car_id)
      .maybeSingle();

    if (carErr || !ownedCar || String(ownedCar.dealer_id) !== String(dealerId)) {
      res.status(403).json({ error: 'Unauthorized: Enquiry belongs to another dealership.' });
      return;
    }

    let { error: updateErr } = await db
      .from('buyer_inquiries')
      .update({ status: parsed.data.status, updated_at: new Date().toISOString() })
      .eq('id', inquiryId);

    if (updateErr && isMissingColumnError(updateErr)) {
      const retry = await db
        .from('buyer_inquiries')
        .update({ status: parsed.data.status })
        .eq('id', inquiryId);
      updateErr = retry.error;
    }

    if (updateErr) {
      res.status(502).json({ error: `Failed to update enquiry status: ${updateErr.message}` });
      return;
    }

    res.json({ success: true, id: inquiryId, status: parsed.data.status });
  }
);
