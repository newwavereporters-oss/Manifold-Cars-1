import { Router } from 'express';
import type { Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getServerEnv } from '../config/env.js';
import { getSupabaseAdminClient, getSupabaseClient } from '../lib/supabaseServer.js';
import { standardApiLimiter } from '../middleware/rateLimit.js';
import { extractSupabaseHost } from './world.js';
import { isApprovedVehicleImageUrl } from '../../src/utils/vehicleImageUrl.js';
import {
  getOrderedVehicleImages,
  MAX_VEHICLE_IMAGES,
  sortCarImageRecords,
} from '../../src/utils/carMedia.js';
import {
  extractMissingColumnFromError,
  PUBLIC_CAR_COLUMN_LIST,
  PUBLIC_CAR_IMAGE_COLUMNS,
  PUBLIC_CAR_MEDIA_COLUMNS,
  sanitizePublicCarRow,
} from '../../src/utils/publicCarColumns.js';

const router = Router();

const PUBLIC_DEALER_SELECT_CANDIDATES = [
  'id, business_name, slug, city, state, is_verified, dealer_status, joined_year',
  'id, name, business_name, slug, city, state, is_verified, dealer_status, joined_year',
  'id, business_name, slug, city, state, is_verified, joined_year',
  'id, name, slug, city, state, is_verified, joined_year',
];
let resolvedServerCarDealerSelect: string | null = null;

export function sanitizePublicDealerPayload(raw: any): Record<string, any> | null {
  if (!raw || typeof raw !== 'object') return null;
  const {
    phone: _p,
    email: _e,
    address: _a,
    address_line_1: _a1,
    address_line_2: _a2,
    cac_registration_number: _cac,
    ...safeRest
  } = raw;
  return safeRest;
}

export function isPublicCarStatus(status: unknown): boolean {
  const upper = String(status || '').trim().toUpperCase();
  return upper === 'PUBLISHED';
}

function formatPgError(error: any): {
  error: string;
  code?: string;
  details?: string;
  hint?: string;
} {
  return {
    error: String(error?.message || 'Supabase query failed'),
    ...(error?.code ? { code: String(error.code) } : {}),
    ...(error?.details ? { details: String(error.details) } : {}),
    ...(error?.hint ? { hint: String(error.hint) } : {}),
  };
}

function isMissingViewOrPermissionError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42501' ||
    msg.includes('public_cars') ||
    msg.includes('permission denied') ||
    msg.includes('does not exist') ||
    msg.includes('could not find')
  );
}

function isMissingRpcError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

