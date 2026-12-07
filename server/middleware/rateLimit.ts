import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getSupabaseAdminClient } from '../lib/supabaseServer.js';
import type { AuthenticatedRequest } from './auth.js';

/**
 * Distributed-ready fixed-window rate limiter for Express + Vercel serverless.
 * - Derives client IP strictly from Express `req.ip` (governed by `trust proxy = 1`),
 *   never trusting raw client-controlled `x-forwarded-for` prefixes.
 * - Uses PostgreSQL `consume_rate_limit` RPC via `service_role` for cross-instance
 *   consistency across Vercel Lambda containers.
 * - Sensitive / auth / monetization limiters set `failClosed: true`, returning 503
 *   when the distributed store is unavailable rather than weakening limits in memory.
 * - Non-sensitive public browsing/search limiters may use bounded in-memory fallback
 *   when DB/RPC is unavailable.
 * - Never trusts caller-supplied unsigned session tokens: `session_or_ip` requires
 *   an HMAC-SHA256 server-signed token and always enforces the IP bucket in parallel.
 */

export type RateLimitKeyMode = 'user_or_ip' | 'ip' | 'session_or_ip';

interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyMode?: RateLimitKeyMode;
  failClosed?: boolean;
  message?: string;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

interface RateLimitOutcome {
  allowed: boolean;
  count: number;
  remaining: number;
  resetAtEpochSec: number;
  retryAfterSeconds: number;
}

const MAX_TRACKED_KEYS = 5000;
const EPHEMERAL_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');
let dbRateLimitUnavailableUntil = 0;

function getSessionSigningSecret(): string {
  const configured = String(process.env.RATE_LIMIT_SIGNING_SECRET || '').trim();
  return configured || EPHEMERAL_SIGNING_SECRET;
}

export function createSignedRateLimitSessionToken(sessionId: string): string {
  const cleanId = String(sessionId || '').trim();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(cleanId)) {
    throw new Error('Invalid session identifier for rate-limit token signing.');
  }
  const sig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(cleanId)
    .digest('base64url');
  return `${cleanId}.${sig}`;
}

export function verifySignedRateLimitSessionToken(rawToken: unknown): string | null {
  if (typeof rawToken !== 'string') return null;
  const trimmed = rawToken.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1) return null;

  const sessionId = trimmed.slice(0, dotIdx);
  const providedSig = trimmed.slice(dotIdx + 1);
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(sessionId)) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(sessionId)
    .digest('base64url');

  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const providedBuf = Buffer.from(providedSig, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return null;
  if (!crypto.timingSafeEqual(expectedBuf, providedBuf)) return null;

  return sessionId;
}

export function resetRateLimitDbBackoff(): void {
  dbRateLimitUnavailableUntil = 0;
}

export function normalizeClientIp(rawIp?: string | null): string {
  const value = String(rawIp || '').trim();
  if (!value) return 'unknown';
  if (value.startsWith('::ffff:')) {
    return value.slice(7);
  }
  if (value === '::1') {
    return '127.0.0.1';
  }
  return value;
}

export function getClientIp(req: Request): string {
  // Rely exclusively on Express req.ip (with app.set('trust proxy', 1)) or remoteAddress.
  // Never trust raw req.headers['x-forwarded-for'] directly to prevent header spoofing.
  return normalizeClientIp(req.ip || req.socket?.remoteAddress || 'unknown');
}

function resolveRateLimitBuckets(
  req: AuthenticatedRequest,
  keyMode: RateLimitKeyMode
): string[] {
  const ip = getClientIp(req);

  if (keyMode === 'ip') {
    return [`ip:${ip}`];
  }

  if (keyMode === 'session_or_ip') {
    if (req.auth?.user?.id) {
      return [`user:${req.auth.user.id}`];
    }

    const headerSession =
      typeof req.headers['x-manifold-session'] === 'string'
        ? req.headers['x-manifold-session']
        : undefined;
    const bodySession =
      typeof (req.body as any)?.sessionToken === 'string'
        ? String((req.body as any).sessionToken)
        : undefined;

    const verifiedSessionId = verifySignedRateLimitSessionToken(headerSession || bodySession);
    if (verifiedSessionId) {
      // Enforce both verified session bucket (across IPs) AND IP bucket (prevents session rotation from one IP)
      return [`sess:${verifiedSessionId}`, `ip:${ip}`];
    }
    // Unsigned or forged client-supplied session tokens are ignored; share the IP bucket
    return [`ip:${ip}`];
  }

  return req.auth?.user?.id ? [`user:${req.auth.user.id}`] : [`ip:${ip}`];
}

