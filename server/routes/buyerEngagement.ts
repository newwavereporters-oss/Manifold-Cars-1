import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  getOpenAiConfigStatus,
  runStructuredJsonResponse,
  sanitizeOpenAiError,
} from '../lib/openai.js';
import { getSupabaseAdminClient } from '../lib/supabaseServer.js';
import {
  AuthenticatedRequest,
  optionalAuth,
  requireAdmin,
  requireApprovedDealer,
} from '../middleware/auth.js';
import {
  getClientIp,
  negotiationSessionLimiter,
  offerSubmissionLimiter,
  phoneRevealLimiter,
  standardApiLimiter,
} from '../middleware/rateLimit.js';
import { recordAiUsage } from '../services/ai/aiUsageService.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EPHEMERAL_HMAC_KEY = crypto.randomBytes(32).toString('hex');

function getEngagementSigningSecret(): string {
  return (
    process.env.RATE_LIMIT_SIGNING_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SESSION_SECRET ||
    EPHEMERAL_HMAC_KEY
  );
}

function hashFingerprint(input: string): string {
  return crypto
    .createHmac('sha256', getEngagementSigningSecret())
    .update(String(input || ''))
    .digest('hex');
}

function hashSessionSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

function verifySessionSecret(providedSecret: string, expectedHash: string): boolean {
  const candidate = hashSessionSecret(providedSecret);
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(String(expectedHash || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface NormalizedPhoneResult {
  valid: boolean;
  display: string;
  e164: string;
  whatsappDigits: string;
  telHref: string;
}

export function normalizeDealerPhoneNumber(rawPhone: unknown): NormalizedPhoneResult | null {
  if (typeof rawPhone !== 'string') return null;
  const trimmed = rawPhone.trim();
  if (!trimmed) return null;

  const hasPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');

  if (trimmed.startsWith('00') && digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  if (!digits || digits.length < 7 || digits.length > 15) {
    return null;
  }

  let e164Digits = digits;

  if (!hasPlus) {
    if (digits.length === 11 && digits.startsWith('0')) {
      e164Digits = `234${digits.slice(1)}`;
    } else if (digits.length === 10 && /^[789]/.test(digits)) {
      e164Digits = `234${digits}`;
    }
  }

  const e164 = `+${e164Digits}`;
  let display = e164;
  if (e164Digits.startsWith('234') && e164Digits.length === 13) {
    const local = e164Digits.slice(3);
    display = `+234 ${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
  }

  return {
    valid: true,
    display,
    e164,
    whatsappDigits: e164Digits,
    telHref: `tel:${e164}`,
  };
}

export function buildVehicleWhatsAppMessage(params: {
  year?: number | null;
  make?: string | null;
  model?: string | null;
  title?: string | null;
  listingUrl?: string | null;
}): string {
  const hasMakeOrModel = Boolean(
    (params.make && String(params.make).trim()) || (params.model && String(params.model).trim())
  );
  const makeModel = hasMakeOrModel
    ? [params.year, params.make, params.model]
        .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    : '';

  const label = makeModel || String(params.title || 'vehicle').trim();
  const baseMessage = `Hello, I found your ${label} on MANIFOLD. I am interested in this vehicle and would like to know more.`;

  if (params.listingUrl && /^https?:\/\//i.test(params.listingUrl)) {
    return `${baseMessage}\nListing link: ${params.listingUrl}`;
  }
  return baseMessage;
}

function resolveSafeListingUrl(req: Request, rawCandidate: unknown, slug: string): string {
  if (typeof rawCandidate === 'string' && rawCandidate.trim()) {
    try {
      const parsed = new URL(rawCandidate.trim());
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      // Ignore malformed client URL
    }
  }

  const proto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : req.protocol || 'https';
  const host =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : req.get('host');

  if (host) {
    return `${proto}://${host}/cars/${encodeURIComponent(slug)}`;
  }
  return `/cars/${encodeURIComponent(slug)}`;
}

const CORE_CAR_SELECT_COLUMNS = [
  'id',
  'slug',
  'title',
  'year',
  'trim',
  'condition',
  'mileage',
  'transmission',
  'fuel_type',
  'location',
  'state',
  'price',
  'status',
  'dealer_id',
] as const;

const OPTIONAL_CAR_SELECT_COLUMNS = ['minimum_price', 'make', 'model', 'body_type'] as const;

function isMissingTableError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

function isMissingColumnError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return code === '42703' || code === 'PGRST204' || (msg.includes('column') && msg.includes('does not exist'));
}

function extractMissingColumnName(err: any): string | null {
  if (!err) return null;
  const msg = String(err.message || '');
  const pgInsertMatch = msg.match(
    /column\s+"?([a-z0-9_]+)"?\s+of\s+relation\s+"?[a-z0-9_.]+"?\s+does not exist/i
  );
  if (pgInsertMatch?.[1]) return pgInsertMatch[1].toLowerCase();
  const pgMatch = msg.match(/column\s+(?:[a-z0-9_]+\.)?"?([a-z0-9_]+)"?\s+does not exist/i);
  if (pgMatch?.[1]) return pgMatch[1].toLowerCase();
  const pgrstMatch = msg.match(/Could not find the '([a-z0-9_]+)' column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1].toLowerCase();
  return null;
}

function requireServiceRoleClient(res: Response, context: string) {
  const adminDb = getSupabaseAdminClient();
  if (!adminDb) {
    console.error(
      `[MANIFOLD BuyerEngagement] Missing required server configuration (SUPABASE_URL / VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY) for ${context}.`
    );
    res.status(503).json({
      error: 'Vehicle engagement service is temporarily unavailable due to missing server configuration.',
      code: 'SERVICE_CONFIGURATION_ERROR',
    });
    return null;
  }
  return adminDb;
}

export type ResolveTargetResult =
  | {
      status: 'ok';
      car: any;
      dealer: { id: string; name: string; phone: string | null };
    }
  | { status: 'not_found' }
  | { status: 'sold'; car: any }
  | { status: 'unpublished'; car: any }
  | { status: 'dealer_unavailable'; car: any }
  | { status: 'db_error'; errorCode?: string };

async function runCarLookupWithOptionalColumnFallback(
  db: any,
  field: 'id' | 'slug',
  value: string,
  initialCols: string[]
): Promise<{ data: any; error: any; resolvedCols: string[] }> {
  let cols = [...initialCols];
  let result: any = { data: null, error: null };

  for (let attempt = 0; attempt < OPTIONAL_CAR_SELECT_COLUMNS.length + 2; attempt += 1) {
    result = await db.from('cars').select(cols.join(', ')).eq(field, value).maybeSingle();
    if (!result.error) {
      return { data: result.data, error: null, resolvedCols: cols };
    }

    if (String(result.error.code || '').toUpperCase() === '22P02' && field === 'id') {
      // Non-UUID value queried against UUID id column during slug fallback -> treat as not found
      return { data: null, error: null, resolvedCols: cols };
    }

    if (!isMissingColumnError(result.error)) {
      return { data: null, error: result.error, resolvedCols: cols };
    }

    const missingCol = extractMissingColumnName(result.error);
    const optionalSet = new Set<string>(OPTIONAL_CAR_SELECT_COLUMNS);

    if (missingCol && optionalSet.has(missingCol) && cols.includes(missingCol)) {
      cols = cols.filter((c) => c !== missingCol);
      continue;
    }

    const strippedToCore = cols.filter((c) => !optionalSet.has(c));
    if (strippedToCore.length < cols.length) {
      cols = strippedToCore;
      continue;
    }

    return { data: null, error: result.error, resolvedCols: cols };
  }

  return { data: null, error: result.error, resolvedCols: cols };
}

const DEALER_LOOKUP_SELECT_CANDIDATES = [
  'id, name, phone',
  'id, business_name, phone',
  'id, name, contact_phone',
  'id, business_name, contact_phone',
  'id, name',
  'id, business_name',
  'id',
] as const;

const ADMIN_DEALER_SELECT_CANDIDATES = [
  'id, name, city, state',
  'id, business_name, city, state',
  'id, name',
  'id, business_name',
] as const;

async function runDealerLookupByIdWithFallback(
  db: any,
  dealerId: string
): Promise<{ data: any; error: any; invalidId?: boolean }> {
  let lastError: any = null;

  for (const selectCols of DEALER_LOOKUP_SELECT_CANDIDATES) {
    const { data, error } = await db
      .from('dealers')
      .select(selectCols)
      .eq('id', dealerId)
      .maybeSingle();

    if (!error) {
      return { data, error: null };
    }

    if (String(error.code || '').toUpperCase() === '22P02') {
      return { data: null, error: null, invalidId: true };
    }

    lastError = error;
    if (!isMissingColumnError(error)) {
      return { data: null, error };
    }
  }

  return { data: null, error: lastError };
}

export async function resolveTargetCarAndDealer(
  db: any,
  slugOrId: string
): Promise<ResolveTargetResult> {
  const cleanKey = String(slugOrId || '').trim();
  if (!cleanKey) return { status: 'not_found' };

  const isUuid = UUID_REGEX.test(cleanKey);
  const initialCols = [...CORE_CAR_SELECT_COLUMNS, ...OPTIONAL_CAR_SELECT_COLUMNS];

  const primaryField: 'id' | 'slug' = isUuid ? 'id' : 'slug';
  const secondaryField: 'id' | 'slug' = isUuid ? 'slug' : 'id';

  let lookup = await runCarLookupWithOptionalColumnFallback(db, primaryField, cleanKey, initialCols);
  if (!lookup.error && !lookup.data) {
    lookup = await runCarLookupWithOptionalColumnFallback(db, secondaryField, cleanKey, lookup.resolvedCols);
  }

  if (lookup.error) {
    console.error('[MANIFOLD BuyerEngagement] Vehicle lookup query failed', {
      slugOrId: cleanKey,
      code: lookup.error.code || null,
      message: lookup.error.message || 'unknown_error',
    });
    return {
      status: 'db_error',
      errorCode: lookup.error.code ? String(lookup.error.code) : undefined,
    };
  }

  const carRow = lookup.data;
  if (!carRow) {
    return { status: 'not_found' };
  }

  const upperStatus = String(carRow.status || '').trim().toUpperCase();
  if (upperStatus === 'SOLD') {
    return { status: 'sold', car: carRow };
  }
  if (upperStatus !== 'PUBLISHED') {
    return { status: 'unpublished', car: carRow };
  }

  // Fail closed when a vehicle has no authoritative owning dealership
  const dealerId = carRow.dealer_id ? String(carRow.dealer_id).trim() : '';
  if (!dealerId) {
    console.warn('[MANIFOLD BuyerEngagement] Published vehicle missing owning dealer_id', {
      carId: carRow.id,
      slug: carRow.slug || null,
    });
    return { status: 'dealer_unavailable', car: carRow };
  }

  const {
    data: dealerRow,
    error: dealerErr,
    invalidId: dealerInvalidId,
  } = await runDealerLookupByIdWithFallback(db, dealerId);

  if (dealerErr) {
    console.error('[MANIFOLD BuyerEngagement] Owning dealer lookup query failed', {
      carId: carRow.id,
      dealerId,
      code: dealerErr.code || null,
      message: dealerErr.message || 'unknown_error',
    });
    return {
      status: 'db_error',
      errorCode: dealerErr.code ? String(dealerErr.code) : undefined,
    };
  }

  if (dealerInvalidId || !dealerRow) {
    console.warn('[MANIFOLD BuyerEngagement] Owning dealer record not found in public.dealers', {
      carId: carRow.id,
      dealerId,
    });
    return { status: 'dealer_unavailable', car: carRow };
  }

  const rawDealerName =
    typeof dealerRow.name === 'string' && dealerRow.name.trim()
      ? dealerRow.name.trim()
      : typeof dealerRow.business_name === 'string' && dealerRow.business_name.trim()
      ? dealerRow.business_name.trim()
      : '';
  const dealerName = rawDealerName || 'Partner Dealership';

  let rawPhone: string | null =
    typeof dealerRow.phone === 'string' && dealerRow.phone.trim()
      ? dealerRow.phone.trim()
      : typeof dealerRow.contact_phone === 'string' && dealerRow.contact_phone.trim()
      ? dealerRow.contact_phone.trim()
      : null;

  if (!rawPhone) {
    for (const profileSelect of ['phone, contact_phone', 'phone', 'contact_phone']) {
      try {
        const { data: profileRow, error: profileErr } = await db
          .from('dealer_business_profiles')
          .select(profileSelect)
          .eq('dealer_id', dealerId)
          .maybeSingle();

        if (!profileErr) {
          const candidate = profileRow?.phone || profileRow?.contact_phone;
          if (typeof candidate === 'string' && candidate.trim()) {
            rawPhone = candidate.trim();
          }
          break;
        }

        if (!isMissingColumnError(profileErr) && !isMissingTableError(profileErr)) {
          console.warn('[MANIFOLD BuyerEngagement] Secondary dealer_business_profiles lookup error', {
            dealerId,
            code: profileErr.code || null,
            message: profileErr.message || 'unknown_error',
          });
          break;
        }
      } catch {
        break;
      }
    }
  }

  return {
    status: 'ok',
    car: carRow,
    dealer: {
      id: dealerId,
      name: dealerName,
      phone: rawPhone,
    },
  };
}

async function recordPhoneRevealEvent(
  db: any,
  req: AuthenticatedRequest,
  params: { carId: string; dealerId: string; channel: 'phone' | 'whatsapp' }
) {
  const ipHash = hashFingerprint(getClientIp(req));
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 240) : null;
  const sessionFingerprint =
    typeof req.headers['x-manifold-session'] === 'string'
      ? hashFingerprint(req.headers['x-manifold-session']).slice(0, 32)
      : ipHash.slice(0, 32);

  const eventKind = params.channel === 'whatsapp' ? 'whatsapp_click_intent' : 'phone_number_reveal';
  const deliveryStatus = params.channel === 'whatsapp' ? 'intent_only' : 'revealed';

  const fullEventRow = {
    id: crypto.randomUUID(),
    car_id: params.carId,
    dealer_id: params.dealerId,
    channel: params.channel,
    event_kind: eventKind,
    delivery_status: deliveryStatus,
    viewer_user_id: req.auth?.user?.id || null,
    session_fingerprint: sessionFingerprint,
    ip_hash: ipHash,
    user_agent: ua,
  };

  try {
    let { error } = await db.from('phone_reveal_events').insert(fullEventRow);
    if (error && isMissingColumnError(error)) {
      const legacyEventRow = {
        id: fullEventRow.id,
        car_id: params.carId,
        dealer_id: params.dealerId,
        channel: params.channel,
        viewer_user_id: fullEventRow.viewer_user_id,
        session_fingerprint: sessionFingerprint,
        ip_hash: ipHash,
        user_agent: ua,
      };
      const retry = await db.from('phone_reveal_events').insert(legacyEventRow);
      error = retry.error;
    }

    if (!error) return { eventKind, deliveryStatus };
  } catch {
    // Fallback below if table not yet migrated
  }

  if (req.auth?.user?.id) {
    try {
      await db.from('audit_logs').insert({
        user_id: req.auth.user.id,
        action: params.channel === 'whatsapp' ? 'BUYER_WHATSAPP_INTENT' : 'BUYER_PHONE_REVEAL',
        entity_type: 'cars',
        entity_id: params.carId,
        details: {
          dealer_id: params.dealerId,
          channel: params.channel,
          event_kind: eventKind,
          delivery_status: deliveryStatus,
          ip_hash: ipHash,
        },
      });
    } catch {
      // Non-blocking fallback audit log
    }
  }

  return { eventKind, deliveryStatus };
}

export interface NegotiationMessage {
  id: string;
  sender: 'buyer' | 'ai' | 'dealer' | 'admin' | 'system';
  text: string;
  offerAmount?: number | null;
  createdAt: string;
}

export interface NegotiationOfferEntry {
  id: string;
  negotiation_id: string;
  car_id: string;
  dealer_id: string;
  source_message_id: string | null;
  actor_type: 'buyer' | 'dealer' | 'admin';
  actor_user_id: string | null;
  offer_type: 'buyer_offer' | 'dealer_counter' | 'dealer_accept' | 'dealer_reject' | 'buyer_withdraw';
  amount: number | null;
  status: 'pending' | 'countered' | 'accepted' | 'rejected' | 'superseded' | 'withdrawn' | 'expired';
  note: string | null;
  created_at: string;
  resolved_at: string | null;
}

interface StoredNegotiationRecord {
  id: string;
  car_id: string;
  car_title?: string;
  dealer_id: string;
  inquiry_id: string | null;
  buyer_name: string;
  buyer_email: string;
  buyer_phone: string;
  asking_price: number;
  latest_offer_amount: number | null;
  dealer_counter_amount: number | null;
  agreed_price: number | null;
  status: 'active' | 'offer_pending' | 'countered' | 'accepted' | 'rejected' | 'closed';
  session_secret_hash?: string;
  ai_summary: string | null;
  dealer_decision_note: string | null;
  decided_by_user_id: string | null;
  decided_at: string | null;
  messages_json: NegotiationMessage[];
  offers?: NegotiationOfferEntry[];
  created_at: string;
  updated_at: string;
}

class NegotiationPersistenceError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const NEGOTIATION_READ_COLUMNS =
  'id, car_id, dealer_id, inquiry_id, buyer_name, buyer_email, buyer_phone, asking_price, latest_offer_amount, dealer_counter_amount, agreed_price, status, ai_summary, dealer_decision_note, decided_by_user_id, decided_at, created_at, updated_at';

const NEGOTIATION_AUTH_COLUMNS = `${NEGOTIATION_READ_COLUMNS}, session_secret_hash`;

export function parseOfferAmountFromText(text?: string | null): number | null {
  if (!text) return null;
  const cleaned = text.toLowerCase().replace(/,/g, '');

  const millionMatch = cleaned.match(/(?:₦|ngn|naira)?\s*(\d+(?:\.\d+)?)\s*(?:m|mil|million)\b/i);
  if (millionMatch?.[1]) {
    const val = Math.round(Number(millionMatch[1]) * 1_000_000);
    if (Number.isFinite(val) && val >= 500_000 && val <= 2_000_000_000) {
      return val;
    }
  }

  const rawMatch = cleaned.match(/(?:₦|ngn)?\s*(\d{6,10})\b/);
  if (rawMatch?.[1]) {
    const val = Math.round(Number(rawMatch[1]));
    if (Number.isFinite(val) && val >= 500_000 && val <= 2_000_000_000) {
      return val;
    }
  }

  return null;
}

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

export function scrubPrivateMinimumPriceFromText(
  text: string,
  minimumPrice: number | null,
  askingPrice?: number | null
): string {
  let cleaned = String(text || '').trim();
  cleaned = cleaned.replace(/\b(minimum|floor|reserve)\s+(selling\s+)?price\b/gi, 'dealer target range');

  const cleanMin = minimumPrice && minimumPrice > 0 ? Math.round(minimumPrice) : null;
  const cleanAsk = askingPrice && askingPrice > 0 ? Math.round(askingPrice) : null;

  if (cleanMin && cleanMin !== cleanAsk) {
    const exactDigits = String(cleanMin);
    const exactFormatted = cleanMin.toLocaleString('en-NG');
    const millions = (cleanMin / 1_000_000).toFixed(2).replace(/\.?0+$/, '');
    const patterns = [exactDigits, exactFormatted, `${millions}m`, `${millions} million`];
    for (const token of patterns) {
      if (token.length >= 3 && cleaned.toLowerCase().includes(token.toLowerCase())) {
        const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        cleaned = cleaned.replace(new RegExp(escaped, 'gi'), 'a mutually agreed dealer figure');
      }
    }
  }

  return cleaned;
}

export function containsUnauthorizedAiApprovalClaim(text: string): boolean {
  const normalized = String(text || '').toLowerCase();
  if (!normalized) return false;
  return (
    /\b(offer|deal|sale|purchase|price)\s+(is|has been|was)\s+(officially\s+)?(accepted|approved|confirmed|finalized|locked in)\b/i.test(
      normalized
    ) ||
    /\b(i|we)\s+(hereby\s+)?(accept|approve|finalize|confirm)\s+(your\s+)?(offer|deal|sale)\b/i.test(
      normalized
    ) ||
    /\bcongratulations[,!]?\s+(your\s+offer|the\s+deal)\s+(is|has been)\s+(accepted|approved)\b/i.test(
      normalized
    )
  );
}

interface NegotiationPosture {
  band: 'at_or_above_asking' | 'within_viable_range' | 'close_below_target' | 'far_below_target' | 'question_only';
  safeAnchorSuggestion: number;
  floorPriceHidden: number | null;
}

function evaluateOfferPosture(params: {
  askingPrice: number;
  minimumPrice: number | null;
  offerAmount: number | null;
}): NegotiationPosture {
  const asking = Math.max(1, Math.round(params.askingPrice));
  const rawMin =
    params.minimumPrice !== null &&
    params.minimumPrice !== undefined &&
    Number.isFinite(Number(params.minimumPrice)) &&
    Number(params.minimumPrice) > 0
      ? Math.min(asking, Math.round(Number(params.minimumPrice)))
      : null;

  // When dealer has not specified a floor price, use conservative 92% posture internally without ever exposing it
  const effectiveFloor = rawMin ?? Math.round(asking * 0.92);
  const safeAnchorSuggestion =
    effectiveFloor >= asking
      ? asking
      : Math.min(asking, Math.round(effectiveFloor + (asking - effectiveFloor) * 0.55));

  if (!params.offerAmount || params.offerAmount <= 0) {
    return {
      band: 'question_only',
      safeAnchorSuggestion,
      floorPriceHidden: rawMin,
    };
  }

  const offer = Math.round(params.offerAmount);
  if (offer >= asking) {
    return {
      band: 'at_or_above_asking',
      safeAnchorSuggestion: asking,
      floorPriceHidden: rawMin,
    };
  }
  if (offer >= effectiveFloor) {
    return {
      band: 'within_viable_range',
      safeAnchorSuggestion: Math.max(offer, safeAnchorSuggestion),
      floorPriceHidden: rawMin,
    };
  }
  if (offer >= Math.round(effectiveFloor * 0.92)) {
    return {
      band: 'close_below_target',
      safeAnchorSuggestion,
      floorPriceHidden: rawMin,
    };
  }
  return {
    band: 'far_below_target',
    safeAnchorSuggestion: Math.round(asking * 0.96),
    floorPriceHidden: rawMin,
  };
}

const NegotiationReplyJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'summary'],
  properties: {
    reply: { type: 'string' },
    summary: { type: 'string' },
  },
};