export async function fetchPublicCarsFromSupabase(client: SupabaseClient): Promise<{
  ok: true;
  cars: any[];
} | {
  ok: false;
  status: number;
  payload: { error: string; code?: string; details?: string; hint?: string };
}> {
  let carColumns: string[] = [...PUBLIC_CAR_COLUMN_LIST];
  let baseRes: any = { data: null, error: null };

  // 1. Primary read from non-commercial public_cars projection view
  for (let colAttempt = 0; colAttempt < 8; colAttempt += 1) {
    baseRes = await client
      .from('public_cars')
      .select(carColumns.join(', '))
      .order('created_at', { ascending: false });

    if (!baseRes.error) break;
    if (baseRes.error?.code === '42703') {
      const missingCol = extractMissingColumnFromError(baseRes.error);
      if (missingCol && carColumns.includes(missingCol)) {
        carColumns = carColumns.filter((c) => c !== missingCol);
        continue;
      }
      baseRes = await client.from('public_cars').select(carColumns.join(', '));
    }
    break;
  }

  let baseRows: any[] | null = !baseRes.error && Array.isArray(baseRes.data) ? baseRes.data : null;

  // 2. Fallback to SECURITY DEFINER get_public_cars() RPC when security_invoker view denies anon caller
  if (!baseRows && baseRes.error && isMissingViewOrPermissionError(baseRes.error)) {
    if (typeof (client as any).rpc === 'function') {
      const rpcRes = await (client as any).rpc('get_public_cars');
      if (!rpcRes.error && Array.isArray(rpcRes.data)) {
        baseRows = rpcRes.data;
      } else if (rpcRes.error && !isMissingRpcError(rpcRes.error) && !isMissingViewOrPermissionError(baseRes.error)) {
        return {
          ok: false,
          status: 502,
          payload: formatPgError(rpcRes.error),
        };
      }
    }
  }

  // 3. Pre-migration fallback to public.cars (strictly projected to PUBLIC_CAR_COLUMN_LIST)
  if (!baseRows) {
    if (baseRes.error && !isMissingViewOrPermissionError(baseRes.error)) {
      return {
        ok: false,
        status: 502,
        payload: formatPgError(baseRes.error),
      };
    }

    let fallbackCars: any = { data: null, error: null };
    for (let colAttempt = 0; colAttempt < 8; colAttempt += 1) {
      fallbackCars = await client
        .from('cars')
        .select(carColumns.join(', '))
        .order('created_at', { ascending: false });

      if (fallbackCars.error?.code === '42703') {
        const missingCol = extractMissingColumnFromError(fallbackCars.error);
        if (missingCol && carColumns.includes(missingCol)) {
          carColumns = carColumns.filter((c) => c !== missingCol);
          continue;
        }
        fallbackCars = await client.from('cars').select(carColumns.join(', '));
      }
      break;
    }

    if (fallbackCars.error) {
      return {
        ok: false,
        status: 502,
        payload: formatPgError(fallbackCars.error),
      };
    }

    baseRows = Array.isArray(fallbackCars.data) ? fallbackCars.data : [];
  }

  // 4. Decoupled enrichment from public media, images, and non-PII public_dealers view
  const publicBase = (baseRows || []).filter((r: any) => isPublicCarStatus(r?.status));
  const carIds = Array.from(new Set(publicBase.map((r: any) => String(r.id || '')).filter(Boolean)));
  const dealerIds = Array.from(
    new Set(publicBase.map((r: any) => String(r.dealer_id || '')).filter(Boolean))
  );

  const isMissingDealersViewErr = (err: any): boolean => {
    if (!err) return false;
    const msg = String(err.message || '').toLowerCase();
    return (
      err.code === '42P01' ||
      err.code === 'PGRST205' ||
      msg.includes('public_dealers') ||
      msg.includes('does not exist') ||
      msg.includes('could not find')
    );
  };

  const fetchSafeDealers = async () => {
    if (dealerIds.length === 0) return { data: [] };

    const viewRes = await client
      .from('public_dealers')
      .select('id, name, business_name, slug, city, state, is_verified, dealer_status, joined_year')
      .in('id', dealerIds);

    if (!viewRes.error || !isMissingDealersViewErr(viewRes.error)) {
      return viewRes;
    }

    const dealerClient = getSupabaseAdminClient() ?? client;
    const dealerCandidates = resolvedServerCarDealerSelect
      ? [
          resolvedServerCarDealerSelect,
          ...PUBLIC_DEALER_SELECT_CANDIDATES.filter((c) => c !== resolvedServerCarDealerSelect),
        ]
      : PUBLIC_DEALER_SELECT_CANDIDATES;
    let res: any = { data: [] };
    for (const cols of dealerCandidates) {
      res = await dealerClient.from('dealers').select(cols).in('id', dealerIds);
      if (!res.error) {
        resolvedServerCarDealerSelect = cols;
        break;
      }
      if (res.error?.code !== '42703') break;
    }
    return res;
  };

  const [mediaSettled, imagesSettled, dealersSettled] = await Promise.allSettled([
    carIds.length > 0
      ? client.from('car_media').select(PUBLIC_CAR_MEDIA_COLUMNS).in('car_id', carIds)
      : Promise.resolve({ data: [] }),
    carIds.length > 0
      ? client.from('car_images').select(PUBLIC_CAR_IMAGE_COLUMNS).in('car_id', carIds)
      : Promise.resolve({ data: [] }),
    fetchSafeDealers(),
  ]);

  const mediaRows =
    mediaSettled.status === 'fulfilled' && Array.isArray((mediaSettled.value as any)?.data)
      ? (mediaSettled.value as any).data
      : [];
  const imageRows =
    imagesSettled.status === 'fulfilled' && Array.isArray((imagesSettled.value as any)?.data)
      ? (imagesSettled.value as any).data
      : [];
  const dealerRows =
    dealersSettled.status === 'fulfilled' && Array.isArray((dealersSettled.value as any)?.data)
      ? (dealersSettled.value as any).data
      : [];

  const mediaByCar = new Map<string, any[]>();
  mediaRows.forEach((m: any) => {
    const k = String(m.car_id || '');
    if (!k) return;
    const arr = mediaByCar.get(k) || [];
    arr.push(m);
    mediaByCar.set(k, arr);
  });

  const imagesByCar = new Map<string, any[]>();
  imageRows.forEach((img: any) => {
    const k = String(img.car_id || '');
    if (!k) return;
    const arr = imagesByCar.get(k) || [];
    arr.push(img);
    imagesByCar.set(k, arr);
  });

  const dealerById = new Map<string, Record<string, any>>();
  dealerRows.forEach((d: any) => {
    const safe = sanitizePublicDealerPayload(d);
    if (safe?.id) {
      dealerById.set(String(safe.id), safe);
    }
  });

  const resolvedRows = publicBase.map((row: any) => ({
    ...row,
    car_media: Array.isArray(row.car_media) ? row.car_media : mediaByCar.get(String(row.id)) || [],
    car_images: Array.isArray(row.car_images)
      ? row.car_images
      : imagesByCar.get(String(row.id)) || [],
    dealers: row.dealers
      ? sanitizePublicDealerPayload(row.dealers)
      : row.dealer_id
      ? dealerById.get(String(row.dealer_id)) || null
      : null,
  }));

  const configuredSupabaseUrl = getServerEnv().supabaseUrl || null;
  const sanitized = resolvedRows
    .filter((row) => isPublicCarStatus(row?.status))
    .map((row) => {
      const safeImg1 = isApprovedVehicleImageUrl(row?.gallery_image_1_url, configuredSupabaseUrl)
        ? row.gallery_image_1_url
        : null;
      const safeImg2 = isApprovedVehicleImageUrl(row?.gallery_image_2_url, configuredSupabaseUrl)
        ? row.gallery_image_2_url
        : null;
      const safeCarImages = sortCarImageRecords(
        Array.isArray(row?.car_images)
          ? row.car_images.filter((img: any) =>
              isApprovedVehicleImageUrl(img?.image_url, configuredSupabaseUrl)
            )
          : []
      ).slice(0, MAX_VEHICLE_IMAGES);
      const orderedUrls = getOrderedVehicleImages({
        gallery_image_1_url: safeImg1,
        gallery_image_2_url: safeImg2,
        car_images: safeCarImages,
      });
      const safeRow = sanitizePublicCarRow(row);
      return {
        ...safeRow,
        gallery_image_1_url: orderedUrls[0] || safeImg1,
        gallery_image_2_url: orderedUrls[1] || safeImg2,
        additional_images: orderedUrls.slice(2),
        car_images: safeCarImages,
        dealers: sanitizePublicDealerPayload(row?.dealers),
      };
    });

  return { ok: true, cars: sanitized };
}