export function createRateLimiter(options: RateLimitOptions) {
  const store = new Map<string, BucketEntry>();
  const keyMode: RateLimitKeyMode = options.keyMode || 'user_or_ip';
  const failClosed = Boolean(options.failClosed);

  const pruneExpired = (now: number) => {
    if (store.size < MAX_TRACKED_KEYS) return;
    for (const [k, entry] of store.entries()) {
      if (entry.resetAt <= now) {
        store.delete(k);
      }
    }
    if (store.size >= MAX_TRACKED_KEYS) {
      const oldestKey = store.keys().next().value;
      if (oldestKey) store.delete(oldestKey);
    }
  };

  const consumeInMemory = (bucketKey: string, now: number): RateLimitOutcome => {
    pruneExpired(now);
    let entry = store.get(bucketKey);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + options.windowMs };
      store.set(bucketKey, entry);
    }
    entry.count += 1;
    const remaining = Math.max(0, options.maxRequests - entry.count);
    const resetSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    return {
      allowed: entry.count <= options.maxRequests,
      count: entry.count,
      remaining,
      resetAtEpochSec: Math.ceil(entry.resetAt / 1000),
      retryAfterSeconds: resetSeconds,
    };
  };

  const consumeViaDatabase = async (
    bucketKey: string,
    now: number
  ): Promise<RateLimitOutcome | null> => {
    if (Date.now() < dbRateLimitUnavailableUntil) {
      return null;
    }
    const adminClient = getSupabaseAdminClient();
    if (!adminClient) {
      return null;
    }

    try {
      const { data, error } = await adminClient.rpc('consume_rate_limit', {
        p_bucket_key: bucketKey,
        p_window_ms: options.windowMs,
        p_max_requests: options.maxRequests,
      });

      if (error || !data) {
        const code = String(error?.code || '');
        const msg = String(error?.message || '').toLowerCase();
        if (
          code === 'PGRST202' ||
          code === '42883' ||
          msg.includes('could not find the function') ||
          msg.includes('does not exist')
        ) {
          // Back off DB rate-limit calls for 5 minutes until Phase 2A migration is applied
          dbRateLimitUnavailableUntil = now + 5 * 60_000;
        }
        return null;
      }

      const payload = Array.isArray(data) ? data[0] : data;
      if (typeof payload?.allowed !== 'boolean') {
        return null;
      }

      const count = Number(payload.request_count ?? 1);
      const resetAtMs = payload.reset_at
        ? new Date(payload.reset_at).getTime()
        : now + options.windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - now) / 1000));

      return {
        allowed: Boolean(payload.allowed),
        count,
        remaining: Math.max(0, Number(payload.remaining ?? options.maxRequests - count)),
        resetAtEpochSec: Math.ceil(resetAtMs / 1000),
        retryAfterSeconds,
      };
    } catch {
      dbRateLimitUnavailableUntil = now + 60_000;
      return null;
    }
  };

  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    void (async () => {
      const now = Date.now();
      const identities = resolveRateLimitBuckets(req, keyMode);
      const bucketKeys = identities.map((id) => `${options.keyPrefix}:${id}`);

      const outcomes: RateLimitOutcome[] = [];
      for (const bucketKey of bucketKeys) {
        const dbResult = await consumeViaDatabase(bucketKey, now);
        if (!dbResult && failClosed) {
          res.status(503).json({
            error:
              'Security rate-limit store is temporarily unavailable. Please try again shortly.',
            code: 'RATE_LIMIT_STORE_UNAVAILABLE',
          });
          return;
        }
        outcomes.push(dbResult ?? consumeInMemory(bucketKey, now));
      }

      const blocked = outcomes.find((o) => !o.allowed);
      const primaryOutcome =
        blocked ||
        outcomes.reduce((strictest, curr) =>
          curr.remaining < strictest.remaining ? curr : strictest
        );

      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(primaryOutcome.remaining));
      res.setHeader('X-RateLimit-Reset', String(primaryOutcome.resetAtEpochSec));

      if (!primaryOutcome.allowed) {
        res.setHeader('Retry-After', String(primaryOutcome.retryAfterSeconds));
        res.status(429).json({
          error:
            options.message ||
            'Too many requests. Please wait a moment before trying again.',
          code: 'RATE_LIMITED',
          retryAfterSeconds: primaryOutcome.retryAfterSeconds,
        });
        return;
      }

      next();
    })().catch(next);
  };
}