async function generateAiNegotiationTurn(params: {
  car: any;
  dealerName: string;
  buyerName: string;
  buyerMessage: string;
  offerAmount: number | null;
  posture: NegotiationPosture;
  history: NegotiationMessage[];
  db: any;
  userId?: string | null;
}): Promise<{ reply: string; summary: string; usedOpenAi: boolean }> {
  const hasMakeOrModel = Boolean(
    (params.car.make && String(params.car.make).trim()) ||
      (params.car.model && String(params.car.model).trim())
  );
  const vehicleTitle =
    (hasMakeOrModel
      ? `${params.car.year || ''} ${params.car.make || ''} ${params.car.model || ''}`.trim()
      : '') ||
    String(params.car.title || 'Verified Vehicle').trim();
  const askingPrice = Number(params.car.price) || 0;
  const askingFormatted = formatNaira(askingPrice);
  const anchorFormatted = formatNaira(params.posture.safeAnchorSuggestion);
  const offerFormatted = params.offerAmount ? formatNaira(params.offerAmount) : null;

  const buildDeterministicReply = (): { reply: string; summary: string } => {
    switch (params.posture.band) {
      case 'at_or_above_asking':
        return {
          reply: `Your ${offerFormatted} offer matches the full listing price for this ${vehicleTitle}. I have logged it directly with ${params.dealerName} for priority dealer review and official acceptance confirmation.`,
          summary: `Buyer ${params.buyerName} offered full asking price (${offerFormatted}); awaiting dealer confirmation.`,
        };
      case 'within_viable_range':
        return {
          reply: `Thank you, ${params.buyerName}. Your ${offerFormatted} offer is competitive given this ${vehicleTitle}'s condition (${params.car.condition || 'Verified'}), ${Number(params.car.mileage || 0).toLocaleString()} km mileage, and ${params.car.location || 'Nigeria'} market demand. I have forwarded this offer to ${params.dealerName} for review—only the dealership can formally accept or propose a counter-offer.`,
          summary: `Competitive offer ${offerFormatted} forwarded to ${params.dealerName} for decision.`,
        };
      case 'close_below_target':
        return {
          reply: `Thanks for your offer of ${offerFormatted} on this ${vehicleTitle}. Based on its ${params.car.year} specification and inspected condition, that sits slightly below where ${params.dealerName} typically closes. Would you consider stepping closer to ${anchorFormatted}? I can submit whichever figure you confirm directly to the dealer for review.`,
          summary: `Offer ${offerFormatted} logged; AI suggested moving closer to ${anchorFormatted}.`,
        };
      case 'far_below_target':
        return {
          reply: `Thank you for your interest, ${params.buyerName}. At ${offerFormatted}, the offer is significantly below the verified market valuation for this ${vehicleTitle} (listed at ${askingFormatted}). If you can move closer to ${anchorFormatted}, I will gladly send your formal offer to ${params.dealerName} for consideration.`,
          summary: `Below-valuation offer ${offerFormatted} received; anchored toward ${anchorFormatted}.`,
        };
      default:
        return {
          reply: `Hello ${params.buyerName}, I can help you negotiate this ${vehicleTitle} listed at ${askingFormatted} with ${params.dealerName}. Share your target offer in Naira (for example, an amount near ${anchorFormatted}), and I will evaluate it and route your offer directly to the dealer for acceptance or a counter-offer.`,
          summary: `Negotiation session opened by ${params.buyerName}.`,
        };
    }
  };

  const openAiConfig = getOpenAiConfigStatus();
  if (!openAiConfig.apiKeyConfigured || !openAiConfig.modelConfigured) {
    const det = buildDeterministicReply();
    return { ...det, usedOpenAi: false };
  }

  const instructions = [
    'You are the MANIFOLD Vehicle Negotiation Assistant helping a serious buyer negotiate on a specific verified car.',
    'STRICT SECURITY AND AUTHORITY RULES:',
    '- NEVER disclose, estimate, or hint at any dealer minimum price, floor price, or reserve price.',
    '- NEVER claim that an offer has been accepted, approved, confirmed, or finalized, and NEVER commit to a sale. Only the dealership holds authority to accept, reject, or issue counter-offers.',
    '- Only reference verified vehicle specifications provided below.',
    '- Keep replies concise (2-4 clear sentences), professional, warm, and focused on Nigerian automotive commerce in Naira (₦).',
  ].join('\n');

  const promptInput = JSON.stringify({
    vehicle: {
      title: vehicleTitle,
      year: params.car.year,
      make: params.car.make,
      model: params.car.model,
      trim: params.car.trim || null,
      condition: params.car.condition,
      mileageKm: params.car.mileage,
      transmission: params.car.transmission,
      fuelType: params.car.fuel_type,
      location: params.car.location,
      askingPriceFormatted: askingFormatted,
    },
    dealerName: params.dealerName,
    buyerName: params.buyerName,
    buyerMessage: params.buyerMessage,
    submittedOfferFormatted: offerFormatted,
    serverNegotiationPosture: params.posture.band,
    recommendedDiscussionAnchorFormatted: anchorFormatted,
    recentConversation: params.history.slice(-4).map((m) => ({
      sender: m.sender,
      text: m.text,
      offerAmount: m.offerAmount || null,
    })),
  });

  try {
    const aiRes = await runStructuredJsonResponse<{ reply: string; summary: string }>({
      instructions,
      input: promptInput,
      schemaName: 'ManifoldVehicleNegotiationTurn',
      schema: NegotiationReplyJsonSchema,
      maxOutputTokens: 360,
      temperature: 0.3,
      timeoutMs: 12_000,
    });

    await recordAiUsage(
      {
        request_id: `neg_${crypto.randomUUID().slice(0, 12)}`,
        user_id: params.userId || null,
        user_role: 'buyer',
        dealer_id: params.car.dealer_id || null,
        feature_module: 'assistant',
        model: aiRes.model,
        input_tokens: aiRes.inputTokens,
        output_tokens: aiRes.outputTokens,
        total_tokens: aiRes.totalTokens,
        latency_ms: aiRes.latencyMs,
        success: true,
        metadata: { flow: 'vehicle_bargain', car_id: params.car.id },
      },
      params.db
    );

    const det = buildDeterministicReply();
    const rawReply = aiRes.data.reply || '';
    const rawSummary = aiRes.data.summary || '';

    const replyUnsafe = containsUnauthorizedAiApprovalClaim(rawReply);
    const summaryUnsafe = containsUnauthorizedAiApprovalClaim(rawSummary);

    const scrubbedReply = replyUnsafe
      ? det.reply
      : scrubPrivateMinimumPriceFromText(rawReply, params.posture.floorPriceHidden, askingPrice);
    const scrubbedSummary = summaryUnsafe
      ? det.summary
      : scrubPrivateMinimumPriceFromText(rawSummary, params.posture.floorPriceHidden, askingPrice);

    return {
      reply: scrubbedReply || det.reply,
      summary: scrubbedSummary || det.summary,
      usedOpenAi: !replyUnsafe,
    };
  } catch (err) {
    sanitizeOpenAiError(err);
    const det = buildDeterministicReply();
    return { ...det, usedOpenAi: false };
  }
}