router.get('/', standardApiLimiter, async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');

  const env = getServerEnv();
  const client = getSupabaseAdminClient() ?? getSupabaseClient();
  const supabaseHost = extractSupabaseHost(env.supabaseUrl);

  if (!client) {
    return res.status(503).json({
      error: 'Supabase is not configured on the API server.',
      code: 'SUPABASE_NOT_CONFIGURED',
      supabaseHost,
    });
  }

  const result = await fetchPublicCarsFromSupabase(client);
  if (!result.ok) {
    return res.status(result.status).json({
      ...result.payload,
      supabaseHost,
    });
  }

  return res.json({
    cars: result.cars,
    supabaseHost,
  });
});

router.get('/:slugOrId', standardApiLimiter, async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');

  const env = getServerEnv();
  const client = getSupabaseAdminClient() ?? getSupabaseClient();
  const supabaseHost = extractSupabaseHost(env.supabaseUrl);
  const slugOrId = String(req.params.slugOrId || '').trim();

  if (!slugOrId) {
    return res.status(400).json({ error: 'Vehicle slug or ID is required.' });
  }

  if (!client) {
    return res.status(503).json({
      error: 'Supabase is not configured on the API server.',
      code: 'SUPABASE_NOT_CONFIGURED',
      supabaseHost,
    });
  }

  const result = await fetchPublicCarsFromSupabase(client);
  if (!result.ok) {
    return res.status(result.status).json({
      ...result.payload,
      supabaseHost,
    });
  }

  const match = result.cars.find(
    (c) => String(c.slug || '') === slugOrId || String(c.id || '') === slugOrId
  );

  if (match) {
    return res.json({ car: match, supabaseHost });
  }

  // Allow direct detail URL resolution for SOLD / RESERVED vehicles so buyers see the SOLD status badge
  // while keeping GET /api/cars strictly limited to PUBLISHED active inventory.
  const adminOrClient = getSupabaseAdminClient() ?? client;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let carCols: string[] = [...PUBLIC_CAR_COLUMN_LIST];
  let soldQuery: any = { data: null, error: null };

  for (let attempt = 0; attempt < 8; attempt += 1) {
    let q = adminOrClient.from('cars').select(carCols.join(', '));
    q = UUID_RE.test(slugOrId) ? q.eq('id', slugOrId) : q.eq('slug', slugOrId);
    soldQuery = await q.maybeSingle();
    if (!soldQuery.error) break;
    const missingCol = extractMissingColumnFromError(soldQuery.error);
    if (missingCol && carCols.includes(missingCol)) {
      carCols = carCols.filter((c) => c !== missingCol);
      continue;
    }
    break;
  }

  const row = soldQuery?.data;
  const upperStatus = String(row?.status || '').trim().toUpperCase();
  if (!row || (upperStatus !== 'SOLD' && upperStatus !== 'RESERVED' && upperStatus !== 'PUBLISHED')) {
    return res.status(404).json({ error: 'Vehicle not found.', supabaseHost });
  }

  const [mediaRes, imagesRes, dealerRes] = await Promise.allSettled([
    adminOrClient.from('car_media').select(PUBLIC_CAR_MEDIA_COLUMNS).eq('car_id', row.id),
    adminOrClient.from('car_images').select(PUBLIC_CAR_IMAGE_COLUMNS).eq('car_id', row.id),
    row.dealer_id
      ? adminOrClient
          .from('dealers')
          .select('id, name, business_name, slug, city, state, is_verified, dealer_status, joined_year')
          .eq('id', row.dealer_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const configuredSupabaseUrl = env.supabaseUrl || null;
  const safeImg1 = isApprovedVehicleImageUrl(row?.gallery_image_1_url, configuredSupabaseUrl)
    ? row.gallery_image_1_url
    : null;
  const safeImg2 = isApprovedVehicleImageUrl(row?.gallery_image_2_url, configuredSupabaseUrl)
    ? row.gallery_image_2_url
    : null;
  const rawImages =
    imagesRes.status === 'fulfilled' && Array.isArray((imagesRes.value as any)?.data)
      ? (imagesRes.value as any).data
      : [];
  const safeImages = sortCarImageRecords(
    rawImages.filter((img: any) =>
      isApprovedVehicleImageUrl(img?.image_url, configuredSupabaseUrl)
    )
  ).slice(0, MAX_VEHICLE_IMAGES);
  const orderedUrls = getOrderedVehicleImages({
    gallery_image_1_url: safeImg1,
    gallery_image_2_url: safeImg2,
    car_images: safeImages,
  });
  const rawMedia =
    mediaRes.status === 'fulfilled' && Array.isArray((mediaRes.value as any)?.data)
      ? (mediaRes.value as any).data
      : [];
  const rawDealer =
    dealerRes.status === 'fulfilled' ? (dealerRes.value as any)?.data || null : null;

  const safeCar = {
    ...sanitizePublicCarRow(row),
    gallery_image_1_url: orderedUrls[0] || safeImg1,
    gallery_image_2_url: orderedUrls[1] || safeImg2,
    additional_images: orderedUrls.slice(2),
    car_media: rawMedia,
    car_images: safeImages,
    dealers: sanitizePublicDealerPayload(rawDealer),
  };

  return res.json({ car: safeCar, supabaseHost });
});

export const carsRouter = router;
