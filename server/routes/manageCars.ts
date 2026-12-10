import crypto from 'node:crypto';
import { Router } from 'express';
import type { Response } from 'express';
import { z } from 'zod';
import { getServerEnv } from '../config/env.js';
import { getSupabaseAdminClient } from '../lib/supabaseServer.js';
import {
  requireAdmin,
  requireApprovedDealer,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { standardApiLimiter } from '../middleware/rateLimit.js';
import {
  extractVehicleImageStoragePath,
  isVerifiedManifoldStorageImageUrl,
} from '../../src/utils/vehicleImageUrl.js';
import { MAX_VEHICLE_IMAGES } from '../../src/utils/carMedia.js';
import { extractMissingColumnFromError } from '../../src/utils/publicCarColumns.js';
import {
  checkDealerPublishEligibility,
  isListingLimitReachedError,
} from '../services/subscriptionService.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DealerCarPayloadSchema = z.object({
  submissionId: z.string().trim().optional(),
  brand_id: z.string().trim().nullable().optional(),
  make: z.string().trim().max(80).default('Vehicle'),
  model: z.string().trim().max(120).default('Model'),
  trim: z.string().trim().max(120).optional().default(''),
  year: z.coerce.number().int().min(1980).max(2030).default(2024),
  type_id: z.string().trim().nullable().optional(),
  body_type: z.string().trim().max(60).default('SUV'),
  condition: z.string().trim().max(60).default('Foreign Used'),
  mileage: z.coerce.number().finite().min(0, 'Mileage cannot be negative.').default(0),
  fuel_type: z.string().trim().max(40).default('Petrol'),
  transmission: z.string().trim().max(40).default('Automatic'),
  drive_type: z.string().trim().max(40).default('AWD'),
  engine: z.string().trim().max(80).optional().default(''),
  horsepower: z.coerce.number().finite().min(0).max(3000).nullable().optional(),
  exterior_color: z.string().trim().max(60).default('Black'),
  interior_color: z.string().trim().max(60).default('Black Leather'),
  seats: z.coerce.number().int().min(1).max(20).optional().default(5),
  doors: z.coerce.number().int().min(1).max(8).optional().default(4),
  price: z.coerce.number().finite().min(0, 'Price cannot be negative.').default(0),
  previous_price: z.coerce.number().finite().min(0).nullable().optional(),
  minimum_price: z.coerce.number().finite().min(0, 'Minimum selling price cannot be negative.').nullable().optional(),
  location: z.string().trim().max(120).default('Lagos'),
  state: z.string().trim().max(80).optional().default('Lagos'),
  description: z.string().trim().max(6000).optional().default(''),
  youtube_url: z.string().trim().max(500).optional().default(''),
  youtube_title: z.string().trim().max(200).optional(),
  youtube_description: z.string().trim().max(2000).optional(),
  gallery_image_1_url: z.string().trim().max(1000).nullable().optional(),
  gallery_image_2_url: z.string().trim().max(1000).nullable().optional(),
  images: z.array(z.string().trim().max(1000)).max(MAX_VEHICLE_IMAGES, 'Maximum of 8 vehicle images allowed.').optional(),
  additional_images: z.array(z.string().trim().max(1000)).max(MAX_VEHICLE_IMAGES).optional(),
  isDraft: z.boolean().optional().default(false),
});

const DealerCarPatchPayloadSchema = z.object({
  submissionId: z.string().trim().optional(),
  brand_id: z.string().trim().nullable().optional(),
  make: z.string().trim().max(80).optional(),
  model: z.string().trim().max(120).optional(),
  trim: z.string().trim().max(120).nullable().optional(),
  year: z.coerce.number().int().min(1980).max(2030).optional(),
  type_id: z.string().trim().nullable().optional(),
  body_type: z.string().trim().max(60).optional(),
  condition: z.string().trim().max(60).optional(),
  mileage: z.coerce.number().finite().min(0, 'Mileage cannot be negative.').optional(),
  fuel_type: z.string().trim().max(40).optional(),
  transmission: z.string().trim().max(40).optional(),
  drive_type: z.string().trim().max(40).optional(),
  engine: z.string().trim().max(80).nullable().optional(),
  horsepower: z.coerce.number().finite().min(0).max(3000).nullable().optional(),
  exterior_color: z.string().trim().max(60).optional(),
  interior_color: z.string().trim().max(60).optional(),
  seats: z.coerce.number().int().min(1).max(20).optional(),
  doors: z.coerce.number().int().min(1).max(8).optional(),
  price: z.coerce.number().finite().min(0, 'Price cannot be negative.').optional(),
  previous_price: z.coerce.number().finite().min(0).nullable().optional(),
  minimum_price: z.coerce.number().finite().min(0, 'Minimum selling price cannot be negative.').nullable().optional(),
  location: z.string().trim().max(120).optional(),
  state: z.string().trim().max(80).optional(),
  description: z.string().trim().max(6000).optional(),
  youtube_url: z.string().trim().max(500).nullable().optional(),
  youtube_title: z.string().trim().max(200).optional(),
  youtube_description: z.string().trim().max(2000).optional(),
  gallery_image_1_url: z.string().trim().max(1000).nullable().optional(),
  gallery_image_2_url: z.string().trim().max(1000).nullable().optional(),
  images: z.array(z.string().trim().max(1000)).max(MAX_VEHICLE_IMAGES, 'Maximum of 8 vehicle images allowed.').optional(),
  additional_images: z.array(z.string().trim().max(1000)).max(MAX_VEHICLE_IMAGES).optional(),
  isDraft: z.boolean().optional(),
});