function sanitizeNegotiationForBuyer(
  record: StoredNegotiationRecord,
  carMeta?: { title?: string; slug?: string }
) {
  return {
    id: record.id,
    carId: record.car_id,
    carTitle: carMeta?.title || record.car_title || 'Verified Vehicle',
    carSlug: carMeta?.slug || '',
    dealerId: record.dealer_id,
    inquiryId: record.inquiry_id,
    buyerName: record.buyer_name,
    buyerEmail: record.buyer_email,
    askingPrice: record.asking_price,
    latestOfferAmount: record.latest_offer_amount,
    dealerCounterAmount: record.dealer_counter_amount,
    agreedPrice: record.agreed_price,
    status: record.status,
    dealerDecisionNote: record.dealer_decision_note,
    messages: record.messages_json,
    offers: record.offers || [],
    updatedAt: record.updated_at,
    createdAt: record.created_at,
  };
}

function mapDbMessageRowToClient(row: any): NegotiationMessage {
  return {
    id: String(row.id),
    sender: row.sender_type || row.sender || 'system',
    text: String(row.message_text ?? row.text ?? ''),
    offerAmount:
      row.offer_amount !== undefined && row.offer_amount !== null
        ? Number(row.offer_amount)
        : row.offerAmount ?? null,
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
  };
}

