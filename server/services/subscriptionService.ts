import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export const FREE_STARTER_LISTING_LIMIT = 15;
export const FREE_STARTER_PLAN_NAME = 'Free Starter';

export type SubscriptionStatus =
  | 'pending'
  | 'active'
  | 'expired'
  | 'cancelled'
  | 'rejected';

export interface SubscriptionPlanRecord {
  id: string;
  name: string;
  slug: string | null;
  priceNgn: number;
  listingLimit: number;
  durationDays: number;
  description: string | null;
  features: string[];
  isActive: boolean;
  isDefault: boolean;
  sortOrder: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface DealerSubscriptionRecord {
  id: string;
  dealerId: string;
  dealerName?: string | null;
  dealerEmail?: string | null;
  dealerApprovalStatus?: string | null;
  planId: string | null;
  planName: string;
  listingLimit: number;
  priceNgn: number;
  durationDays: number;
  status: SubscriptionStatus;
  rawStatus: string;
  startsAt: string | null;
  expiresAt: string | null;
  paymentReference: string | null;
  paymentNotes: string | null;
  paymentEvidenceUrl: string | null;
  paymentMethod: string | null;
  requestedBy: string | null;
  requestedAt: string | null;
  activatedBy: string | null;
  activatedAt: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  qualifyingListingsUsed?: number;
}

export interface DealerListingUsageCounts {
  qualifyingCount: number;
  publishedCount: number;
  soldCount: number;
  pendingReviewCount: number;
  reservedCount: number;
  draftCount: number;
  archivedCount: number;
}

export interface DealerSubscriptionOverview {
  dealerId: string;
  currentPlan: {
    id: string | null;
    name: string;
    planType: 'free' | 'paid';
    priceNgn: number;
    listingLimit: number;
    durationDays: number | null;
    status: SubscriptionStatus | 'free_tier';
    startsAt: string | null;
    expiresAt: string | null;
    isExpiredFallback: boolean;
  };
  usage: {
    usedListings: number;
    listingLimit: number;
    remainingListings: number;
    isAtLimit: boolean;
    publishedCount: number;
    soldCount: number;
    pendingReviewCount: number;
    reservedCount: number;
    draftCount: number;
    archivedCount: number;
  };
  activeSubscription: DealerSubscriptionRecord | null;
  pendingRequest: DealerSubscriptionRecord | null;
  subscriptions: DealerSubscriptionRecord[];
  availablePlans: SubscriptionPlanRecord[];
  manualPaymentInstructions: {
    accountName: string;
    bankName: string;
    accountNumber: string;
    whatsappSupport: string;
    note: string;
  };
}

export interface AdminDealerDirectoryItem {
  id: string;
  name: string;
  email: string | null;
  approvalStatus: string | null;
  qualifyingListingsUsed: number;
}

export interface AdminSubscriptionOverview {
  plans: SubscriptionPlanRecord[];
  subscriptions: DealerSubscriptionRecord[];
  pendingRequests: DealerSubscriptionRecord[];
  dealers: AdminDealerDirectoryItem[];
  summary: {
    totalPlans: number;
    activePlans: number;
    activeSubscriptions: number;
    pendingRequests: number;
    expiredOrCancelled: number;
  };
}

export interface SaveSubscriptionPlanInput {
  id?: string | null;
  name: string;
  slug?: string | null;
  priceNgn: number;
  listingLimit: number;
  durationDays: number;
  description?: string | null;
  features?: string[];
  isActive?: boolean;
  isDefault?: boolean;
  sortOrder?: number;
}

export interface SubmitManualPaymentRequestInput {
  planId: string;
  paymentReference: string;
  paymentNotes?: string | null;
  paymentEvidenceUrl?: string | null;
}

export interface ActivateSubscriptionInput {
  subscriptionId?: string | null;
  dealerId?: string | null;
  planId?: string | null;
  paymentReference?: string | null;
  notes?: string | null;
}

export interface CancelSubscriptionInput {
  subscriptionId: string;
  reason?: string | null;
}

function parseFeaturesList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => String(item ?? '').trim())
      .filter(Boolean);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
        }
      } catch {
        // fall back to newline/comma splitting
      }
    }
    return trimmed
      .split(/\r?\n|•/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function normalizeCarStatus(status: unknown): string {
  return String(status || '').trim().toUpperCase();
}

/**
 * Qualifying listings: SOLD, PUBLISHED, PENDING_REVIEW, RESERVED count.
 * DRAFT and ARCHIVED do NOT count.
 */
export function isQualifyingCarStatus(status: unknown): boolean {
  const normalized = normalizeCarStatus(status);
  if (!normalized) return false;
  return normalized !== 'DRAFT' && normalized !== 'ARCHIVED';
}

export function countQualifyingListings(
  cars: Array<{ status?: unknown }>
): DealerListingUsageCounts {
  const counts: DealerListingUsageCounts = {
    qualifyingCount: 0,
    publishedCount: 0,
    soldCount: 0,
    pendingReviewCount: 0,
    reservedCount: 0,
    draftCount: 0,
    archivedCount: 0,
  };

  for (const car of cars) {
    const s = normalizeCarStatus(car?.status);
    if (s === 'DRAFT') {
      counts.draftCount += 1;
    } else if (s === 'ARCHIVED') {
      counts.archivedCount += 1;
    } else if (s) {
      counts.qualifyingCount += 1;
      if (s === 'PUBLISHED') counts.publishedCount += 1;
      else if (s === 'SOLD') counts.soldCount += 1;
      else if (s === 'PENDING_REVIEW') counts.pendingReviewCount += 1;
      else if (s === 'RESERVED') counts.reservedCount += 1;
    }
  }

  return counts;
}

export function isSubscriptionExpired(
  sub: { expiresAt?: string | null; expires_at?: string | null; ends_at?: string | null },
  now: Date = new Date()
): boolean {
  const rawExpiry = sub.expiresAt ?? sub.expires_at ?? sub.ends_at ?? null;
  if (!rawExpiry) return false;
  const expiryMs = new Date(rawExpiry).getTime();
  if (!Number.isFinite(expiryMs)) return false;
  return expiryMs <= now.getTime();
}

export function normalizeRawSubscriptionStatus(rawStatus: unknown): SubscriptionStatus {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'active') return 'active';
  if (s === 'expired') return 'expired';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  if (s === 'rejected' || s === 'declined') return 'rejected';
  return 'pending';
}