const AdminCarPayloadSchema = z.object({
  id: z.string().trim().optional(),
  slug: z.string().trim().max(200).optional(),
  title: z.string().trim().max(200).optional(),
  year: z.coerce.number().int().min(1980).max(2030).optional(),
  brand_id: z.string().trim().nullable().optional(),
  make: z.string().trim().max(80).optional(),
  model: z.string().trim().max(120).optional(),
  trim: z.string().trim().max(120).nullable().optional(),
  variant: z.string().trim().max(120).nullable().optional(),
  type_id: z.string().trim().nullable().optional(),
  body_type: z.string().trim().max(60).optional(),
  condition: z.string().trim().max(60).optional(),
  price: z.coerce.number().finite().min(0, 'Price cannot be negative.').optional(),
  original_price: z.coerce.number().finite().min(0).nullable().optional(),
  previous_price: z.coerce.number().finite().min(0).nullable().optional(),
  minimum_price: z.coerce.number().finite().min(0).nullable().optional(),
  mileage: z.coerce.number().finite().min(0, 'Mileage cannot be negative.').optional(),
  transmission: z.string().trim().max(40).optional(),
  fuel_type: z.string().trim().max(40).optional(),
  drive_type: z.string().trim().max(40).optional(),
  engine: z.string().trim().max(80).nullable().optional(),
  horsepower: z.coerce.number().finite().min(0).max(3000).nullable().optional(),
  exterior_color: z.string().trim().max(60).optional(),
  interior_color: z.string().trim().max(60).optional(),
  seats: z.coerce.number().int().min(1).max(20).optional(),
  doors: z.coerce.number().int().min(1).max(8).optional(),
  location: z.string().trim().max(120).optional(),
  state: z.string().trim().max(80).optional(),
  description: z.string().trim().max(6000).optional(),
  status: z.enum(['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'RESERVED', 'SOLD', 'ARCHIVED']).optional(),
  is_featured: z.boolean().optional(),
  is_verified: z.boolean().optional(),
  inspection_score: z.coerce.number().int().min(0).max(100).optional(),
  verified_date: z.string().trim().max(60).optional(),
  verified_by: z.string().trim().max(120).optional(),
  dealer_id: z.string().trim().max(120).optional(),
  dealer_name: z.string().trim().max(160).optional(),
  dealer_city: z.string().trim().max(80).optional(),
  dealer_state: z.string().trim().max(80).optional(),
  youtube_url: z.string().trim().max(500).nullable().optional(),
  youtube_video_id: z.string().trim().max(40).nullable().optional(),
  youtube_thumbnail_url: z.string().trim().max(500).nullable().optional(),
  video_title: z.string().trim().max(200).optional(),
  video_duration: z.string().trim().max(40).optional(),
  video_type: z.enum(['full_review', 'walkaround', 'car_hunt']).optional(),
  presenter_name: z.string().trim().max(120).optional(),
  gallery_image_1_url: z.string().trim().max(1000).nullable().optional(),
  gallery_image_2_url: z.string().trim().max(1000).nullable().optional(),
  images: z.array(z.string().trim().max(1000)).max(MAX_VEHICLE_IMAGES, 'Maximum of 8 vehicle images allowed.').optional(),
  additional_images: z.array(z.string().trim().max(1000)).max(MAX_VEHICLE_IMAGES).optional(),
});

function extractYouTubeId(rawUrl?: string | null): string {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  const match = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return match?.[1] || '';
}

function normalizeCondition(raw?: string): string {
  const lower = String(raw || '').toLowerCase();
  if (lower.includes('brand') || lower.includes('new')) return 'Brand New';
  if (lower.includes('nigerian') || lower.includes('local')) return 'Nigerian Used';
  return 'Foreign Used';
}

function validateMinimumPriceAgainstAskingPrice(
  askingPrice: number,
  minimumPrice: number | null | undefined
): string | null {
  if (minimumPrice === null || minimumPrice === undefined) return null;
  if (!Number.isFinite(minimumPrice) || minimumPrice < 0) {
    return 'Minimum selling price cannot be negative.';
  }
  if (minimumPrice > 0 && askingPrice <= 0) {
    return 'Set a positive vehicle asking price before setting a private minimum selling price.';
  }
  if (minimumPrice > askingPrice) {
    return 'Private minimum selling price cannot exceed the vehicle asking price.';
  }
  return null;
}

function resolveSubmittedImages(
  input: {
    images?: string[] | null;
    gallery_image_1_url?: string | null;
    gallery_image_2_url?: string | null;
    additional_images?: string[] | null;
  },
  options: { requireVerifiedStorage: boolean; configuredSupabaseUrl: string | null }
):
  | {
      provided: boolean;
      ordered: string[];
      image1: string | null;
      image2: string | null;
      error?: undefined;
      code?: undefined;
    }
  | {
      provided: boolean;
      ordered: string[];
      image1: null;
      image2: null;
      error: string;
      code: string;
    } {
  const hasAnyImageField =
    input.images !== undefined ||
    input.gallery_image_1_url !== undefined ||
    input.gallery_image_2_url !== undefined ||
    input.additional_images !== undefined;

  if (!hasAnyImageField) {
    return { provided: false, ordered: [], image1: null, image2: null };
  }

  const seen = new Set<string>();
  const ordered: string[] = [];
  const pushUrl = (raw?: string | null) => {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    ordered.push(clean);
  };

  if (Array.isArray(input.images)) {
    input.images.forEach((url) => pushUrl(url));
  } else {
    pushUrl(input.gallery_image_1_url);
    pushUrl(input.gallery_image_2_url);
    if (Array.isArray(input.additional_images)) {
      input.additional_images.forEach((url) => pushUrl(url));
    }
  }

  if (ordered.length > MAX_VEHICLE_IMAGES) {
    return {
      provided: true,
      ordered: [],
      image1: null,
      image2: null,
      error: `Maximum of ${MAX_VEHICLE_IMAGES} vehicle images allowed per listing.`,
      code: 'MAX_IMAGES_EXCEEDED',
    };
  }

  if (options.requireVerifiedStorage) {
    const invalid = ordered.find(
      (url) => !isVerifiedManifoldStorageImageUrl(url, options.configuredSupabaseUrl)
    );
    if (invalid) {
      return {
        provided: true,
        ordered: [],
        image1: null,
        image2: null,
        error: 'Vehicle photos must be uploaded or imported through the MANIFOLD image verifier.',
        code: 'UNVERIFIED_IMAGE_URL',
      };
    }
  }

  return {
    provided: true,
    ordered,
    image1: ordered[0] || null,
    image2: ordered[1] || null,
  };
}

async function syncCarImagesRows(db: any, carId: string, orderedUrls: string[]): Promise<boolean> {
  const { error: deleteErr } = await db.from('car_images').delete().eq('car_id', carId);
  if (deleteErr) {
    return false;
  }

  if (orderedUrls.length === 0) {
    return true;
  }

  const rowsWithStoragePath = orderedUrls.slice(0, MAX_VEHICLE_IMAGES).map((imageUrl, idx) => ({
    id: crypto.randomUUID(),
    car_id: carId,
    image_url: imageUrl,
    storage_path: extractVehicleImageStoragePath(imageUrl),
    position: idx + 1,
    is_primary: idx === 0,
  }));

  const { error: insertErr } = await db.from('car_images').insert(rowsWithStoragePath);
  if (!insertErr) return true;

  const missingCol = extractMissingColumnFromError(insertErr);
  if (missingCol === 'storage_path') {
    const rowsFallback = orderedUrls.slice(0, MAX_VEHICLE_IMAGES).map((imageUrl, idx) => ({
      id: crypto.randomUUID(),
      car_id: carId,
      image_url: imageUrl,
      position: idx + 1,
      is_primary: idx === 0,
    }));
    const { error: fallbackErr } = await db.from('car_images').insert(rowsFallback);
    return !fallbackErr;
  }

  return false;
}

async function writeVehicleAuditLog(
  db: any,
  entry: {
    userId: string;
    action: string;
    targetId: string;
    metadata?: Record<string, unknown>;
  }
) {
  try {
    await db.from('audit_logs').insert({
      user_id: entry.userId,
      action: entry.action,
      entity_type: 'cars',
      entity_id: entry.targetId,
      details: entry.metadata || {},
    });
  } catch {
    // Non-blocking audit write
  }
}

export const dealerCarsRouter = Router();

dealerCarsRouter.get(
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

    const { data, error } = await db
      .from('cars')
      .select(`
        *,
        car_media (id, youtube_url, youtube_video_id, youtube_thumbnail_url, title, is_primary),
        car_images (id, image_url, position, is_primary)
      `)
      .eq('dealer_id', dealerId)
      .order('created_at', { ascending: false });

    if (error) {
      res.status(502).json({ error: `Failed to fetch dealership vehicles: ${error.message}` });
      return;
    }

    res.json({ cars: data || [] });
  }
);

dealerCarsRouter.get(
  '/:id',
  requireApprovedDealer,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const carId = String(req.params.id || '').trim();
    const dealerId = req.auth?.dealerId;
    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!carId || !dealerId || !db) {
      res.status(403).json({ error: 'Approved dealership authorization required.' });
      return;
    }

    const { data, error } = await db
      .from('cars')
      .select(`
        *,
        car_media (id, youtube_url, youtube_video_id, youtube_thumbnail_url, title, description, is_primary),
        car_images (id, image_url, position, is_primary)
      `)
      .eq('id', carId)
      .maybeSingle();

    if (error) {
      res.status(502).json({ error: `Failed to load vehicle: ${error.message}` });
      return;
    }
    if (!data) {
      res.status(404).json({ error: 'Vehicle not found.' });
      return;
    }
    if (String(data.dealer_id) !== String(dealerId)) {
      res.status(403).json({ error: 'You do not have permission to view another dealership vehicle.' });
      return;
    }

    res.json({ car: data });
  }
);