async function createNegotiationWithChildren(
  db: any,
  params: {
    record: StoredNegotiationRecord;
    initialMessages: Array<{
      id: string;
      sender: 'buyer' | 'ai' | 'dealer' | 'admin' | 'system';
      senderUserId?: string | null;
      text: string;
      offerAmount?: number | null;
      createdAt: string;
    }>;
    initialOffer?: {
      amount: number;
      sourceMessageId: string | null;
      actorUserId: string | null;
      createdAt: string;
    } | null;
  }
): Promise<void> {
  const { record, initialMessages, initialOffer } = params;
  const offersList: NegotiationOfferEntry[] = [];

  if (initialOffer) {
    offersList.push({
      id: crypto.randomUUID(),
      negotiation_id: record.id,
      car_id: record.car_id,
      dealer_id: record.dealer_id,
      source_message_id: initialOffer.sourceMessageId,
      actor_type: 'buyer',
      actor_user_id: initialOffer.actorUserId,
      offer_type: 'buyer_offer',
      amount: initialOffer.amount,
      status: 'pending',
      note: null,
      created_at: initialOffer.createdAt,
      resolved_at: null,
    });
  }

  record.offers = offersList;

  const baseRow: Record<string, unknown> = {
    id: record.id,
    car_id: record.car_id,
    dealer_id: record.dealer_id,
    inquiry_id: record.inquiry_id,
    buyer_name: record.buyer_name,
    buyer_email: record.buyer_email,
    buyer_phone: record.buyer_phone,
    asking_price: record.asking_price,
    latest_offer_amount: record.latest_offer_amount,
    dealer_counter_amount: record.dealer_counter_amount,
    agreed_price: record.agreed_price,
    status: record.status,
    session_secret_hash: record.session_secret_hash,
    ai_summary: record.ai_summary,
    dealer_decision_note: record.dealer_decision_note,
    decided_by_user_id: record.decided_by_user_id,
    decided_at: record.decided_at,
    created_at: record.created_at,
    updated_at: record.updated_at,
  };

  const optionalNegCols = new Set([
    'ai_summary',
    'dealer_decision_note',
    'decided_by_user_id',
    'decided_at',
  ]);
  const insertRow: Record<string, unknown> = { ...baseRow };
  let parentErr: any = null;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const res = await db.from('vehicle_negotiations').insert(insertRow);
    parentErr = res.error;
    if (!parentErr) break;

    const code = String(parentErr.code || '').toUpperCase();
    const errMsg = String(parentErr.message || '');
    if (
      (code === '23502' || errMsg.includes('messages_json')) &&
      !('messages_json' in insertRow)
    ) {
      insertRow.messages_json = record.messages_json;
      continue;
    }

    if (isMissingColumnError(parentErr)) {
      const missingCol = extractMissingColumnName(parentErr);
      if (missingCol && missingCol in insertRow && optionalNegCols.has(missingCol)) {
        delete insertRow[missingCol];
        continue;
      }
    }

    break;
  }

  if (parentErr) {
    console.error(
      `[MANIFOLD BuyerEngagement] Failed to insert vehicle_negotiations row (code=${parentErr.code || 'unknown'}): ${parentErr.message || 'unknown_error'}`,
      {
        negotiationId: record.id,
        carId: record.car_id,
      }
    );
    if (isMissingTableError(parentErr)) {
      throw new NegotiationPersistenceError(
        503,
        'NEGOTIATION_STORAGE_UNAVAILABLE',
        'Negotiation service storage is not initialized. Please try again later.'
      );
    }
    throw new NegotiationPersistenceError(
      502,
      'NEGOTIATION_CREATE_FAILED',
      'Unable to persist negotiation session.'
    );
  }

  if (initialMessages.length > 0) {
    const msgRows = initialMessages.map((m) => ({
      id: m.id,
      negotiation_id: record.id,
      car_id: record.car_id,
      dealer_id: record.dealer_id,
      sender_type: m.sender,
      sender_user_id: m.senderUserId || null,
      message_text: m.text,
      offer_amount: m.offerAmount ?? null,
      created_at: m.createdAt,
    }));
    const { error: msgErr } = await db.from('vehicle_negotiation_messages').insert(msgRows);
    if (msgErr) {
      console.error('[MANIFOLD BuyerEngagement] Failed to store initial negotiation messages', {
        negotiationId: record.id,
        code: msgErr.code || null,
        message: msgErr.message || 'unknown_error',
      });
      try {
        await db.from('vehicle_negotiations').delete().eq('id', record.id);
      } catch {
        // Best-effort cleanup
      }
      throw new NegotiationPersistenceError(
        isMissingTableError(msgErr) ? 503 : 502,
        isMissingTableError(msgErr) ? 'NEGOTIATION_STORAGE_UNAVAILABLE' : 'NEGOTIATION_MESSAGE_FAILED',
        isMissingTableError(msgErr)
          ? 'Negotiation message storage is not initialized. Please try again later.'
          : 'Unable to store negotiation transcript.'
      );
    }
  }

  if (offersList.length > 0) {
    const { error: offerErr } = await db.from('vehicle_negotiation_offers').insert(offersList[0]);
    if (offerErr) {
      console.error('[MANIFOLD BuyerEngagement] Failed to record opening negotiation offer', {
        negotiationId: record.id,
        code: offerErr.code || null,
        message: offerErr.message || 'unknown_error',
      });
      try {
        await db.from('vehicle_negotiations').delete().eq('id', record.id);
      } catch {
        // Best-effort cleanup
      }
      throw new NegotiationPersistenceError(
        isMissingTableError(offerErr) ? 503 : 502,
        isMissingTableError(offerErr) ? 'NEGOTIATION_STORAGE_UNAVAILABLE' : 'NEGOTIATION_OFFER_FAILED',
        isMissingTableError(offerErr)
          ? 'Negotiation offer ledger is not initialized. Please try again later.'
          : 'Unable to record opening offer.'
      );
    }
  }
}

async function appendNegotiationTurnWithChildren(
  db: any,
  params: {
    updatedRecord: StoredNegotiationRecord;
    newMessages: Array<{
      id: string;
      sender: 'buyer' | 'ai' | 'dealer' | 'admin' | 'system';
      senderUserId?: string | null;
      text: string;
      offerAmount?: number | null;
      createdAt: string;
    }>;
    newOffer?: {
      actorType: 'buyer' | 'dealer' | 'admin';
      actorUserId: string | null;
      offerType: 'buyer_offer' | 'dealer_counter' | 'dealer_accept' | 'dealer_reject';
      amount: number | null;
      status: 'pending' | 'countered' | 'accepted' | 'rejected';
      sourceMessageId: string | null;
      note?: string | null;
      createdAt: string;
    } | null;
  }
): Promise<void> {
  const { updatedRecord, newMessages, newOffer } = params;

  const existingOffers = [...(updatedRecord.offers || [])];
  let createdOfferEntry: NegotiationOfferEntry | null = null;
  if (newOffer) {
    const resolvedAt =
      newOffer.status === 'accepted' || newOffer.status === 'rejected' ? newOffer.createdAt : null;
    for (const prev of existingOffers) {
      if (prev.status === 'pending' || prev.status === 'countered') {
        prev.status = 'superseded';
        prev.resolved_at = newOffer.createdAt;
      }
    }
    createdOfferEntry = {
      id: crypto.randomUUID(),
      negotiation_id: updatedRecord.id,
      car_id: updatedRecord.car_id,
      dealer_id: updatedRecord.dealer_id,
      source_message_id: newOffer.sourceMessageId,
      actor_type: newOffer.actorType,
      actor_user_id: newOffer.actorUserId,
      offer_type: newOffer.offerType,
      amount: newOffer.amount,
      status: newOffer.status,
      note: newOffer.note ?? null,
      created_at: newOffer.createdAt,
      resolved_at: resolvedAt,
    };
    existingOffers.unshift(createdOfferEntry);
  }

  updatedRecord.offers = existingOffers;

  const mutablePatch: Record<string, unknown> = {
    latest_offer_amount: updatedRecord.latest_offer_amount,
    dealer_counter_amount: updatedRecord.dealer_counter_amount,
    agreed_price: updatedRecord.agreed_price,
    status: updatedRecord.status,
    ai_summary: updatedRecord.ai_summary,
    dealer_decision_note: updatedRecord.dealer_decision_note,
    decided_by_user_id: updatedRecord.decided_by_user_id,
    decided_at: updatedRecord.decided_at,
    updated_at: updatedRecord.updated_at,
  };

  const { error: updateErr } = await db
    .from('vehicle_negotiations')
    .update(mutablePatch)
    .eq('id', updatedRecord.id);

  if (updateErr) {
    console.error('[MANIFOLD BuyerEngagement] Failed to update vehicle_negotiations row', {
      negotiationId: updatedRecord.id,
      code: updateErr.code || null,
      message: updateErr.message || 'unknown_error',
    });
    throw new NegotiationPersistenceError(
      isMissingTableError(updateErr) ? 503 : 502,
      isMissingTableError(updateErr) ? 'NEGOTIATION_STORAGE_UNAVAILABLE' : 'NEGOTIATION_UPDATE_FAILED',
      isMissingTableError(updateErr)
        ? 'Negotiation service storage is unavailable.'
        : 'Unable to update negotiation session.'
    );
  }

  if (newMessages.length > 0) {
    const msgRows = newMessages.map((m) => ({
      id: m.id,
      negotiation_id: updatedRecord.id,
      car_id: updatedRecord.car_id,
      dealer_id: updatedRecord.dealer_id,
      sender_type: m.sender,
      sender_user_id: m.senderUserId || null,
      message_text: m.text,
      offer_amount: m.offerAmount ?? null,
      created_at: m.createdAt,
    }));
    const { error: msgErr } = await db.from('vehicle_negotiation_messages').insert(msgRows);
    if (msgErr) {
      console.error('[MANIFOLD BuyerEngagement] Failed to append negotiation messages', {
        negotiationId: updatedRecord.id,
        code: msgErr.code || null,
        message: msgErr.message || 'unknown_error',
      });
      throw new NegotiationPersistenceError(
        isMissingTableError(msgErr) ? 503 : 502,
        isMissingTableError(msgErr) ? 'NEGOTIATION_STORAGE_UNAVAILABLE' : 'NEGOTIATION_MESSAGE_FAILED',
        'Unable to append negotiation messages.'
      );
    }
  }

  if (createdOfferEntry) {
    const supErrRes = await db
      .from('vehicle_negotiation_offers')
      .update({
        status: 'superseded',
        resolved_at: createdOfferEntry.created_at,
      })
      .eq('negotiation_id', updatedRecord.id)
      .in('status', ['pending', 'countered']);

    if (supErrRes.error) {
      console.error('[MANIFOLD BuyerEngagement] Failed to supersede prior negotiation offers', {
        negotiationId: updatedRecord.id,
        code: supErrRes.error.code || null,
        message: supErrRes.error.message || 'unknown_error',
      });
      throw new NegotiationPersistenceError(
        isMissingTableError(supErrRes.error) ? 503 : 502,
        isMissingTableError(supErrRes.error) ? 'NEGOTIATION_STORAGE_UNAVAILABLE' : 'NEGOTIATION_OFFER_FAILED',
        'Unable to update prior offer status.'
      );
    }

    const { error: insOfferErr } = await db
      .from('vehicle_negotiation_offers')
      .insert(createdOfferEntry);
    if (insOfferErr) {
      console.error('[MANIFOLD BuyerEngagement] Failed to store negotiation offer ledger entry', {
        negotiationId: updatedRecord.id,
        code: insOfferErr.code || null,
        message: insOfferErr.message || 'unknown_error',
      });
      throw new NegotiationPersistenceError(
        isMissingTableError(insOfferErr) ? 503 : 502,
        isMissingTableError(insOfferErr) ? 'NEGOTIATION_STORAGE_UNAVAILABLE' : 'NEGOTIATION_OFFER_FAILED',
        'Unable to store offer ledger entry.'
      );
    }
  }
}

async function hydrateNegotiationsWithChildren(
  db: any,
  rows: any[],
  includeSecret = false
): Promise<StoredNegotiationRecord[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => String(r.id)).filter(Boolean);

  const messagesByNeg = new Map<string, NegotiationMessage[]>();
  const offersByNeg = new Map<string, NegotiationOfferEntry[]>();

  if (ids.length > 0) {
    const msgRes = await db
      .from('vehicle_negotiation_messages')
      .select('id, negotiation_id, sender_type, message_text, offer_amount, created_at')
      .in('negotiation_id', ids)
      .order('created_at', { ascending: true });

    if (msgRes.error) {
      console.error('[MANIFOLD BuyerEngagement] Failed to load negotiation messages', {
        code: msgRes.error.code || null,
        message: msgRes.error.message || 'unknown_error',
      });
      throw new NegotiationPersistenceError(
        isMissingTableError(msgRes.error) ? 503 : 502,
        isMissingTableError(msgRes.error) ? 'NEGOTIATION_STORAGE_UNAVAILABLE' : 'NEGOTIATION_READ_FAILED',
        'Unable to load negotiation transcript.'
      );
    }
    if (Array.isArray(msgRes.data)) {
      for (const m of msgRes.data) {
        const negId = String(m.negotiation_id);
        const list = messagesByNeg.get(negId) || [];
        list.push(mapDbMessageRowToClient(m));
        messagesByNeg.set(negId, list);
      }
    }

    const offerRes = await db
      .from('vehicle_negotiation_offers')
      .select('*')
      .in('negotiation_id', ids)
      .order('created_at', { ascending: false });

    if (offerRes.error) {
      console.error('[MANIFOLD BuyerEngagement] Failed to load negotiation offers', {
        code: offerRes.error.code || null,
        message: offerRes.error.message || 'unknown_error',
      });
      throw new NegotiationPersistenceError(
        isMissingTableError(offerRes.error) ? 503 : 502,
        isMissingTableError(offerRes.error) ? 'NEGOTIATION_STORAGE_UNAVAILABLE' : 'NEGOTIATION_READ_FAILED',
        'Unable to load negotiation offer history.'
      );
    }
    if (Array.isArray(offerRes.data)) {
      for (const o of offerRes.data) {
        const negId = String(o.negotiation_id);
        const list = offersByNeg.get(negId) || [];
        list.push(o as NegotiationOfferEntry);
        offersByNeg.set(negId, list);
      }
    }
  }

  return rows.map((row) => {
    const negId = String(row.id);
    const { session_secret_hash, ...rest } = row;
    const hydratedMessages =
      messagesByNeg.get(negId) ?? (Array.isArray(row.messages_json) ? row.messages_json : []);
    const hydratedOffers = offersByNeg.get(negId) ?? [];

    return {
      ...rest,
      ...(includeSecret && session_secret_hash ? { session_secret_hash } : {}),
      messages_json: hydratedMessages,
      offers: hydratedOffers,
    } as StoredNegotiationRecord;
  });
}