export function getEffectiveSubscriptionStatus(
  rawStatus: unknown,
  expiresAt: string | null | undefined,
  now: Date = new Date()
): SubscriptionStatus {
  const normalized = normalizeRawSubscriptionStatus(rawStatus);
  if (normalized === 'active' && isSubscriptionExpired({ expiresAt }, now)) {
    return 'expired';
  }
  return normalized;
}

export function mapPlanRow(row: Record<string, any>): SubscriptionPlanRecord {
  const priceNgn = Number(row.price_ngn ?? row.price ?? row.amount_ngn ?? 0) || 0;
  const listingLimit =
    Number(row.listing_limit ?? row.max_listings ?? row.vehicle_limit ?? FREE_STARTER_LISTING_LIMIT) ||
    FREE_STARTER_LISTING_LIMIT;
  const durationDays = Number(row.duration_days ?? row.billing_cycle_days ?? 30) || 30;
  const isDefault = Boolean(
    row.is_default ?? row.is_free ?? (priceNgn === 0 && listingLimit === FREE_STARTER_LISTING_LIMIT)
  );

  return {
    id: String(row.id),
    name: String(row.name || row.plan_name || (isDefault ? FREE_STARTER_PLAN_NAME : 'Subscription Plan')),
    slug: row.slug ? String(row.slug) : row.code ? String(row.code) : null,
    priceNgn,
    listingLimit,
    durationDays,
    description: row.description ? String(row.description) : null,
    features: parseFeaturesList(row.features ?? row.benefits),
    isActive: row.is_active !== false,
    isDefault,
    sortOrder: Number(row.sort_order ?? row.display_order ?? (priceNgn === 0 ? 0 : priceNgn)) || 0,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

export function mapSubscriptionRow(
  row: Record<string, any>,
  planById: Map<string, SubscriptionPlanRecord>,
  dealerMetaById?: Map<string, { name?: string | null; email?: string | null; approvalStatus?: string | null }>,
  now: Date = new Date()
): DealerSubscriptionRecord {
  const planId = row.plan_id ? String(row.plan_id) : null;
  const plan = planId ? planById.get(planId) : undefined;
  const dealerId = String(row.dealer_id || '');
  const dealerMeta = dealerMetaById?.get(dealerId);
  const startsAt = (row.starts_at ?? row.started_at ?? null) as string | null;
  const expiresAt = (row.expires_at ?? row.ends_at ?? null) as string | null;
  const rawStatus = String(row.status || 'pending').trim().toLowerCase();
  const status = getEffectiveSubscriptionStatus(rawStatus, expiresAt, now);

  return {
    id: String(row.id),
    dealerId,
    dealerName: dealerMeta?.name ?? row.dealer_name ?? null,
    dealerEmail: dealerMeta?.email ?? row.dealer_email ?? null,
    dealerApprovalStatus: dealerMeta?.approvalStatus ?? null,
    planId,
    planName: String(row.plan_name || plan?.name || 'Paid Plan'),
    listingLimit:
      Number(row.listing_limit ?? row.max_listings ?? plan?.listingLimit ?? FREE_STARTER_LISTING_LIMIT) ||
      FREE_STARTER_LISTING_LIMIT,
    priceNgn: Number(row.price_ngn ?? row.amount_paid_ngn ?? row.amount_ngn ?? plan?.priceNgn ?? 0) || 0,
    durationDays: Number(row.duration_days ?? plan?.durationDays ?? 30) || 30,
    status,
    rawStatus,
    startsAt,
    expiresAt,
    paymentReference: (row.payment_reference ?? row.transaction_reference ?? null) as string | null,
    paymentNotes: (row.payment_notes ?? row.payment_evidence ?? row.notes ?? null) as string | null,
    paymentEvidenceUrl: (row.payment_evidence_url ?? row.payment_proof_url ?? null) as string | null,
    paymentMethod: (row.payment_method ?? 'manual_transfer') as string | null,
    requestedBy: (row.requested_by ?? null) as string | null,
    requestedAt: (row.requested_at ?? row.created_at ?? null) as string | null,
    activatedBy: (row.activated_by ?? null) as string | null,
    activatedAt: (row.activated_at ?? null) as string | null,
    cancelledBy: (row.cancelled_by ?? null) as string | null,
    cancelledAt: (row.cancelled_at ?? null) as string | null,
    cancellationReason: (row.cancellation_reason ?? null) as string | null,
    createdAt: (row.created_at ?? null) as string | null,
    updatedAt: (row.updated_at ?? null) as string | null,
  };
}

export function computeDealerAllowanceSummary(params: {
  dealerId: string;
  subscriptions: DealerSubscriptionRecord[];
  plans: SubscriptionPlanRecord[];
  cars: Array<{ status?: unknown }>;
  rpcListingLimit?: number | null;
  now?: Date;
}): DealerSubscriptionOverview {
  const { dealerId, subscriptions, plans, cars, rpcListingLimit, now = new Date() } = params;
  const counts = countQualifyingListings(cars);

  const sortedSubs = [...subscriptions].sort((a, b) => {
    const aTime = new Date(a.activatedAt || a.createdAt || 0).getTime();
    const bTime = new Date(b.activatedAt || b.createdAt || 0).getTime();
    return bTime - aTime;
  });

  const activeSubscription =
    sortedSubs.find((s) => s.status === 'active' && !isSubscriptionExpired(s, now)) || null;
  const pendingRequest = sortedSubs.find((s) => s.status === 'pending') || null;
  const latestExpired = !activeSubscription
    ? sortedSubs.find((s) => s.status === 'expired') || null
    : null;

  const freePlan =
    plans.find((p) => p.isDefault || p.priceNgn === 0) || null;
  const baseFreeLimit = freePlan?.listingLimit && freePlan.listingLimit >= FREE_STARTER_LISTING_LIMIT
    ? freePlan.listingLimit
    : FREE_STARTER_LISTING_LIMIT;

  const computedLimit = activeSubscription
    ? Math.max(baseFreeLimit, activeSubscription.listingLimit)
    : baseFreeLimit;

  const effectiveLimit =
    typeof rpcListingLimit === 'number' && Number.isFinite(rpcListingLimit) && rpcListingLimit > 0
      ? rpcListingLimit
      : computedLimit;

  const isPaidActive = Boolean(
    activeSubscription && (activeSubscription.priceNgn > 0 || activeSubscription.listingLimit > baseFreeLimit)
  );

  const remainingListings = Math.max(0, effectiveLimit - counts.qualifyingCount);
  const isAtLimit = counts.qualifyingCount >= effectiveLimit;

  return {
    dealerId,
    currentPlan: {
      id: activeSubscription?.planId ?? freePlan?.id ?? null,
      name: activeSubscription
        ? activeSubscription.planName
        : freePlan?.name || FREE_STARTER_PLAN_NAME,
      planType: isPaidActive ? 'paid' : 'free',
      priceNgn: activeSubscription ? activeSubscription.priceNgn : 0,
      listingLimit: effectiveLimit,
      durationDays: activeSubscription ? activeSubscription.durationDays : null,
      status: activeSubscription
        ? 'active'
        : latestExpired
        ? 'expired'
        : 'free_tier',
      startsAt: activeSubscription?.startsAt ?? null,
      expiresAt: activeSubscription?.expiresAt ?? latestExpired?.expiresAt ?? null,
      isExpiredFallback: Boolean(!activeSubscription && latestExpired),
    },
    usage: {
      usedListings: counts.qualifyingCount,
      listingLimit: effectiveLimit,
      remainingListings,
      isAtLimit,
      publishedCount: counts.publishedCount,
      soldCount: counts.soldCount,
      pendingReviewCount: counts.pendingReviewCount,
      reservedCount: counts.reservedCount,
      draftCount: counts.draftCount,
      archivedCount: counts.archivedCount,
    },
    activeSubscription,
    pendingRequest,
    subscriptions: sortedSubs,
    availablePlans: plans.filter((p) => p.isActive),
    manualPaymentInstructions: {
      accountName: 'MANIFOLD Auto Ecosystem Ltd.',
      bankName: 'MANIFOLD Operations Settlement (Verify via Support)',
      accountNumber: 'Contact Admin / WhatsApp 08169664607 for invoice transfer details',
      whatsappSupport: '08169664607',
      note: 'After completing your transfer, submit your bank payment reference below. Your upgrade activates as soon as a MANIFOLD administrator verifies payment.',
    },
  };
}

export function isListingLimitReachedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return typeof err === 'string' && err.toUpperCase().includes('LISTING_LIMIT_REACHED');
  }
  const e = err as Record<string, unknown>;
  const combined = `${e.code || ''} ${e.message || ''} ${e.details || ''} ${e.hint || ''}`.toUpperCase();
  return combined.includes('LISTING_LIMIT_REACHED');
}