dealerCarsRouter.post(
  '/',
  requireApprovedDealer,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = DealerCarPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid vehicle payload.' });
      return;
    }

    const dealerId = req.auth?.dealerId;
    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!dealerId || !db || !req.auth?.user) {
      res.status(403).json({ error: 'Approved dealership authorization required.' });
      return;
    }

    const input = parsed.data;
    const isDraft = Boolean(input.isDraft);
    const makeClean = input.make.trim();
    const modelClean = input.model.trim();

    if (!isDraft) {
      if (!makeClean || makeClean.toLowerCase() === 'vehicle') {
        res.status(400).json({ error: 'Vehicle Brand / Make is required before publishing.' });
        return;
      }
      if (!modelClean || modelClean.toLowerCase() === 'model') {
        res.status(400).json({ error: 'Vehicle Model is required before publishing.' });
        return;
      }
      if (input.price <= 0) {
        res.status(400).json({ error: 'A valid positive retail price (NGN) is required.' });
        return;
      }

      try {
        const eligibility = await checkDealerPublishEligibility(
          db,
          req.auth.supabase ?? db,
          dealerId,
          null
        );
        if (!eligibility.allowed) {
          res.status(403).json({
            error: eligibility.error,
            code: 'LISTING_LIMIT_REACHED',
            usage: eligibility.overview.usage,
            currentPlan: eligibility.overview.currentPlan,
          });
          return;
        }
      } catch (eligibilityErr) {
        console.warn('[manageCars] Subscription pre-check skipped, relying on DB trigger:', eligibilityErr);
      }
    }

    const minPriceError = validateMinimumPriceAgainstAskingPrice(input.price, input.minimum_price);
    if (minPriceError) {
      res.status(400).json({ error: minPriceError });
      return;
    }

    const configuredUrl = getServerEnv().supabaseUrl || null;
    const resolvedImages = resolveSubmittedImages(input, {
      requireVerifiedStorage: true,
      configuredSupabaseUrl: configuredUrl,
    });
    if (resolvedImages.error) {
      res.status(400).json({
        error: resolvedImages.error,
        code: resolvedImages.code,
      });
      return;
    }
    const image1 = resolvedImages.image1;
    const image2 = resolvedImages.image2;

    const rawYoutube = (input.youtube_url || '').trim();
    const vidId = rawYoutube ? extractYouTubeId(rawYoutube) : '';
    if (rawYoutube && !vidId) {
      res.status(400).json({ error: 'The YouTube URL provided is invalid.' });
      return;
    }

    const carId =
      input.submissionId && UUID_REGEX.test(input.submissionId)
        ? input.submissionId
        : crypto.randomUUID();
    const title = `${makeClean || 'Vehicle'} ${modelClean || 'Model'}`.trim();
    const slugBase = `${input.year}-${title}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'vehicle';
    const slug = `${slugBase}-${carId.slice(0, 8)}`;

    // Enforce server-authoritative dealer_id, status, and zero admin privilege self-grant
    const insertPayload: Record<string, unknown> = {
      id: carId,
      slug,
      title,
      brand_id: input.brand_id && UUID_REGEX.test(input.brand_id) ? input.brand_id : null,
      make: makeClean || 'Vehicle',
      model: modelClean || 'Model',
      variant: input.trim || null,
      trim: input.trim || null,
      type_id: input.type_id && UUID_REGEX.test(input.type_id) ? input.type_id : null,
      body_type: input.body_type || 'SUV',
      year: input.year,
      price: input.price,
      previous_price: input.previous_price ?? null,
      original_price: input.previous_price ?? null,
      minimum_price: input.minimum_price ?? null,
      currency: 'NGN',
      mileage: input.mileage,
      condition: normalizeCondition(input.condition),
      fuel_type: input.fuel_type,
      transmission: input.transmission,
      drive_type: input.drive_type,
      engine: input.engine || null,
      horsepower: input.horsepower ?? null,
      exterior_color: input.exterior_color,
      interior_color: input.interior_color,
      seats: input.seats,
      doors: input.doors,
      location: input.location,
      state: input.state,
      description: input.description,
      status: isDraft ? 'DRAFT' : 'PUBLISHED',
      is_verified: false,
      is_featured: false,
      views_count: 0,
      dealer_id: dealerId,
      youtube_url: rawYoutube || null,
      youtube_video_id: vidId || null,
      youtube_thumbnail_url: vidId ? `https://img.youtube.com/vi/${vidId}/hqdefault.jpg` : null,
      gallery_image_1_url: image1,
      gallery_image_2_url: image2,
    };

    const candidate = { ...insertPayload };
    let createdRow: any = null;
    let insertErr: any = null;

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const result = await db.from('cars').insert(candidate).select().single();
      createdRow = result.data;
      insertErr = result.error;
      if (!insertErr) break;
      const missingCol = extractMissingColumnFromError(insertErr);
      if (missingCol && missingCol in candidate) {
        delete candidate[missingCol];
        continue;
      }
      break;
    }

    if (insertErr || !createdRow) {
      if (isListingLimitReachedError(insertErr)) {
        res.status(403).json({
          error: insertErr?.message || 'Listing limit reached. Upgrade your subscription plan to publish more vehicles.',
          code: 'LISTING_LIMIT_REACHED',
        });
        return;
      }
      res.status(502).json({ error: insertErr?.message || 'Unable to create vehicle listing.' });
      return;
    }

    const mediaWarnings: string[] = [];
    if (rawYoutube && vidId) {
      const { error: mediaErr } = await db.from('car_media').insert({
        id: crypto.randomUUID(),
        car_id: carId,
        media_type: 'youtube_video',
        video_type: 'walkaround',
        title: input.youtube_title?.trim() || `${title} Walkaround Review`,
        youtube_url: rawYoutube,
        youtube_video_id: vidId,
        youtube_thumbnail_url: `https://img.youtube.com/vi/${vidId}/hqdefault.jpg`,
        description: input.youtube_description || input.description || '',
        is_primary: true,
        status: 'published',
        sort_order: 1,
      });
      if (mediaErr) mediaWarnings.push('Video details could not be attached');
    }

    if (resolvedImages.provided && resolvedImages.ordered.length > 0) {
      const synced = await syncCarImagesRows(db, carId, resolvedImages.ordered);
      if (!synced) {
        mediaWarnings.push('Vehicle gallery photos could not be attached');
      }
    }

    await writeVehicleAuditLog(db, {
      userId: req.auth.user.id,
      action: 'DEALER_CREATE_CAR',
      targetId: carId,
      metadata: {
        dealer_id: dealerId,
        status: insertPayload.status,
        price: input.price,
      },
    });

    res.status(201).json({
      car: createdRow,
      partialMediaError: mediaWarnings.length > 0 ? mediaWarnings.join(' | ') : null,
    });
  }
);