type LoadNegotiationResult =
  | { status: 'ok'; record: StoredNegotiationRecord }
  | { status: 'not_found' }
  | { status: 'db_error'; statusCode: number; code: string; message: string };

async function loadNegotiationRecord(
  db: any,
  id: string,
  includeSecret = true
): Promise<LoadNegotiationResult> {
  const selectCols = includeSecret ? NEGOTIATION_AUTH_COLUMNS : NEGOTIATION_READ_COLUMNS;
  const { data, error } = await db
    .from('vehicle_negotiations')
    .select(selectCols)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    console.error('[MANIFOLD BuyerEngagement] Failed to load vehicle_negotiations record', {
      negotiationId: id,
      code: error.code || null,
      message: error.message || 'unknown_error',
    });
    return {
      status: 'db_error',
      statusCode: isMissingTableError(error) ? 503 : 502,
      code: isMissingTableError(error) ? 'NEGOTIATION_STORAGE_UNAVAILABLE' : 'DATABASE_ERROR',
      message: isMissingTableError(error)
        ? 'Negotiation service storage is not initialized. Please try again later.'
        : 'Unable to retrieve negotiation session due to a database error.',
    };
  }

  if (!data) {
    return { status: 'not_found' };
  }

  try {
    const hydrated = await hydrateNegotiationsWithChildren(db, [data], includeSecret);
    if (!hydrated[0]) return { status: 'not_found' };
    return { status: 'ok', record: hydrated[0] };
  } catch (err: any) {
    if (err instanceof NegotiationPersistenceError) {
      return {
        status: 'db_error',
        statusCode: err.statusCode,
        code: err.code,
        message: err.message,
      };
    }
    return {
      status: 'db_error',
      statusCode: 502,
      code: 'DATABASE_ERROR',
      message: 'Unable to retrieve negotiation session details.',
    };
  }
}

// ==============================================================================
// ROUTERS
// ==============================================================================

export const carBuyerEngagementRouter = Router();

carBuyerEngagementRouter.post(
  '/:slugOrId/reveal-phone',
  optionalAuth,
  phoneRevealLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const db = requireServiceRoleClient(res, 'POST /api/cars/:slugOrId/reveal-phone');
    if (!db) return;

    const resolved = await resolveTargetCarAndDealer(db, req.params.slugOrId);
    if (resolved.status === 'db_error') {
      res.status(503).json({
        error: 'Vehicle contact service is temporarily unavailable. Please try again shortly.',
        code: 'DATABASE_ERROR',
      });
      return;
    }
    if (resolved.status === 'sold') {
      res.status(409).json({
        error: 'This vehicle has been marked as SOLD. Direct dealer contact is disabled.',
        code: 'VEHICLE_SOLD',
        isSold: true,
      });
      return;
    }
    if (resolved.status === 'not_found') {
      res.status(404).json({ error: 'Vehicle listing not found.', code: 'VEHICLE_NOT_FOUND' });
      return;
    }
    if (resolved.status === 'unpublished') {
      res.status(404).json({
        error: 'This vehicle listing is not currently published or available.',
        code: 'VEHICLE_UNAVAILABLE',
      });
      return;
    }
    if (resolved.status === 'dealer_unavailable') {
      res.status(404).json({
        error: 'Dealership contact details are unavailable for this vehicle.',
        code: 'DEALER_UNAVAILABLE',
      });
      return;
    }

    const normalized = normalizeDealerPhoneNumber(resolved.dealer.phone);
    if (!normalized) {
      res.json({
        available: false,
        dealerName: resolved.dealer.name,
        carId: resolved.car.id,
        reason:
          'No direct dealership phone number is on file for this vehicle. Please use Concierge enquiry or Bargain with AI.',
      });
      return;
    }

    const auditMeta = await recordPhoneRevealEvent(db, req, {
      carId: String(resolved.car.id),
      dealerId: resolved.dealer.id,
      channel: 'phone',
    });

    res.json({
      available: true,
      carId: resolved.car.id,
      dealerId: resolved.dealer.id,
      dealerName: resolved.dealer.name,
      phoneDisplay: normalized.display,
      e164: normalized.e164,
      telHref: normalized.telHref,
      eventKind: auditMeta.eventKind,
      deliveryStatus: auditMeta.deliveryStatus,
    });
  }
);

carBuyerEngagementRouter.post(
  '/:slugOrId/whatsapp-contact',
  optionalAuth,
  phoneRevealLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const db = requireServiceRoleClient(res, 'POST /api/cars/:slugOrId/whatsapp-contact');
    if (!db) return;

    const resolved = await resolveTargetCarAndDealer(db, req.params.slugOrId);
    if (resolved.status === 'db_error') {
      res.status(503).json({
        error: 'WhatsApp contact service is temporarily unavailable. Please try again shortly.',
        code: 'DATABASE_ERROR',
      });
      return;
    }
    if (resolved.status === 'sold') {
      res.status(409).json({
        error: 'This vehicle has been marked as SOLD. WhatsApp contact is disabled.',
        code: 'VEHICLE_SOLD',
        isSold: true,
      });
      return;
    }
    if (resolved.status === 'not_found') {
      res.status(404).json({ error: 'Vehicle listing not found.', code: 'VEHICLE_NOT_FOUND' });
      return;
    }
    if (resolved.status === 'unpublished') {
      res.status(404).json({
        error: 'This vehicle listing is not currently published or available.',
        code: 'VEHICLE_UNAVAILABLE',
      });
      return;
    }
    if (resolved.status === 'dealer_unavailable') {
      res.status(404).json({
        error: 'Dealership contact details are unavailable for this vehicle.',
        code: 'DEALER_UNAVAILABLE',
      });
      return;
    }

    const normalized = normalizeDealerPhoneNumber(resolved.dealer.phone);
    if (!normalized) {
      res.json({
        available: false,
        dealerName: resolved.dealer.name,
        carId: resolved.car.id,
        reason:
          'WhatsApp contact is unavailable because this dealership has no verified phone number on file.',
      });
      return;
    }

    const listingUrl = resolveSafeListingUrl(
      req,
      req.body?.listingUrl,
      String(resolved.car.slug || resolved.car.id)
    );
    const prefilledText = buildVehicleWhatsAppMessage({
      year: resolved.car.year,
      make: resolved.car.make,
      model: resolved.car.model,
      title: resolved.car.title,
      listingUrl,
    });
    const whatsappUrl = `https://wa.me/${normalized.whatsappDigits}?text=${encodeURIComponent(
      prefilledText
    )}`;

    const auditMeta = await recordPhoneRevealEvent(db, req, {
      carId: String(resolved.car.id),
      dealerId: resolved.dealer.id,
      channel: 'whatsapp',
    });

    res.json({
      available: true,
      carId: resolved.car.id,
      dealerId: resolved.dealer.id,
      dealerName: resolved.dealer.name,
      whatsappUrl,
      prefilledMessage: prefilledText,
      eventKind: auditMeta.eventKind,
      deliveryStatus: auditMeta.deliveryStatus,
    });
  }
);

const StartNegotiationSchema = z.object({
  carIdOrSlug: z.string().trim().min(1).max(200),
  buyerName: z.string().trim().min(2, 'Please enter your full name.').max(120),
  buyerEmail: z.string().trim().email('Please provide a valid email address.').max(160),
  buyerPhone: z.string().trim().max(40).optional().default(''),
  initialOffer: z.coerce.number().finite().positive().max(2_000_000_000).nullable().optional(),
  message: z.string().trim().max(1500).optional().default(''),
});

const SendNegotiationMessageSchema = z.object({
  sessionSecret: z.string().trim().min(16, 'Valid session verification is required.').max(128),
  message: z.string().trim().max(1500).optional().default(''),
  offerAmount: z.coerce.number().finite().positive().max(2_000_000_000).nullable().optional(),
});

const DealerDecisionSchema = z.object({
  action: z.enum(['accept', 'reject', 'counter']),
  counterAmount: z.coerce.number().finite().positive().max(2_000_000_000).optional(),
  note: z.string().trim().max(1000).optional().default(''),
});

const BUYER_INQUIRY_ALIAS_CHAINS: ReadonlyArray<ReadonlyArray<string>> = [
  ['full_name', 'customer_name', 'buyer_name', 'name'],
  ['phone_number', 'customer_phone', 'buyer_phone', 'contact_phone', 'phone'],
  ['email', 'customer_email', 'buyer_email'],
  ['notes', 'message'],
  ['car_title', 'vehicle_title'],
  ['car_id', 'vehicle_id'],
];

const BUYER_INQUIRY_FALLBACK_STRIP_ORDER = [
  'released_to_dealer_at',
  'dealer_visibility',
  'routing_mode',
  'dealer_id',
  'needs_financing',
  'needs_inspection',
  'preferred_contact',
  'location',
  'car_price',
  'car_title',
  'vehicle_title',
] as const;

function extractNotNullColumnName(err: any): string | null {
  if (!err) return null;
  const combined = `${err.message || ''} ${err.details || ''}`;
  const match = combined.match(/null value in column\s+"?([a-z0-9_]+)"?/i);
  return match?.[1] ? match[1].toLowerCase() : null;
}