export function formatListingLimitReachedMessage(
  usedListings?: number,
  listingLimit?: number
): string {
  if (
    typeof usedListings === 'number' &&
    typeof listingLimit === 'number' &&
    listingLimit > 0
  ) {
    return `LISTING_LIMIT_REACHED: Your dealership has reached its current listing allowance (${usedListings} of ${listingLimit} qualifying listings used; SOLD listings count while DRAFT and ARCHIVED do not). Save this vehicle as a Draft or upgrade your subscription plan to publish more vehicles.`;
  }
  return 'LISTING_LIMIT_REACHED: You have reached your current vehicle listing limit (15 free listings for unsubscribed dealerships). Please subscribe to a paid plan to publish additional vehicles, or save as a Draft.';
}

function isRpcSignatureMissingError(err: any): boolean {
  if (!err) return false;
  const msg = String(err.message || '').toLowerCase();
  return (
    err.code === 'PGRST202' ||
    err.code === '42883' ||
    msg.includes('could not find the function') ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
}

function isUnauthorizedRpcError(err: any): boolean {
  if (!err) return false;
  const msg = String(err.message || '').toLowerCase();
  return (
    err.code === '42501' ||
    msg.includes('not authorized') ||
    msg.includes('permission denied') ||
    msg.includes('admin privileges required') ||
    msg.includes('unauthorized')
  );
}

function extractMissingColumn(err: any): string | null {
  const combined = `${err?.message || ''} ${err?.details || ''}`;
  const pgrstMatch = combined.match(/could not find the ['"]([a-z0-9_]+)['"] column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1];
  const pgMatch = combined.match(/column (?:[a-z0-9_]+\.)?['"]?([a-z0-9_]+)['"]? (?:of relation ['"]?[a-z0-9_]+['"]? )?does not exist/i);
  return pgMatch?.[1] || null;
}

function parseRpcNumericLimit(data: unknown): number | null {
  if (typeof data === 'number' && Number.isFinite(data) && data > 0) {
    return data;
  }
  if (typeof data === 'string' && /^\d+$/.test(data.trim())) {
    const parsed = Number(data.trim());
    return parsed > 0 ? parsed : null;
  }
  if (Array.isArray(data) && data.length > 0) {
    return parseRpcNumericLimit(data[0]);
  }
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    const candidate =
      obj.listing_limit ??
      obj.max_listings ??
      obj.limit ??
      obj.get_dealer_listing_limit ??
      obj.effective_limit;
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
      return candidate;
    }
    if (typeof candidate === 'string' && /^\d+$/.test(candidate.trim())) {
      const parsed = Number(candidate.trim());
      return parsed > 0 ? parsed : null;
    }
  }
  return null;
}

export async function listSubscriptionPlans(
  db: SupabaseClient,
  includeInactive = false
): Promise<SubscriptionPlanRecord[]> {
  let query = db.from('dealer_subscription_plans').select('*');
  if (!includeInactive) {
    query = query.eq('is_active', true);
  }
  const { data, error } = await query;
  if (error) {
    throw new Error(`Unable to load subscription plans: ${error.message}`);
  }

  return (data || [])
    .map((row: Record<string, any>) => mapPlanRow(row))
    .sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      if (a.priceNgn !== b.priceNgn) return a.priceNgn - b.priceNgn;
      return a.listingLimit - b.listingLimit;
    });
}

async function fetchRpcDealerListingLimit(
  supabase: SupabaseClient,
  dealerId: string
): Promise<number | null> {
  const paramVariants: Array<Record<string, unknown>> = [
    { p_dealer_id: dealerId },
    { dealer_id: dealerId },
    {},
  ];

  for (const args of paramVariants) {
    try {
      const { data, error } = await supabase.rpc('get_dealer_listing_limit', args);
      if (!error) {
        return parseRpcNumericLimit(data);
      }
      if (!isRpcSignatureMissingError(error)) {
        break;
      }
    } catch {
      break;
    }
  }

  return null;
}

export async function getDealerSubscriptionOverview(
  db: SupabaseClient,
  userSupabase: SupabaseClient,
  dealerId: string
): Promise<DealerSubscriptionOverview> {
  const [plansRes, subsRes, carsRes, rpcLimit] = await Promise.all([
    listSubscriptionPlans(db, true),
    db
      .from('dealer_subscriptions')
      .select('*')
      .eq('dealer_id', dealerId)
      .order('created_at', { ascending: false }),
    db
      .from('cars')
      .select('id, status')
      .eq('dealer_id', dealerId),
    fetchRpcDealerListingLimit(userSupabase, dealerId),
  ]);

  if (subsRes.error) {
    throw new Error(`Unable to load dealer subscriptions: ${subsRes.error.message}`);
  }
  if (carsRes.error) {
    throw new Error(`Unable to inspect dealer vehicle usage: ${carsRes.error.message}`);
  }

  const planById = new Map(plansRes.map((p) => [p.id, p]));
  const mappedSubs = (subsRes.data || []).map((row: Record<string, any>) =>
    mapSubscriptionRow(row, planById)
  );

  return computeDealerAllowanceSummary({
    dealerId,
    subscriptions: mappedSubs,
    plans: plansRes,
    cars: carsRes.data || [],
    rpcListingLimit: rpcLimit,
  });
}

export async function checkDealerPublishEligibility(
  db: SupabaseClient,
  userSupabase: SupabaseClient,
  dealerId: string,
  existingCarStatus?: string | null
): Promise<
  | { allowed: true; overview: DealerSubscriptionOverview }
  | {
      allowed: false;
      code: 'LISTING_LIMIT_REACHED';
      error: string;
      overview: DealerSubscriptionOverview;
    }
> {
  const overview = await getDealerSubscriptionOverview(db, userSupabase, dealerId);

  // Updating a vehicle that already occupies a qualifying slot (e.g., PUBLISHED or RESERVED)
  // does not consume an additional listing slot.
  if (existingCarStatus && isQualifyingCarStatus(existingCarStatus)) {
    return { allowed: true, overview };
  }

  if (overview.usage.usedListings >= overview.usage.listingLimit) {
    return {
      allowed: false,
      code: 'LISTING_LIMIT_REACHED',
      error: formatListingLimitReachedMessage(
        overview.usage.usedListings,
        overview.usage.listingLimit
      ),
      overview,
    };
  }

  return { allowed: true, overview };
}

export async function submitManualPaymentRequest(
  db: SupabaseClient,
  params: {
    dealerId: string;
    userId: string;
    input: SubmitManualPaymentRequestInput;
  }
): Promise<{ ok: true; subscription: DealerSubscriptionRecord } | { ok: false; status: number; error: string }> {
  const { dealerId, userId, input } = params;
  const cleanRef = input.paymentReference.trim();
  if (cleanRef.length < 4 || cleanRef.length > 120) {
    return {
      ok: false,
      status: 400,
      error: 'Please enter a valid payment reference (4 to 120 characters).',
    };
  }

  const plans = await listSubscriptionPlans(db, false);
  const selectedPlan = plans.find((p) => p.id === input.planId);
  if (!selectedPlan || !selectedPlan.isActive) {
    return {
      ok: false,
      status: 404,
      error: 'Selected subscription plan is not available.',
    };
  }

  if (selectedPlan.priceNgn <= 0) {
    return {
      ok: false,
      status: 400,
      error: 'The free starter allowance is already included automatically for approved dealerships. Select a paid plan to request an upgrade.',
    };
  }

  // Prevent duplicate identical payment reference submissions for this dealer
  const { data: existingSubs } = await db
    .from('dealer_subscriptions')
    .select('*')
    .eq('dealer_id', dealerId)
    .order('created_at', { ascending: false })
    .limit(20);

  const duplicatePending = (existingSubs || []).find(
    (s: any) =>
      String(s.payment_reference || '').trim().toLowerCase() === cleanRef.toLowerCase() &&
      String(s.status || '').toLowerCase() === 'pending'
  );
  if (duplicatePending) {
    return {
      ok: false,
      status: 409,
      error: 'A pending subscription request with this payment reference already exists.',
    };
  }

  const nowIso = new Date().toISOString();
  // Always enforce pending state & null entitlement windows — NEVER self-activate or auto-approve dealer
  const candidatePayload: Record<string, unknown> = {
    id: crypto.randomUUID(),
    dealer_id: dealerId,
    plan_id: selectedPlan.id,
    plan_name: selectedPlan.name,
    listing_limit: selectedPlan.listingLimit,
    price_ngn: selectedPlan.priceNgn,
    amount_ngn: selectedPlan.priceNgn,
    duration_days: selectedPlan.durationDays,
    status: 'pending',
    starts_at: null,
    expires_at: null,
    payment_reference: cleanRef,
    payment_notes: input.paymentNotes?.trim() || null,
    payment_evidence_url: input.paymentEvidenceUrl?.trim() || null,
    payment_method: 'manual_transfer',
    requested_by: userId,
    requested_at: nowIso,
    activated_by: null,
    activated_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  let insertedRow: any = null;
  let insertErr: any = null;

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const res = await db
      .from('dealer_subscriptions')
      .insert(candidatePayload)
      .select()
      .single();
    insertedRow = res.data;
    insertErr = res.error;
    if (!insertErr) break;

    const missingCol = extractMissingColumn(insertErr);
    if (missingCol && missingCol in candidatePayload) {
      delete candidatePayload[missingCol];
      continue;
    }
    break;
  }

  if (insertErr || !insertedRow) {
    const errMsg = String(insertErr?.message || '');
    if (insertErr?.code === '23514' || errMsg.toLowerCase().includes('status')) {
      return {
        ok: false,
        status: 409,
        error:
          'Database subscription schema does not yet permit pending payment requests. Apply the additive payment request migration in Supabase SQL Editor.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: insertErr?.message || 'Unable to submit subscription payment request.',
    };
  }

  try {
    await db.from('audit_logs').insert({
      actor_user_id: userId,
      action: 'DEALER_SUBMIT_SUBSCRIPTION_REQUEST',
      target_table: 'dealer_subscriptions',
      target_id: String(insertedRow.id),
      metadata: {
        dealer_id: dealerId,
        plan_id: selectedPlan.id,
        plan_name: selectedPlan.name,
        price_ngn: selectedPlan.priceNgn,
        payment_reference: cleanRef,
      },
    });
  } catch {
    // Non-blocking audit log insert
  }

  const planById = new Map(plans.map((p) => [p.id, p]));
  return {
    ok: true,
    subscription: mapSubscriptionRow(insertedRow, planById),
  };
}

export async function getAdminSubscriptionOverview(
  db: SupabaseClient,
  searchQuery?: string
): Promise<AdminSubscriptionOverview> {
  const [plans, subsRes, dealersRes, carsRes] = await Promise.all([
    listSubscriptionPlans(db, true),
    db
      .from('dealer_subscriptions')
      .select('*')
      .order('created_at', { ascending: false }),
    db
      .from('dealers')
      .select('*'),
    db
      .from('cars')
      .select('dealer_id, status'),
  ]);

  if (subsRes.error) {
    throw new Error(`Unable to load dealer subscriptions: ${subsRes.error.message}`);
  }

  const planById = new Map(plans.map((p) => [p.id, p]));
  const dealerMetaById = new Map<
    string,
    { name?: string | null; email?: string | null; approvalStatus?: string | null }
  >();
  for (const d of dealersRes.data || []) {
    dealerMetaById.set(String((d as any).id), {
      name: (d as any).business_name || (d as any).name || null,
      email: (d as any).email || null,
      approvalStatus: (d as any).dealer_status || null,
    });
  }

  const carsByDealer = new Map<string, Array<{ status?: unknown }>>();
  for (const car of carsRes.data || []) {
    const did = String((car as any).dealer_id || '');
    if (!did) continue;
    const list = carsByDealer.get(did) || [];
    list.push(car as any);
    carsByDealer.set(did, list);
  }

  const dealers: AdminDealerDirectoryItem[] = (dealersRes.data || [])
    .map((d: Record<string, any>) => {
      const id = String(d.id);
      const dealerCars = carsByDealer.get(id) || [];
      return {
        id,
        name: String(d.business_name || d.name || `Dealer ${id.slice(0, 8)}`),
        email: d.email ? String(d.email) : null,
        approvalStatus: d.dealer_status ? String(d.dealer_status) : null,
        qualifyingListingsUsed: countQualifyingListings(dealerCars).qualifyingCount,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const allMapped = (subsRes.data || []).map((row: Record<string, any>) => {
    const mapped = mapSubscriptionRow(row, planById, dealerMetaById);
    const dealerCars = carsByDealer.get(mapped.dealerId) || [];
    mapped.qualifyingListingsUsed = countQualifyingListings(dealerCars).qualifyingCount;
    return mapped;
  });

  const q = (searchQuery || '').trim().toLowerCase();
  const filtered = q
    ? allMapped.filter(
        (s) =>
          (s.dealerName || '').toLowerCase().includes(q) ||
          (s.dealerEmail || '').toLowerCase().includes(q) ||
          s.dealerId.toLowerCase().includes(q) ||
          s.planName.toLowerCase().includes(q) ||
          (s.paymentReference || '').toLowerCase().includes(q) ||
          s.status.toLowerCase().includes(q)
      )
    : allMapped;

  const pendingRequests = filtered.filter((s) => s.status === 'pending');

  return {
    plans,
    subscriptions: filtered,
    pendingRequests,
    dealers,
    summary: {
      totalPlans: plans.length,
      activePlans: plans.filter((p) => p.isActive).length,
      activeSubscriptions: allMapped.filter((s) => s.status === 'active').length,
      pendingRequests: allMapped.filter((s) => s.status === 'pending').length,
      expiredOrCancelled: allMapped.filter(
        (s) => s.status === 'expired' || s.status === 'cancelled'
      ).length,
    },
  };
}

export async function adminSaveSubscriptionPlan(
  userSupabase: SupabaseClient,
  auditDb: SupabaseClient,
  adminUserId: string,
  input: SaveSubscriptionPlanInput
): Promise<{ ok: true; plan?: SubscriptionPlanRecord; data?: unknown } | { ok: false; status: number; error: string }> {
  const cleanName = input.name.trim();
  const featuresArray = Array.isArray(input.features)
    ? input.features.map((f) => f.trim()).filter(Boolean)
    : [];

  const paramVariants: Array<Record<string, unknown>> = [
    {
      p_id: input.id || null,
      p_name: cleanName,
      p_price_ngn: Math.max(0, Math.round(input.priceNgn)),
      p_listing_limit: Math.max(1, Math.round(input.listingLimit)),
      p_duration_days: Math.max(1, Math.round(input.durationDays)),
      p_is_active: input.isActive !== false,
      p_description: input.description?.trim() || null,
      p_features: featuresArray,
    },
    {
      p_plan_id: input.id || null,
      p_name: cleanName,
      p_price_ngn: Math.max(0, Math.round(input.priceNgn)),
      p_listing_limit: Math.max(1, Math.round(input.listingLimit)),
      p_duration_days: Math.max(1, Math.round(input.durationDays)),
      p_is_active: input.isActive !== false,
    },
    {
      p_id: input.id || null,
      p_name: cleanName,
      p_price_ngn: Math.max(0, Math.round(input.priceNgn)),
      p_listing_limit: Math.max(1, Math.round(input.listingLimit)),
      p_duration_days: Math.max(1, Math.round(input.durationDays)),
      p_is_active: input.isActive !== false,
    },
  ];

  let lastError: any = null;
  for (const args of paramVariants) {
    const { data, error } = await userSupabase.rpc('admin_save_subscription_plan', args);
    if (!error) {
      try {
        await auditDb.from('audit_logs').insert({
          actor_user_id: adminUserId,
          action: input.id ? 'ADMIN_UPDATE_SUBSCRIPTION_PLAN' : 'ADMIN_CREATE_SUBSCRIPTION_PLAN',
          target_table: 'dealer_subscription_plans',
          target_id: input.id || (typeof data === 'string' ? data : null),
          metadata: {
            name: cleanName,
            price_ngn: input.priceNgn,
            listing_limit: input.listingLimit,
            duration_days: input.durationDays,
            is_active: input.isActive !== false,
          },
        });
      } catch {
        // non-blocking
      }

      const plan =
        data && typeof data === 'object' && !Array.isArray(data) && (data as any).id
          ? mapPlanRow(data as Record<string, any>)
          : undefined;
      return { ok: true, plan, data };
    }

    lastError = error;
    if (isUnauthorizedRpcError(error)) {
      return {
        ok: false,
        status: 403,
        error: 'Administrator authorization denied by database policy.',
      };
    }
    if (!isRpcSignatureMissingError(error)) {
      return {
        ok: false,
        status: 400,
        error: error.message || 'Unable to save subscription plan.',
      };
    }
  }

  return {
    ok: false,
    status: 502,
    error: lastError?.message || 'Unable to invoke admin_save_subscription_plan RPC.',
  };
}

export async function adminActivateDealerSubscription(
  userSupabase: SupabaseClient,
  auditDb: SupabaseClient,
  adminUserId: string,
  input: ActivateSubscriptionInput
): Promise<{ ok: true; data?: unknown } | { ok: false; status: number; error: string }> {
  // Look up subscription details if only subscriptionId is passed, so we can match whichever RPC signature live DB expects
  let resolvedDealerId = input.dealerId || null;
  let resolvedPlanId = input.planId || null;
  let resolvedRef = input.paymentReference?.trim() || null;

  if (input.subscriptionId) {
    const { data: subRow } = await auditDb
      .from('dealer_subscriptions')
      .select('*')
      .eq('id', input.subscriptionId)
      .maybeSingle();
    if (subRow) {
      resolvedDealerId = resolvedDealerId || String((subRow as any).dealer_id);
      resolvedPlanId = resolvedPlanId || ((subRow as any).plan_id ? String((subRow as any).plan_id) : null);
      resolvedRef = resolvedRef || ((subRow as any).payment_reference ? String((subRow as any).payment_reference) : null);
    }
  }

  const paramVariants: Array<Record<string, unknown>> = [];
  if (input.subscriptionId) {
    paramVariants.push(
      {
        p_subscription_id: input.subscriptionId,
        p_payment_reference: resolvedRef,
        p_notes: input.notes?.trim() || null,
      },
      { p_subscription_id: input.subscriptionId },
      { p_id: input.subscriptionId }
    );
  }
  if (resolvedDealerId && resolvedPlanId) {
    paramVariants.push(
      {
        p_dealer_id: resolvedDealerId,
        p_plan_id: resolvedPlanId,
        p_payment_reference: resolvedRef,
        p_notes: input.notes?.trim() || null,
      },
      {
        p_dealer_id: resolvedDealerId,
        p_plan_id: resolvedPlanId,
      }
    );
  }

  let lastError: any = null;
  for (const args of paramVariants) {
    const { data, error } = await userSupabase.rpc('admin_activate_dealer_subscription', args);
    if (!error) {
      try {
        await auditDb.from('audit_logs').insert({
          actor_user_id: adminUserId,
          action: 'ADMIN_ACTIVATE_DEALER_SUBSCRIPTION',
          target_table: 'dealer_subscriptions',
          target_id: input.subscriptionId || resolvedDealerId,
          metadata: {
            dealer_id: resolvedDealerId,
            plan_id: resolvedPlanId,
            payment_reference: resolvedRef,
          },
        });
      } catch {
        // non-blocking
      }
      return { ok: true, data };
    }

    lastError = error;
    if (isUnauthorizedRpcError(error)) {
      return {
        ok: false,
        status: 403,
        error: 'Administrator authorization denied by database policy.',
      };
    }
    if (!isRpcSignatureMissingError(error)) {
      return {
        ok: false,
        status: 400,
        error: error.message || 'Unable to activate dealer subscription.',
      };
    }
  }

  return {
    ok: false,
    status: 502,
    error: lastError?.message || 'Unable to invoke admin_activate_dealer_subscription RPC.',
  };
}

export async function adminCancelDealerSubscription(
  userSupabase: SupabaseClient,
  auditDb: SupabaseClient,
  adminUserId: string,
  input: CancelSubscriptionInput
): Promise<{ ok: true; data?: unknown } | { ok: false; status: number; error: string }> {
  const paramVariants: Array<Record<string, unknown>> = [
    {
      p_subscription_id: input.subscriptionId,
      p_reason: input.reason?.trim() || null,
    },
    { p_subscription_id: input.subscriptionId },
    { p_id: input.subscriptionId },
  ];

  let lastError: any = null;
  for (const args of paramVariants) {
    const { data, error } = await userSupabase.rpc('admin_cancel_dealer_subscription', args);
    if (!error) {
      try {
        await auditDb.from('audit_logs').insert({
          actor_user_id: adminUserId,
          action: 'ADMIN_CANCEL_DEALER_SUBSCRIPTION',
          target_table: 'dealer_subscriptions',
          target_id: input.subscriptionId,
          metadata: {
            reason: input.reason?.trim() || null,
          },
        });
      } catch {
        // non-blocking
      }
      return { ok: true, data };
    }

    lastError = error;
    if (isUnauthorizedRpcError(error)) {
      return {
        ok: false,
        status: 403,
        error: 'Administrator authorization denied by database policy.',
      };
    }
    if (!isRpcSignatureMissingError(error)) {
      return {
        ok: false,
        status: 400,
        error: error.message || 'Unable to cancel dealer subscription.',
      };
    }
  }

  return {
    ok: false,
    status: 502,
    error: lastError?.message || 'Unable to invoke admin_cancel_dealer_subscription RPC.',
  };
}