dealerCarsRouter.patch(
  '/:id',
  requireApprovedDealer,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const carId = String(req.params.id || '').trim();
    const dealerId = req.auth?.dealerId;
    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!carId || !dealerId || !db || !req.auth?.user) {
      res.status(403).json({ error: 'Approved dealership authorization required.' });
      return;
    }

    const parsed = DealerCarPatchPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid vehicle updates.' });
      return;
    }

    const { data: existingCar, error: existingErr } = await db
      .from('cars')
      .select('id, dealer_id, status, price, minimum_price')
      .eq('id', carId)
      .maybeSingle();

    if (existingErr) {
      res.status(502).json({ error: `Unable to verify vehicle ownership: ${existingErr.message}` });
      return;
    }
    if (!existingCar) {
      res.status(404).json({ error: 'Vehicle not found.' });
      return;
    }
    if (String(existingCar.dealer_id) !== String(dealerId)) {
      res.status(403).json({ error: 'Unauthorized: Cannot modify another dealership vehicle.' });
      return;
    }
    if (String(existingCar.status || '').toUpperCase() === 'SOLD') {
      res.status(409).json({ error: 'Sold vehicles are locked and cannot be edited by dealerships.' });
      return;
    }

    const input = parsed.data;
    const isDraft = Boolean(input.isDraft);
    const nextStatus =
      String(existingCar.status || '').toUpperCase() === 'PUBLISHED' || !isDraft
        ? 'PUBLISHED'
        : 'DRAFT';
    const effectivePrice = input.price !== undefined ? input.price : Number(existingCar.price);
    const effectiveMinPrice =
      input.minimum_price !== undefined
        ? input.minimum_price
        : existingCar.minimum_price !== null && existingCar.minimum_price !== undefined
        ? Number(existingCar.minimum_price)
        : null;

    if (nextStatus === 'PUBLISHED' && (!effectivePrice || effectivePrice <= 0)) {
      res.status(400).json({ error: 'Published vehicles must have a valid positive price.' });
      return;
    }

    if (nextStatus !== 'DRAFT') {
      try {
        const eligibility = await checkDealerPublishEligibility(
          db,
          req.auth.supabase ?? db,
          dealerId,
          String(existingCar.status || '')
        );
        if (!eligibility.allowed) {
          res.status(403).json({
            error: eligibility.error,
            code: 'LISTING_LIMIT_REACHED',
            usage: eligibility.overview.usage,
            currentPlan: eligibility.overview.currentPlan,
          });
          return;
        }
      } catch (eligibilityErr) {
        console.warn('[manageCars] Subscription pre-check skipped on PATCH, relying on DB trigger:', eligibilityErr);
      }
    }

    const minPriceError = validateMinimumPriceAgainstAskingPrice(effectivePrice, effectiveMinPrice);
    if (minPriceError) {
      res.status(400).json({ error: minPriceError });
      return;
    }

    const configuredUrl = getServerEnv().supabaseUrl || null;
    const resolvedImages = resolveSubmittedImages(input, {
      requireVerifiedStorage: true,
      configuredSupabaseUrl: configuredUrl,
    });
    if (resolvedImages.error) {
      res.status(400).json({
        error: resolvedImages.error,
        code: resolvedImages.code,
      });
      return;
    }

    const rawYoutube = input.youtube_url !== undefined ? (input.youtube_url || '').trim() : undefined;
    const vidId = rawYoutube ? extractYouTubeId(rawYoutube) : '';
    if (rawYoutube && !vidId) {
      res.status(400).json({ error: 'The YouTube URL provided is invalid.' });
      return;
    }

    const updates: Record<string, unknown> = {
      status: nextStatus,
      updated_at: new Date().toISOString(),
    };

    if (input.make !== undefined && input.model !== undefined) {
      updates.title = `${input.make.trim() || 'Vehicle'} ${input.model.trim() || 'Model'}`.trim();
    }
    if (input.make !== undefined) updates.make = input.make;
    if (input.model !== undefined) updates.model = input.model;
    if (input.trim !== undefined) {
      updates.trim = input.trim || null;
      updates.variant = input.trim || null;
    }
    if (input.brand_id !== undefined) {
      updates.brand_id = input.brand_id && UUID_REGEX.test(input.brand_id) ? input.brand_id : null;
    }
    if (input.type_id !== undefined) {
      updates.type_id = input.type_id && UUID_REGEX.test(input.type_id) ? input.type_id : null;
    }
    if (input.body_type !== undefined) updates.body_type = input.body_type;
    if (input.year !== undefined) updates.year = input.year;
    if (input.price !== undefined) updates.price = input.price;
    if (input.minimum_price !== undefined) updates.minimum_price = input.minimum_price;
    if (input.previous_price !== undefined) {
      updates.previous_price = input.previous_price;
      updates.original_price = input.previous_price;
    }
    if (input.mileage !== undefined) updates.mileage = input.mileage;
    if (input.condition !== undefined) updates.condition = normalizeCondition(input.condition);
    if (input.fuel_type !== undefined) updates.fuel_type = input.fuel_type;
    if (input.transmission !== undefined) updates.transmission = input.transmission;
    if (input.drive_type !== undefined) updates.drive_type = input.drive_type;
    if (input.engine !== undefined) updates.engine = input.engine || null;
    if (input.horsepower !== undefined) updates.horsepower = input.horsepower ?? null;
    if (input.exterior_color !== undefined) updates.exterior_color = input.exterior_color;
    if (input.interior_color !== undefined) updates.interior_color = input.interior_color;
    if (input.seats !== undefined) updates.seats = input.seats;
    if (input.doors !== undefined) updates.doors = input.doors;
    if (input.location !== undefined) updates.location = input.location;
    if (input.state !== undefined) updates.state = input.state;
    if (input.description !== undefined) updates.description = input.description;
    if (rawYoutube !== undefined) {
      updates.youtube_url = rawYoutube || null;
      updates.youtube_video_id = vidId || null;
      updates.youtube_thumbnail_url = vidId ? `https://img.youtube.com/vi/${vidId}/hqdefault.jpg` : null;
    }
    if (resolvedImages.provided) {
      updates.gallery_image_1_url = resolvedImages.image1;
      updates.gallery_image_2_url = resolvedImages.image2;
    }

    const candidate = { ...updates };
    let updatedRow: any = null;
    let updateErr: any = null;

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const result = await db
        .from('cars')
        .update(candidate)
        .eq('id', carId)
        .eq('dealer_id', dealerId)
        .select()
        .single();
      updatedRow = result.data;
      updateErr = result.error;
      if (!updateErr) break;
      const missingCol = extractMissingColumnFromError(updateErr);
      if (missingCol && missingCol in candidate) {
        delete candidate[missingCol];
        continue;
      }
      break;
    }

    if (updateErr || !updatedRow) {
      if (isListingLimitReachedError(updateErr)) {
        res.status(403).json({
          error: updateErr?.message || 'Listing limit reached. Upgrade your subscription plan to publish more vehicles.',
          code: 'LISTING_LIMIT_REACHED',
        });
        return;
      }
      res.status(502).json({ error: updateErr?.message || 'Failed to update vehicle.' });
      return;
    }

    if (rawYoutube !== undefined) {
      await db.from('car_media').delete().eq('car_id', carId).eq('media_type', 'youtube_video');
      if (rawYoutube && vidId) {
        await db.from('car_media').insert({
          id: crypto.randomUUID(),
          car_id: carId,
          media_type: 'youtube_video',
          video_type: 'walkaround',
          title: input.youtube_title?.trim() || `${updatedRow.title} Walkaround Review`,
          youtube_url: rawYoutube,
          youtube_video_id: vidId,
          youtube_thumbnail_url: `https://img.youtube.com/vi/${vidId}/hqdefault.jpg`,
          description: input.youtube_description || input.description || '',
          is_primary: true,
          status: 'published',
          sort_order: 1,
        });
      }
    }

    if (resolvedImages.provided) {
      await syncCarImagesRows(db, carId, resolvedImages.ordered);
    }

    await writeVehicleAuditLog(db, {
      userId: req.auth.user.id,
      action: 'DEALER_UPDATE_CAR',
      targetId: carId,
      metadata: {
        dealer_id: dealerId,
        previous_price: existingCar.price,
        new_price: effectivePrice,
        status: nextStatus,
      },
    });

    res.json({ car: updatedRow });
  }
);