async function insertBuyerInquiryWithSchemaFallback(
  db: any,
  initialPayload: Record<string, unknown>,
  context: {
    buyerName: string;
    buyerEmail: string;
    buyerPhone: string;
    notes: string;
    carTitle: string;
    askingPrice: number;
    location: string;
    nowIso: string;
  }
): Promise<{ inquiryId: string | null; error: any }> {
  const payload: Record<string, unknown> = { ...initialPayload };
  const deletedCols = new Set<string>();
  let omittedId = false;
  let lastError: any = null;

  const notNullDefaults: Record<string, unknown> = {
    full_name: context.buyerName,
    customer_name: context.buyerName,
    buyer_name: context.buyerName,
    name: context.buyerName,
    phone_number: context.buyerPhone || '08000000000',
    customer_phone: context.buyerPhone || '08000000000',
    buyer_phone: context.buyerPhone || '08000000000',
    contact_phone: context.buyerPhone || '08000000000',
    phone: context.buyerPhone || '08000000000',
    email: context.buyerEmail,
    customer_email: context.buyerEmail,
    buyer_email: context.buyerEmail,
    notes: context.notes,
    message: context.notes,
    source: 'MANIFOLD AI Bargaining',
    inquiry_type: 'ai_negotiation',
    type: 'ai_negotiation',
    status: 'new',
    preferred_contact: 'phone',
    location: context.location || 'Lagos',
    car_title: context.carTitle,
    vehicle_title: context.carTitle,
    car_price: context.askingPrice,
    needs_financing: false,
    needs_inspection: true,
    routing_mode: 'dealer_direct',
    dealer_visibility: 'released',
    released_to_dealer_at: context.nowIso,
    created_at: context.nowIso,
    updated_at: context.nowIso,
  };

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const query = db.from('buyer_inquiries').insert(payload);
    const res = omittedId ? await query.select('id').maybeSingle() : await query;

    if (!res.error) {
      const insertedId =
        omittedId && res.data?.id !== undefined && res.data?.id !== null
          ? String(res.data.id)
          : payload.id !== undefined && payload.id !== null
          ? String(payload.id)
          : null;
      return { inquiryId: insertedId, error: null };
    }

    lastError = res.error;
    const code = String(res.error.code || '').toUpperCase();
    const errText = `${res.error.message || ''} ${res.error.details || ''} ${res.error.hint || ''}`.toLowerCase();

    if (isMissingColumnError(res.error)) {
      const missingCol = extractMissingColumnName(res.error);
      if (missingCol) {
        deletedCols.add(missingCol);
        const chain = BUYER_INQUIRY_ALIAS_CHAINS.find((c) => c.includes(missingCol));
        if (chain && missingCol in payload) {
          const val = payload[missingCol];
          delete payload[missingCol];
          const nextAlias = chain.find((c) => !deletedCols.has(c) && !(c in payload));
          if (nextAlias) {
            payload[nextAlias] = val;
          }
          continue;
        }
        if (missingCol in payload && missingCol !== 'id') {
          delete payload[missingCol];
          continue;
        }
      }

      let strippedFallback = false;
      for (const candidate of BUYER_INQUIRY_FALLBACK_STRIP_ORDER) {
        if (candidate in payload) {
          deletedCols.add(candidate);
          delete payload[candidate];
          strippedFallback = true;
          break;
        }
      }
      if (strippedFallback) continue;
      return { inquiryId: null, error: res.error };
    }

    if (code === '23502') {
      const nnCol = extractNotNullColumnName(res.error);
      if (nnCol && !deletedCols.has(nnCol) && nnCol in notNullDefaults) {
        const currentVal = payload[nnCol];
        if (currentVal === undefined || currentVal === null || currentVal === '') {
          payload[nnCol] = notNullDefaults[nnCol];
          continue;
        }
      }
      return { inquiryId: null, error: res.error };
    }

    if (code === '22P02') {
      if (
        !omittedId &&
        'id' in payload &&
        (errText.includes('uuid') || errText.includes('bigint') || errText.includes('integer'))
      ) {
        delete payload.id;
        omittedId = true;
        continue;
      }
      if ('car_price' in payload && errText.includes('car_price')) {
        delete payload.car_price;
        continue;
      }
      if ('dealer_id' in payload && errText.includes('dealer_id')) {
        delete payload.dealer_id;
        continue;
      }
      if ('car_id' in payload && errText.includes('car_id')) {
        delete payload.car_id;
        continue;
      }
      return { inquiryId: null, error: res.error };
    }

    if (code === '23503') {
      if ('dealer_id' in payload && errText.includes('dealer_id')) {
        delete payload.dealer_id;
        continue;
      }
      return { inquiryId: null, error: res.error };
    }

    if (code === '23514') {
      if (errText.includes('routing_mode')) {
        if (payload.routing_mode === 'ai_negotiation') {
          payload.routing_mode = 'dealer_direct';
          continue;
        }
        if ('routing_mode' in payload) {
          delete payload.routing_mode;
          continue;
        }
      }
      if (errText.includes('dealer_visibility') && 'dealer_visibility' in payload) {
        delete payload.dealer_visibility;
        continue;
      }
      if (errText.includes('status')) {
        if (payload.status === 'negotiating') {
          payload.status = 'new';
          continue;
        }
        if (payload.status === 'new') {
          payload.status = 'pending';
          continue;
        }
        if ('status' in payload) {
          delete payload.status;
          continue;
        }
      }
      if (errText.includes('preferred_contact')) {
        if (payload.preferred_contact === 'email') {
          payload.preferred_contact = 'whatsapp';
          continue;
        }
        if (payload.preferred_contact === 'whatsapp') {
          payload.preferred_contact = 'phone';
          continue;
        }
        if ('preferred_contact' in payload) {
          delete payload.preferred_contact;
          continue;
        }
      }
      if (errText.includes('phone')) {
        let updatedPhone = false;
        for (const pCol of ['phone_number', 'customer_phone', 'buyer_phone', 'contact_phone', 'phone']) {
          if (pCol in payload && payload[pCol] === '') {
            payload[pCol] = '08000000000';
            updatedPhone = true;
          }
        }
        if (updatedPhone) continue;
      }

      // Generic step-down when constraint name doesn't include column name
      if (payload.routing_mode === 'ai_negotiation') {
        payload.routing_mode = 'dealer_direct';
        continue;
      }
      if ('routing_mode' in payload) {
        delete payload.routing_mode;
        continue;
      }
      if (payload.status === 'negotiating') {
        payload.status = 'new';
        continue;
      }
      if (payload.preferred_contact === 'email') {
        payload.preferred_contact = 'phone';
        continue;
      }
      let filledEmptyPhone = false;
      for (const pCol of ['phone_number', 'customer_phone', 'buyer_phone', 'contact_phone', 'phone']) {
        if (pCol in payload && payload[pCol] === '') {
          payload[pCol] = '08000000000';
          filledEmptyPhone = true;
        }
      }
      if (filledEmptyPhone) continue;
      if ('dealer_visibility' in payload) {
        delete payload.dealer_visibility;
        continue;
      }
      return { inquiryId: null, error: res.error };
    }

    return { inquiryId: null, error: res.error };
  }

  return { inquiryId: null, error: lastError };
}

export const negotiationsRouter = Router();

negotiationsRouter.post(
  '/start',
  optionalAuth,
  negotiationSessionLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = StartNegotiationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid negotiation details.' });
      return;
    }

    const db = requireServiceRoleClient(res, 'POST /api/negotiations/start');
    if (!db) return;

    const resolved = await resolveTargetCarAndDealer(db, parsed.data.carIdOrSlug);
    if (resolved.status === 'db_error') {
      res.status(503).json({
        error: 'Negotiation service is temporarily unavailable. Please try again shortly.',
        code: 'DATABASE_ERROR',
      });
      return;
    }
    if (resolved.status === 'sold') {
      res.status(409).json({
        error: 'This vehicle has been marked as SOLD and is no longer open for negotiation.',
        code: 'VEHICLE_SOLD',
        isSold: true,
      });
      return;
    }
    if (resolved.status === 'not_found') {
      res.status(404).json({ error: 'Vehicle listing not found.', code: 'VEHICLE_NOT_FOUND' });
      return;
    }
    if (resolved.status === 'unpublished') {
      res.status(404).json({
        error: 'This vehicle listing is not currently open for negotiation.',
        code: 'VEHICLE_UNAVAILABLE',
      });
      return;
    }
    if (resolved.status === 'dealer_unavailable') {
      res.status(404).json({
        error: 'Dealership details are unavailable for this vehicle.',
        code: 'DEALER_UNAVAILABLE',
      });
      return;
    }

    const car = resolved.car;
    const dealerId = resolved.dealer.id;
    const askingPrice = Math.round(Number(car.price) || 0);
    const detectedOffer =
      parsed.data.initialOffer ?? parseOfferAmountFromText(parsed.data.message);

    const nowIso = new Date().toISOString();
    const initialInquiryUuid = crypto.randomUUID();
    const negotiationId = crypto.randomUUID();
    const sessionSecret = crypto.randomBytes(24).toString('hex');
    const sessionSecretHash = hashSessionSecret(sessionSecret);

    const initialNotes = detectedOffer
      ? `AI Bargaining Lead · Initial offer: ${formatNaira(detectedOffer)}${
          parsed.data.message ? ` · "${parsed.data.message}"` : ''
        }`
      : `AI Bargaining Lead started${parsed.data.message ? ` · "${parsed.data.message}"` : ''}`;

    const carDisplayTitle =
      car.title ||
      [car.year, car.make, car.model].filter(Boolean).join(' ') ||
      'Verified Vehicle';

    const inquiryInsert: Record<string, unknown> = {
      id: initialInquiryUuid,
      car_id: car.id,
      car_title: carDisplayTitle,
      car_price: askingPrice,
      dealer_id: dealerId,
      full_name: parsed.data.buyerName,
      phone_number: parsed.data.buyerPhone || '',
      email: parsed.data.buyerEmail,
      location: car.location || 'Lagos',
      preferred_contact: 'email',
      needs_financing: false,
      needs_inspection: true,
      notes: initialNotes,
      status: 'negotiating',
      routing_mode: 'ai_negotiation',
      dealer_visibility: 'released',
      released_to_dealer_at: nowIso,
    };

    const { inquiryId: registeredInquiryId, error: inqErr } =
      await insertBuyerInquiryWithSchemaFallback(db, inquiryInsert, {
        buyerName: parsed.data.buyerName,
        buyerEmail: parsed.data.buyerEmail,
        buyerPhone: parsed.data.buyerPhone || '',
        notes: initialNotes,
        carTitle: carDisplayTitle,
        askingPrice,
        location: car.location || 'Lagos',
        nowIso,
      });

    if (inqErr || !registeredInquiryId) {
      console.error(
        `[MANIFOLD BuyerEngagement] Failed to register buyer_inquiries row (code=${inqErr?.code || 'unknown'}): ${inqErr?.message || 'unknown_error'}`,
        {
          carId: car.id,
          dealerId,
        }
      );
      res.status(isMissingTableError(inqErr) ? 503 : 502).json({
        error: 'Unable to register buyer inquiry right now. Please try again shortly.',
        code: isMissingTableError(inqErr) ? 'DATABASE_STORAGE_UNAVAILABLE' : 'INQUIRY_CREATE_FAILED',
      });
      return;
    }
    const inquiryId = registeredInquiryId;

    const posture = evaluateOfferPosture({
      askingPrice,
      minimumPrice: car.minimum_price ?? null,
      offerAmount: detectedOffer ?? null,
    });

    const buyerMessageId = parsed.data.message || detectedOffer ? crypto.randomUUID() : null;
    const initialMessages: Array<{
      id: string;
      sender: 'buyer' | 'ai';
      senderUserId?: string | null;
      text: string;
      offerAmount?: number | null;
      createdAt: string;
    }> = [];

    if (buyerMessageId) {
      initialMessages.push({
        id: buyerMessageId,
        sender: 'buyer',
        senderUserId: req.auth?.user?.id || null,
        text:
          parsed.data.message ||
          `I would like to make an offer of ${formatNaira(detectedOffer || 0)} for this vehicle.`,
        offerAmount: detectedOffer ?? null,
        createdAt: nowIso,
      });
    }

    const aiTurn = await generateAiNegotiationTurn({
      car,
      dealerName: resolved.dealer.name,
      buyerName: parsed.data.buyerName,
      buyerMessage:
        parsed.data.message ||
        (detectedOffer
          ? `Opening offer of ${formatNaira(detectedOffer)}`
          : 'Started vehicle price negotiation session'),
      offerAmount: detectedOffer ?? null,
      posture,
      history: initialMessages,
      db,
      userId: req.auth?.user?.id || null,
    });

    const aiCreatedAt = new Date().toISOString();
    initialMessages.push({
      id: crypto.randomUUID(),
      sender: 'ai',
      senderUserId: null,
      text: aiTurn.reply,
      createdAt: aiCreatedAt,
    });

    const record: StoredNegotiationRecord = {
      id: negotiationId,
      car_id: String(car.id),
      car_title: String(carDisplayTitle),
      dealer_id: dealerId,
      inquiry_id: inquiryId,
      buyer_name: parsed.data.buyerName,
      buyer_email: parsed.data.buyerEmail,
      buyer_phone: parsed.data.buyerPhone || '',
      asking_price: askingPrice,
      latest_offer_amount: detectedOffer ?? null,
      dealer_counter_amount: null,
      agreed_price: null,
      status: detectedOffer ? 'offer_pending' : 'active',
      session_secret_hash: sessionSecretHash,
      ai_summary: aiTurn.summary,
      dealer_decision_note: null,
      decided_by_user_id: null,
      decided_at: null,
      messages_json: initialMessages.map(({ senderUserId: _u, ...msg }) => msg),
      created_at: nowIso,
      updated_at: aiCreatedAt,
    };

    try {
      await createNegotiationWithChildren(db, {
        record,
        initialMessages,
        initialOffer: detectedOffer
          ? {
              amount: detectedOffer,
              sourceMessageId: buyerMessageId,
              actorUserId: req.auth?.user?.id || null,
              createdAt: nowIso,
            }
          : null,
      });
    } catch (saveErr: any) {
      try {
        await db.from('buyer_inquiries').delete().eq('id', inquiryId);
      } catch {
        // Best-effort cleanup so failed negotiations do not leave orphaned leads
      }
      const statusCode =
        saveErr instanceof NegotiationPersistenceError ? saveErr.statusCode : 502;
      const errCode =
        saveErr instanceof NegotiationPersistenceError ? saveErr.code : 'NEGOTIATION_CREATE_FAILED';
      res.status(statusCode).json({
        error: saveErr?.message || 'Unable to store negotiation session.',
        code: errCode,
      });
      return;
    }

    res.status(201).json({
      sessionSecret,
      negotiation: sanitizeNegotiationForBuyer(record, {
        title: String(car.title || ''),
        slug: String(car.slug || ''),
      }),
    });
  }
);