// Fail-closed sensitive authentication & monetization limiters
export const authRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyPrefix: 'auth-check',
  keyMode: 'ip',
  failClosed: true,
  message: 'Too many authentication checks from this address. Please wait a minute.',
});

export const phoneRevealLimiter = createRateLimiter({
  windowMs: 5 * 60_000,
  maxRequests: 20,
  keyPrefix: 'phone-reveal',
  keyMode: 'session_or_ip',
  failClosed: true,
  message: 'Too many contact reveal requests. Please wait a moment.',
});

export const callbackLimiter = createRateLimiter({
  windowMs: 5 * 60_000,
  maxRequests: 10,
  keyPrefix: 'callback-request',
  keyMode: 'session_or_ip',
  failClosed: true,
  message: 'Too many callback requests. Please wait a few minutes.',
});

export const negotiationSessionLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyPrefix: 'negotiation-session',
  keyMode: 'session_or_ip',
  failClosed: true,
  message: 'Negotiation session rate limit exceeded. Please pause briefly.',
});

export const offerSubmissionLimiter = createRateLimiter({
  windowMs: 5 * 60_000,
  maxRequests: 15,
  keyPrefix: 'offer-submit',
  keyMode: 'session_or_ip',
  failClosed: true,
  message: 'Too many offer submissions in a short window. Please wait a moment.',
});

// Non-sensitive API, browsing, and AI utility limiters (use distributed RPC with bounded memory fallback)
export const aiIngestionLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyPrefix: 'ai-ingest',
  message: 'AI extraction rate limit exceeded. Please wait before submitting more requests.',
});

export const chatModerationLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 45,
  keyPrefix: 'chat-mod',
  message: 'Chat rate limit reached. Please slow down briefly.',
});

export const standardApiLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 120,
  keyPrefix: 'api-std',
});

export const aiHealthLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyPrefix: 'ai-health',
  message: 'Too many AI health or connection checks. Please wait briefly.',
});

export const dealerListingAiLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  keyPrefix: 'ai-listing',
  message: 'Listing generation rate limit reached. Please wait a moment.',
});

export const aiSearchLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 35,
  keyPrefix: 'ai-search',
  keyMode: 'session_or_ip',
  message: 'Vehicle search rate limit reached. Please wait before searching again.',
});

export const aiVoiceLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 12,
  keyPrefix: 'ai-voice',
  keyMode: 'session_or_ip',
  message: 'Voice transcription rate limit reached. Please try again or type your search.',
});

export const aiPricingLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyPrefix: 'ai-pricing',
  keyMode: 'session_or_ip',
  message: 'Price intelligence rate limit reached. Please try again shortly.',
});

export const aiAssistantLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  keyPrefix: 'ai-assistant',
  keyMode: 'session_or_ip',
  message: 'Automotive assistant rate limit reached. Please pause briefly.',
});

export const publicAiLimiter = aiAssistantLimiter;

export const inquirySubmitLimiter = createRateLimiter({
  windowMs: 5 * 60_000,
  maxRequests: 10,
  keyPrefix: 'buyer-inquiry',
  keyMode: 'session_or_ip',
  message: 'Too many vehicle enquiries submitted recently. Please wait a few minutes before trying again.',
});

export const vehicleImageUploadLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyPrefix: 'vehicle-image-upload',
  message: 'Too many image upload requests. Please wait a moment before uploading again.',
});