export const adminCarsRouter = Router();

adminCarsRouter.post(
  '/',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = AdminCarPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid vehicle payload.' });
      return;
    }

    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!db || !req.auth?.user) {
      res.status(503).json({ error: 'Database or admin authentication context unavailable.' });
      return;
    }

    const input = parsed.data;
    const status = input.status || 'DRAFT';
    const price = input.price ?? 0;
    if (status === 'PUBLISHED' && price <= 0) {
      res.status(400).json({ error: 'Published vehicles must have a positive retail price.' });
      return;
    }
    const minPriceError = validateMinimumPriceAgainstAskingPrice(price, input.minimum_price);
    if (minPriceError) {
      res.status(400).json({ error: minPriceError });
      return;
    }

    const id = input.id && UUID_REGEX.test(input.id) ? input.id : crypto.randomUUID();
    const make = input.make?.trim() || 'Toyota';
    const model = input.model?.trim() || 'Model';
    const title = input.title?.trim() || `${make} ${model}`;
    const slugBase = (input.slug || `${input.year || 2024}-${title}`)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'vehicle';
    const slug = `${slugBase}-${id.slice(0, 8)}`;

    const resolvedImages = resolveSubmittedImages(input, {
      requireVerifiedStorage: false,
      configuredSupabaseUrl: getServerEnv().supabaseUrl || null,
    });
    if (resolvedImages.error) {
      res.status(400).json({
        error: resolvedImages.error,
        code: resolvedImages.code,
      });
      return;
    }

    const vidId = input.youtube_video_id || extractYouTubeId(input.youtube_url);
    const insertRow: Record<string, unknown> = {
      id,
      slug,
      title,
      year: input.year ?? 2024,
      brand_id: input.brand_id && UUID_REGEX.test(input.brand_id) ? input.brand_id : null,
      make,
      model,
      variant: input.trim || input.variant || 'Standard',
      trim: input.trim || input.variant || 'Standard',
      type_id: input.type_id && UUID_REGEX.test(input.type_id) ? input.type_id : null,
      body_type: input.body_type || 'SUV',
      condition: normalizeCondition(input.condition),
      price,
      previous_price: input.previous_price ?? input.original_price ?? null,
      original_price: input.original_price ?? input.previous_price ?? null,
      minimum_price: input.minimum_price ?? null,
      currency: 'NGN',
      mileage: input.mileage ?? 0,
      transmission: input.transmission || 'Automatic',
      fuel_type: input.fuel_type || 'Petrol',
      drive_type: input.drive_type || 'AWD',
      engine: input.engine ?? '3.5L V6',
      horsepower: input.horsepower ?? null,
      exterior_color: input.exterior_color || 'Metallic Black',
      interior_color: input.interior_color || 'Black Leather',
      seats: input.seats ?? 5,
      doors: input.doors ?? 4,
      location: input.location || 'Lagos',
      state: input.state || 'Lagos',
      description: input.description || '',
      status,
      is_featured: Boolean(input.is_featured),
      is_verified: Boolean(input.is_verified ?? true),
      inspection_score: input.inspection_score ?? 95,
      verified_date: input.verified_date || 'Oct 2026',
      verified_by: input.verified_by || 'MANIFOLD Field Unit',
      dealer_id: input.dealer_id || 'dlr-partner-01',
      dealer_name: input.dealer_name || 'Prestige Motors Lekki',
      dealer_city: input.dealer_city || 'Lekki',
      dealer_state: input.dealer_state || 'Lagos',
      youtube_video_id: vidId || '',
      youtube_url: input.youtube_url || '',
      youtube_thumbnail_url:
        input.youtube_thumbnail_url || (vidId ? `https://img.youtube.com/vi/${vidId}/hqdefault.jpg` : ''),
      gallery_image_1_url: resolvedImages.image1 || '',
      gallery_image_2_url: resolvedImages.image2 || '',
    };

    const candidate = { ...insertRow };
    let created: any = null;
    let err: any = null;

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const result = await db.from('cars').insert(candidate).select().single();
      created = result.data;
      err = result.error;
      if (!err) break;
      const missingCol = extractMissingColumnFromError(err);
      if (missingCol && missingCol in candidate) {
        delete candidate[missingCol];
        continue;
      }
      break;
    }

    if (err || !created) {
      res.status(502).json({ error: err?.message || 'Failed to create car.' });
      return;
    }

    if (input.youtube_url) {
      await db.from('car_media').insert({
        id: crypto.randomUUID(),
        car_id: id,
        media_type: 'youtube_video',
        video_type: input.video_type || 'full_review',
        title: input.video_title || `${title} Full Walkaround Review`,
        youtube_url: input.youtube_url,
        youtube_video_id: vidId,
        youtube_thumbnail_url:
          input.youtube_thumbnail_url || (vidId ? `https://img.youtube.com/vi/${vidId}/hqdefault.jpg` : ''),
        description: input.description || '',
        is_primary: true,
        status: 'published',
        sort_order: 1,
        duration: input.video_duration || '12:00',
        presenter: input.presenter_name || 'MANIFOLD Presenter',
      });
    }

    if (resolvedImages.provided && resolvedImages.ordered.length > 0) {
      await syncCarImagesRows(db, id, resolvedImages.ordered);
    }

    await writeVehicleAuditLog(db, {
      userId: req.auth.user.id,
      action: 'ADMIN_CREATE_CAR',
      targetId: id,
      metadata: { title, price, status },
    });

    res.status(201).json({ car: created });
  }
);