negotiationsRouter.post(
  '/:id/message',
  optionalAuth,
  offerSubmissionLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const negotiationId = String(req.params.id || '').trim();
    const parsed = SendNegotiationMessageSchema.safeParse(req.body);
    if (!negotiationId || !parsed.success) {
      res.status(400).json({ error: parsed.error?.issues[0]?.message || 'Invalid negotiation message.' });
      return;
    }

    if (!parsed.data.message.trim() && !parsed.data.offerAmount) {
      res.status(400).json({ error: 'Enter a message or offer amount to continue.' });
      return;
    }

    const db = requireServiceRoleClient(res, 'POST /api/negotiations/:id/message');
    if (!db) return;

    const loadRes = await loadNegotiationRecord(db, negotiationId, true);
    if (loadRes.status === 'db_error') {
      res.status(loadRes.statusCode).json({ error: loadRes.message, code: loadRes.code });
      return;
    }
    if (loadRes.status === 'not_found') {
      res.status(404).json({ error: 'Negotiation session not found.', code: 'NEGOTIATION_NOT_FOUND' });
      return;
    }
    const record = loadRes.record;

    if (!verifySessionSecret(parsed.data.sessionSecret, record.session_secret_hash || '')) {
      res.status(403).json({ error: 'Unauthorized negotiation session token.' });
      return;
    }

    if (record.status === 'accepted' || record.status === 'rejected' || record.status === 'closed') {
      res.status(409).json({
        error: `This negotiation has already been marked as ${record.status}.`,
        code: 'NEGOTIATION_FINALIZED',
      });
      return;
    }

    const resolved = await resolveTargetCarAndDealer(db, record.car_id);
    if (resolved.status === 'db_error') {
      res.status(503).json({
        error: 'Vehicle verification is temporarily unavailable. Please try again shortly.',
        code: 'DATABASE_ERROR',
      });
      return;
    }
    if (resolved.status === 'sold') {
      res.status(409).json({
        error: 'This vehicle has been marked as SOLD and is no longer open for negotiation.',
        code: 'VEHICLE_SOLD',
        isSold: true,
      });
      return;
    }
    if (resolved.status === 'not_found' || resolved.status === 'unpublished' || resolved.status === 'dealer_unavailable') {
      res.status(404).json({
        error: 'Target vehicle is no longer available.',
        code:
          resolved.status === 'not_found'
            ? 'VEHICLE_NOT_FOUND'
            : resolved.status === 'dealer_unavailable'
            ? 'DEALER_UNAVAILABLE'
            : 'VEHICLE_UNAVAILABLE',
      });
      return;
    }

    const car = resolved.car;
    if (String(car.dealer_id) !== String(record.dealer_id)) {
      res.status(409).json({ error: 'Vehicle dealership assignment mismatch.' });
      return;
    }

    const offerAmount =
      parsed.data.offerAmount ?? parseOfferAmountFromText(parsed.data.message) ?? null;

    const posture = evaluateOfferPosture({
      askingPrice: Number(car.price) || record.asking_price,
      minimumPrice: car.minimum_price ?? null,
      offerAmount,
    });

    const buyerTurnText =
      parsed.data.message.trim() ||
      (offerAmount ? `I am offering ${formatNaira(offerAmount)} for this vehicle.` : '');

    const nowIso = new Date().toISOString();
    const buyerMsgId = crypto.randomUUID();
    const newBuyerMsg = {
      id: buyerMsgId,
      sender: 'buyer' as const,
      senderUserId: req.auth?.user?.id || null,
      text: buyerTurnText,
      offerAmount,
      createdAt: nowIso,
    };

    const historyWithBuyer: NegotiationMessage[] = [
      ...record.messages_json,
      {
        id: buyerMsgId,
        sender: 'buyer',
        text: buyerTurnText,
        offerAmount,
        createdAt: nowIso,
      },
    ];

    const aiTurn = await generateAiNegotiationTurn({
      car,
      dealerName: resolved.dealer.name,
      buyerName: record.buyer_name,
      buyerMessage: buyerTurnText,
      offerAmount,
      posture,
      history: historyWithBuyer,
      db,
      userId: req.auth?.user?.id || null,
    });

    const aiCreatedAt = new Date().toISOString();
    const aiMsgId = crypto.randomUUID();
    const newAiMsg = {
      id: aiMsgId,
      sender: 'ai' as const,
      senderUserId: null,
      text: aiTurn.reply,
      createdAt: aiCreatedAt,
    };

    const updatedMessages: NegotiationMessage[] = [
      ...historyWithBuyer,
      {
        id: aiMsgId,
        sender: 'ai',
        text: aiTurn.reply,
        createdAt: aiCreatedAt,
      },
    ];

    const updatedRecord: StoredNegotiationRecord = {
      ...record,
      latest_offer_amount: offerAmount ?? record.latest_offer_amount,
      status: offerAmount ? 'offer_pending' : record.status === 'countered' ? 'active' : record.status,
      ai_summary: aiTurn.summary,
      messages_json: updatedMessages,
      updated_at: aiCreatedAt,
    };

    try {
      await appendNegotiationTurnWithChildren(db, {
        updatedRecord,
        newMessages: [newBuyerMsg, newAiMsg],
        newOffer: offerAmount
          ? {
              actorType: 'buyer',
              actorUserId: req.auth?.user?.id || null,
              offerType: 'buyer_offer',
              amount: offerAmount,
              status: 'pending',
              sourceMessageId: buyerMsgId,
              createdAt: nowIso,
            }
          : null,
      });
    } catch (saveErr: any) {
      res.status(502).json({ error: saveErr?.message || 'Unable to update negotiation session.' });
      return;
    }

    if (record.inquiry_id && offerAmount) {
      await db
        .from('buyer_inquiries')
        .update({
          notes: `AI Bargaining · Latest buyer offer: ${formatNaira(offerAmount)} · ${aiTurn.summary}`,
          status: 'negotiating',
        })
        .eq('id', record.inquiry_id);
    }

    res.json({
      negotiation: sanitizeNegotiationForBuyer(updatedRecord, {
        title: String(car.title || ''),
        slug: String(car.slug || ''),
      }),
      reply: aiTurn.reply,
    });
  }
);

// ==============================================================================
// DEALER & ADMIN NEGOTIATION MANAGEMENT ROUTERS
// ==============================================================================

export const dealerNegotiationsRouter = Router();

dealerNegotiationsRouter.get(
  '/',
  requireApprovedDealer,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const dealerId = req.auth?.dealerId;
    if (!dealerId) {
      res.status(403).json({ error: 'Approved dealership authorization required.' });
      return;
    }
    const db = requireServiceRoleClient(res, 'GET /api/dealer/negotiations');
    if (!db) return;

    const { data, error } = await db
      .from('vehicle_negotiations')
      .select(NEGOTIATION_READ_COLUMNS)
      .eq('dealer_id', dealerId)
      .order('updated_at', { ascending: false });

    if (error) {
      console.error('[MANIFOLD BuyerEngagement] Dealer negotiations list failed', {
        dealerId,
        code: error.code || null,
        message: error.message || 'unknown_error',
      });
      res.status(isMissingTableError(error) ? 503 : 502).json({
        error: isMissingTableError(error)
          ? 'Negotiation storage service is unavailable.'
          : 'Unable to load negotiations.',
        code: isMissingTableError(error) ? 'NEGOTIATION_STORAGE_UNAVAILABLE' : 'DATABASE_ERROR',
      });
      return;
    }

    let rows: StoredNegotiationRecord[] = [];
    try {
      rows = await hydrateNegotiationsWithChildren(db, Array.isArray(data) ? data : [], false);
    } catch (err: any) {
      const statusCode = err instanceof NegotiationPersistenceError ? err.statusCode : 502;
      res.status(statusCode).json({ error: err?.message || 'Unable to load negotiation details.' });
      return;
    }

    const carIds = Array.from(new Set(rows.map((r) => String(r.car_id)).filter(Boolean)));
    const carMap = new Map<string, any>();
    if (carIds.length > 0) {
      const carRes = await db
        .from('cars')
        .select('id, title, slug, price, minimum_price, status, dealer_id')
        .in('id', carIds)
        .eq('dealer_id', dealerId);
      let carRows: any[] = Array.isArray(carRes.data) ? carRes.data : [];
      if (carRes.error && isMissingColumnError(carRes.error)) {
        const fallbackCarRes = await db
          .from('cars')
          .select('id, title, slug, price, status, dealer_id')
          .in('id', carIds)
          .eq('dealer_id', dealerId);
        carRows = Array.isArray(fallbackCarRes.data) ? fallbackCarRes.data : [];
      }
      for (const c of carRows) {
        carMap.set(String(c.id), c);
      }
    }

    res.json({
      negotiations: rows.map((row) => {
        const car = carMap.get(String(row.car_id));
        const { session_secret_hash: _ssh, ...safe } = row;
        return {
          ...safe,
          car_title: car?.title || row.car_title || 'Dealership Vehicle',
          car_slug: car?.slug || '',
          car_status: car?.status || 'PUBLISHED',
          minimum_price: car?.minimum_price ?? null,
        };
      }),
    });
  }
);