adminCarsRouter.patch(
  '/:id',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const carId = String(req.params.id || '').trim();
    if (!carId) {
      res.status(400).json({ error: 'Vehicle ID is required.' });
      return;
    }

    const parsed = AdminCarPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid vehicle updates.' });
      return;
    }

    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!db || !req.auth?.user) {
      res.status(503).json({ error: 'Database or admin authentication context unavailable.' });
      return;
    }

    const { data: existing, error: fetchErr } = await db
      .from('cars')
      .select('id, price, minimum_price, status')
      .eq('id', carId)
      .maybeSingle();

    if (fetchErr) {
      res.status(502).json({ error: fetchErr.message });
      return;
    }
    if (!existing) {
      res.status(404).json({ error: 'Vehicle not found.' });
      return;
    }

    const input = parsed.data;
    const effectiveStatus = input.status ?? existing.status;
    const effectivePrice = input.price ?? Number(existing.price);
    const effectiveMinPrice =
      input.minimum_price !== undefined
        ? input.minimum_price
        : existing.minimum_price !== null && existing.minimum_price !== undefined
        ? Number(existing.minimum_price)
        : null;
    if (String(effectiveStatus).toUpperCase() === 'PUBLISHED' && (!effectivePrice || effectivePrice <= 0)) {
      res.status(400).json({ error: 'Published vehicles must have a positive retail price.' });
      return;
    }
    const minPriceError = validateMinimumPriceAgainstAskingPrice(effectivePrice, effectiveMinPrice);
    if (minPriceError) {
      res.status(400).json({ error: minPriceError });
      return;
    }

    const resolvedImages = resolveSubmittedImages(input, {
      requireVerifiedStorage: false,
      configuredSupabaseUrl: getServerEnv().supabaseUrl || null,
    });
    if (resolvedImages.error) {
      res.status(400).json({
        error: resolvedImages.error,
        code: resolvedImages.code,
      });
      return;
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    const directFields = [
      'title',
      'year',
      'brand_id',
      'make',
      'model',
      'body_type',
      'type_id',
      'condition',
      'price',
      'minimum_price',
      'mileage',
      'transmission',
      'fuel_type',
      'drive_type',
      'engine',
      'horsepower',
      'exterior_color',
      'interior_color',
      'seats',
      'doors',
      'location',
      'state',
      'description',
      'status',
      'is_featured',
      'is_verified',
      'inspection_score',
      'verified_date',
      'verified_by',
    ] as const;

    for (const key of directFields) {
      if ((input as any)[key] !== undefined) {
        updates[key] = (input as any)[key];
      }
    }

    if (resolvedImages.provided) {
      updates.gallery_image_1_url = resolvedImages.image1 || '';
      updates.gallery_image_2_url = resolvedImages.image2 || '';
    }

    if (input.trim !== undefined) {
      updates.trim = input.trim;
      updates.variant = input.trim;
    }
    if (input.original_price !== undefined || input.previous_price !== undefined) {
      const prev = input.original_price ?? input.previous_price ?? null;
      updates.original_price = prev;
      updates.previous_price = prev;
    }
    if (input.youtube_url !== undefined) {
      const vidId = input.youtube_video_id || extractYouTubeId(input.youtube_url);
      updates.youtube_video_id = vidId;
      updates.youtube_url = input.youtube_url;
      updates.youtube_thumbnail_url =
        input.youtube_thumbnail_url || (vidId ? `https://img.youtube.com/vi/${vidId}/hqdefault.jpg` : '');
    }

    const candidate = { ...updates };
    let updated: any = null;
    let err: any = null;

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const result = await db.from('cars').update(candidate).eq('id', carId).select().single();
      updated = result.data;
      err = result.error;
      if (!err) break;
      const missingCol = extractMissingColumnFromError(err);
      if (missingCol && missingCol in candidate) {
        delete candidate[missingCol];
        continue;
      }
      break;
    }

    if (err || !updated) {
      res.status(502).json({ error: err?.message || 'Failed to update car.' });
      return;
    }

    if (input.youtube_url !== undefined) {
      await db.from('car_media').delete().eq('car_id', carId).eq('media_type', 'youtube_video');
      if (input.youtube_url) {
        const vidId = input.youtube_video_id || extractYouTubeId(input.youtube_url);
        await db.from('car_media').insert({
          id: crypto.randomUUID(),
          car_id: carId,
          media_type: 'youtube_video',
          video_type: input.video_type || 'full_review',
          title: input.video_title || 'Vehicle Full Review',
          youtube_url: input.youtube_url,
          youtube_video_id: vidId,
          youtube_thumbnail_url:
            input.youtube_thumbnail_url || (vidId ? `https://img.youtube.com/vi/${vidId}/hqdefault.jpg` : ''),
          description: input.description || '',
          is_primary: true,
          status: 'published',
          sort_order: 1,
          duration: input.video_duration || '12:00',
          presenter: input.presenter_name || 'MANIFOLD Presenter',
        });
      }
    }

    if (resolvedImages.provided) {
      await syncCarImagesRows(db, carId, resolvedImages.ordered);
    }

    await writeVehicleAuditLog(db, {
      userId: req.auth.user.id,
      action: 'ADMIN_UPDATE_CAR',
      targetId: carId,
      metadata: {
        previous_price: existing.price,
        new_price: effectivePrice,
        status: effectiveStatus,
      },
    });

    res.json({ car: updated });
  }
);

adminCarsRouter.delete(
  '/:id',
  requireAdmin,
  standardApiLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const carId = String(req.params.id || '').trim();
    if (!carId) {
      res.status(400).json({ error: 'Vehicle ID is required.' });
      return;
    }

    const db = getSupabaseAdminClient() ?? req.auth?.supabase;
    if (!db || !req.auth?.user) {
      res.status(503).json({ error: 'Database or admin authentication context unavailable.' });
      return;
    }

    const { error } = await db.from('cars').delete().eq('id', carId);
    if (error) {
      res.status(502).json({ error: error.message || 'Failed to delete vehicle.' });
      return;
    }

    await writeVehicleAuditLog(db, {
      userId: req.auth.user.id,
      action: 'ADMIN_DELETE_CAR',
      targetId: carId,
    });

    res.json({ deleted: true });
  }
);