dealerNegotiationsRouter.patch(
  '/:id/decision',
  requireApprovedDealer,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const negotiationId = String(req.params.id || '').trim();
    const dealerId = req.auth?.dealerId;
    const userId = req.auth?.user?.id;
    if (!dealerId || !userId) {
      res.status(403).json({ error: 'Approved dealership authorization required.' });
      return;
    }
    const db = requireServiceRoleClient(res, 'PATCH /api/dealer/negotiations/:id/decision');
    if (!db) return;

    const parsed = DealerDecisionSchema.safeParse(req.body);
    if (!negotiationId || !parsed.success) {
      res.status(400).json({ error: parsed.error?.issues[0]?.message || 'Invalid dealer decision.' });
      return;
    }

    if (parsed.data.action === 'counter' && (!parsed.data.counterAmount || parsed.data.counterAmount <= 0)) {
      res.status(400).json({ error: 'A valid positive counter-offer amount (NGN) is required.' });
      return;
    }

    const existingRes = await loadNegotiationRecord(db, negotiationId, false);
    if (existingRes.status === 'db_error') {
      res.status(existingRes.statusCode).json({ error: existingRes.message, code: existingRes.code });
      return;
    }
    if (existingRes.status === 'not_found') {
      res.status(404).json({ error: 'Negotiation session not found.' });
      return;
    }
    const existing = existingRes.record;
    if (String(existing.dealer_id) !== String(dealerId)) {
      res.status(403).json({ error: 'Unauthorized: Negotiation belongs to another dealership.' });
      return;
    }
    if (existing.status === 'accepted' || existing.status === 'rejected' || existing.status === 'closed') {
      res.status(409).json({
        error: `Negotiation is already ${existing.status} and cannot be modified.`,
        code: 'NEGOTIATION_FINALIZED',
      });
      return;
    }

    const { data: carRow, error: carErr } = await db
      .from('cars')
      .select('id, dealer_id, status')
      .eq('id', existing.car_id)
      .maybeSingle();

    if (carErr || !carRow) {
      res.status(404).json({ error: 'Associated vehicle not found.' });
      return;
    }
    if (String(carRow.dealer_id) !== String(dealerId)) {
      res.status(403).json({ error: 'Unauthorized: Target vehicle belongs to another dealership.' });
      return;
    }
    if (String(carRow.status || '').toUpperCase() === 'SOLD') {
      res.status(409).json({
        error: 'Vehicle is already marked as SOLD; negotiation decisions are locked.',
        code: 'VEHICLE_SOLD',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    let nextStatus: StoredNegotiationRecord['status'] = existing.status;
    let agreedPrice = existing.agreed_price;
    let dealerCounter = existing.dealer_counter_amount;
    let decisionText = '';
    let nextInquiryStatus: string = 'negotiating';
    let offerType: 'dealer_counter' | 'dealer_accept' | 'dealer_reject';
    let offerStatus: 'countered' | 'accepted' | 'rejected';
    let offerAmount: number | null;

    if (parsed.data.action === 'accept') {
      nextStatus = 'accepted';
      agreedPrice = existing.latest_offer_amount ?? existing.dealer_counter_amount ?? existing.asking_price;
      decisionText = `Dealer accepted offer at ${formatNaira(agreedPrice)}.${
        parsed.data.note ? ` Note: ${parsed.data.note}` : ''
      }`;
      nextInquiryStatus = 'won';
      offerType = 'dealer_accept';
      offerStatus = 'accepted';
      offerAmount = agreedPrice;
    } else if (parsed.data.action === 'reject') {
      nextStatus = 'rejected';
      decisionText = `Dealer declined the current offer.${
        parsed.data.note ? ` Note: ${parsed.data.note}` : ''
      }`;
      nextInquiryStatus = 'closed';
      offerType = 'dealer_reject';
      offerStatus = 'rejected';
      offerAmount = existing.latest_offer_amount ?? null;
    } else {
      nextStatus = 'countered';
      dealerCounter = parsed.data.counterAmount ?? existing.asking_price;
      decisionText = `Dealer issued a counter-offer of ${formatNaira(dealerCounter)}.${
        parsed.data.note ? ` Note: ${parsed.data.note}` : ''
      }`;
      nextInquiryStatus = 'negotiating';
      offerType = 'dealer_counter';
      offerStatus = 'countered';
      offerAmount = dealerCounter;
    }

    const dealerMsgId = crypto.randomUUID();
    const dealerMsg = {
      id: dealerMsgId,
      sender: 'dealer' as const,
      senderUserId: userId,
      text: decisionText,
      offerAmount: parsed.data.action === 'counter' ? dealerCounter : agreedPrice,
      createdAt: nowIso,
    };

    const updatedMessages: NegotiationMessage[] = [
      ...existing.messages_json,
      {
        id: dealerMsgId,
        sender: 'dealer',
        text: decisionText,
        offerAmount: dealerMsg.offerAmount,
        createdAt: nowIso,
      },
    ];

    const updated: StoredNegotiationRecord = {
      ...existing,
      status: nextStatus,
      dealer_counter_amount: dealerCounter,
      agreed_price: agreedPrice,
      dealer_decision_note: parsed.data.note || decisionText,
      decided_by_user_id: userId,
      decided_at: nowIso,
      messages_json: updatedMessages,
      updated_at: nowIso,
    };

    try {
      await appendNegotiationTurnWithChildren(db, {
        updatedRecord: updated,
        newMessages: [dealerMsg],
        newOffer: {
          actorType: 'dealer',
          actorUserId: userId,
          offerType,
          amount: offerAmount,
          status: offerStatus,
          sourceMessageId: dealerMsgId,
          note: parsed.data.note || null,
          createdAt: nowIso,
        },
      });
    } catch (saveErr: any) {
      res.status(502).json({ error: saveErr?.message || 'Unable to persist dealer decision.' });
      return;
    }

    if (existing.inquiry_id) {
      await db
        .from('buyer_inquiries')
        .update({
          status: nextInquiryStatus,
          notes: decisionText,
        })
        .eq('id', existing.inquiry_id);
    }

    const { session_secret_hash: _ssh, ...safe } = updated;
    res.json({ negotiation: safe });
  }
);

export const adminNegotiationsRouter = Router();

adminNegotiationsRouter.get(
  '/',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const db = requireServiceRoleClient(res, 'GET /api/admin/negotiations');
    if (!db) return;

    const { data, error } = await db
      .from('vehicle_negotiations')
      .select(NEGOTIATION_READ_COLUMNS)
      .order('updated_at', { ascending: false });

    if (error) {
      console.error('[MANIFOLD BuyerEngagement] Admin negotiations list failed', {
        code: error.code || null,
        message: error.message || 'unknown_error',
      });
      res.status(isMissingTableError(error) ? 503 : 502).json({
        error: isMissingTableError(error)
          ? 'Negotiation storage service is unavailable.'
          : 'Unable to load negotiations.',
        code: isMissingTableError(error) ? 'NEGOTIATION_STORAGE_UNAVAILABLE' : 'DATABASE_ERROR',
      });
      return;
    }

    let rows: StoredNegotiationRecord[] = [];
    try {
      rows = await hydrateNegotiationsWithChildren(db, Array.isArray(data) ? data : [], false);
    } catch (err: any) {
      const statusCode = err instanceof NegotiationPersistenceError ? err.statusCode : 502;
      res.status(statusCode).json({ error: err?.message || 'Unable to load negotiation details.' });
      return;
    }

    const carIds = Array.from(new Set(rows.map((r) => String(r.car_id)).filter(Boolean)));
    const dealerIds = Array.from(new Set(rows.map((r) => String(r.dealer_id)).filter(Boolean)));

    let carRows: any[] = [];
    if (carIds.length > 0) {
      const carsRes = await db
        .from('cars')
        .select('id, title, slug, price, minimum_price, status')
        .in('id', carIds);
      if (carsRes.error && isMissingColumnError(carsRes.error)) {
        const fallbackCarsRes = await db.from('cars').select('id, title, slug, price, status').in('id', carIds);
        carRows = Array.isArray(fallbackCarsRes.data) ? fallbackCarsRes.data : [];
      } else if (Array.isArray(carsRes.data)) {
        carRows = carsRes.data;
      }
    }

    let dealerRows: any[] = [];
    if (dealerIds.length > 0) {
      let lastDealerErr: any = null;
      for (const dealerCols of ADMIN_DEALER_SELECT_CANDIDATES) {
        const resAttempt = await db.from('dealers').select(dealerCols).in('id', dealerIds);
        if (!resAttempt.error) {
          dealerRows = Array.isArray(resAttempt.data) ? resAttempt.data : [];
          lastDealerErr = null;
          break;
        }
        lastDealerErr = resAttempt.error;
        if (!isMissingColumnError(resAttempt.error)) {
          break;
        }
      }
      if (lastDealerErr) {
        console.warn('[MANIFOLD BuyerEngagement] Admin negotiations dealer lookup error', {
          code: lastDealerErr.code || null,
          message: lastDealerErr.message || 'unknown_error',
        });
      }
    }

    const carMap = new Map<string, any>();
    for (const c of carRows) {
      carMap.set(String(c.id), c);
    }

    const dealerMap = new Map<string, any>();
    for (const d of dealerRows) {
      dealerMap.set(String(d.id), d);
    }

    res.json({
      negotiations: rows.map((row) => {
        const car = carMap.get(String(row.car_id));
        const dealer = dealerMap.get(String(row.dealer_id));
        const { session_secret_hash: _ssh, ...safe } = row;
        return {
          ...safe,
          car_title: car?.title || row.car_title || 'Vehicle',
          car_slug: car?.slug || '',
          car_status: car?.status || 'PUBLISHED',
          minimum_price: car?.minimum_price ?? null,
          dealer_name: dealer?.name || dealer?.business_name || 'Dealership',
          dealer_location: [dealer?.city, dealer?.state].filter(Boolean).join(', '),
        };
      }),
    });
  }
);
