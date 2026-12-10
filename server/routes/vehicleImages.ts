import crypto from 'node:crypto';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import multer from 'multer';
import {
  getSupabaseAdminClient,
  verifyActiveAdmin,
  verifyDealerAccount,
  verifyPlayerProfile,
  verifySupabaseUser,
} from '../lib/supabaseServer.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { vehicleImageUploadLimiter } from '../middleware/rateLimit.js';
import {
  MAX_RAW_UPLOAD_BYTES,
  validateAndReencodeVehicleImage,
  VehicleImageSecurityError,
} from '../services/vehicleImageSecurity.js';
import { fetchSafeRemoteImageBuffer } from '../services/safeRemoteImageFetcher.js';
import {
  extractVehicleImageStoragePath,
  VEHICLE_IMAGES_BUCKET,
} from '../../src/utils/vehicleImageUrl.js';

export const MAX_VEHICLE_IMAGES = 8;

export type VehicleImageSlot =
  | 'front-exterior'
  | 'cabin'
  | `photo-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  | `gallery-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  | `${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  | string;

const VALID_VEHICLE_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

export interface ResolvedVehicleSlot {
  slot: string;
  position: number;
  filePrefix: string;
}

export function resolveVehicleImageSlot(
  rawSlot?: unknown,
  rawPosition?: unknown
): { ok: true; resolved: ResolvedVehicleSlot } | { ok: false; code: 'INVALID_SLOT' | 'MAX_IMAGES_EXCEEDED'; error: string } {
  const slotStr = String(rawSlot ?? '').trim().toLowerCase();

  if (slotStr === 'front-exterior') {
    return { ok: true, resolved: { slot: 'front-exterior', position: 1, filePrefix: 'front-exterior' } };
  }
  if (slotStr === 'cabin') {
    return { ok: true, resolved: { slot: 'cabin', position: 2, filePrefix: 'cabin' } };
  }

  let parsedPos: number | null = null;
  if (rawPosition !== undefined && rawPosition !== null && String(rawPosition).trim() !== '') {
    const n = Number(rawPosition);
    if (!Number.isInteger(n) || n < 1) {
      return { ok: false, code: 'INVALID_SLOT', error: 'Invalid image position. Expected a slot between 1 and 8.' };
    }
    parsedPos = n;
  } else if (slotStr) {
    const match = slotStr.match(/^(?:photo-|gallery-)?(\d+)$/);
    if (match?.[1]) {
      parsedPos = Number(match[1]);
    }
  }

  if (parsedPos === null || !Number.isInteger(parsedPos) || parsedPos < 1) {
    return {
      ok: false,
      code: 'INVALID_SLOT',
      error: `Invalid image slot. Expected front-exterior, cabin, or photo-1 through photo-${MAX_VEHICLE_IMAGES}.`,
    };
  }

  if (parsedPos > MAX_VEHICLE_IMAGES) {
    return {
      ok: false,
      code: 'MAX_IMAGES_EXCEEDED',
      error: `Maximum of ${MAX_VEHICLE_IMAGES} images allowed per vehicle listing.`,
    };
  }

  return {
    ok: true,
    resolved: {
      slot: `photo-${parsedPos}`,
      position: parsedPos,
      filePrefix: parsedPos === 1 ? 'front-exterior' : parsedPos === 2 ? 'cabin' : `photo-${parsedPos}`,
    },
  };
}

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_RAW_UPLOAD_BYTES,
    files: 1,
    fields: 10,
  },
});

export interface AuthorizedVehicleImageActor {
  userId: string;
  role: 'dealer' | 'admin';
  dealerId?: string;
  supabase: SupabaseClient;
}

export async function requireVehicleImageUploader(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const verified = await verifySupabaseUser(req.headers.authorization);
  if (!verified.ok) {
    res.status(verified.status).json({ error: verified.error, code: 'UNAUTHORIZED' });
    return;
  }

  const [adminCheck, playerCheck, dealerCheck] = await Promise.all([
    verifyActiveAdmin(verified.supabase, verified.user),
    verifyPlayerProfile(verified.supabase, verified.user),
    verifyDealerAccount(verified.supabase, verified.user),
  ]);

  if (playerCheck.isPlayer) {
    res.status(403).json({
      error: 'Game Player accounts are not permitted to upload or modify vehicle images.',
      code: 'PLAYER_ROLE_FORBIDDEN',
    });
    return;
  }

  if (adminCheck.isAdmin) {
    req.auth = {
      user: verified.user,
      token: verified.token,
      authHeader: verified.authHeader,
      supabase: verified.supabase,
      role: 'admin',
      adminRole: adminCheck.role,
    };
    next();
    return;
  }

  if (!dealerCheck.hasAccount || !dealerCheck.dealerId) {
    res.status(403).json({
      error: dealerCheck.reason || 'Authorized dealership or active administrator account required.',
      code: 'DEALER_ROLE_REQUIRED',
    });
    return;
  }

  if (!dealerCheck.isApproved) {
    res.status(403).json({
      error: dealerCheck.reason || 'Approved dealership status is required before uploading vehicle images.',
      code: 'DEALER_APPROVAL_REQUIRED',
    });
    return;
  }

  req.auth = {
    user: verified.user,
    token: verified.token,
    authHeader: verified.authHeader,
    supabase: verified.supabase,
    role: 'dealer',
    dealerId: dealerCheck.dealerId,
    dealerBusinessName: dealerCheck.businessName,
    dealerAccountStatus: dealerCheck.accountStatus,
    dealerApproved: true,
  };
  next();
}

function sanitizeSegment(value: string): string {
  return (value || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export interface TargetVehicleAuthResult {
  ok: true;
  folderDealerId: string;
  isExistingVehicle: boolean;
  existingCar: Record<string, any> | null;
}

export interface TargetVehicleAuthError {
  ok: false;
  status: number;
  code: string;
  error: string;
}

export async function authorizeVehicleTarget(params: {
  actor: AuthorizedVehicleImageActor;
  vehicleId: string;
  mode?: string;
  requestedDealerId?: string;
  lookupClient: SupabaseClient;
}): Promise<TargetVehicleAuthResult | TargetVehicleAuthError> {
  const cleanVehicleId = (params.vehicleId || '').trim();
  if (!VALID_VEHICLE_ID_REGEX.test(cleanVehicleId)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_VEHICLE_ID',
      error: 'A valid vehicle identifier is required.',
    };
  }

  const { data: existingCar, error: carLookupError } = await params.lookupClient
    .from('cars')
    .select('id, dealer_id, gallery_image_1_url, gallery_image_2_url')
    .eq('id', cleanVehicleId)
    .maybeSingle();

  if (carLookupError) {
    return {
      ok: false,
      status: 500,
      code: 'VEHICLE_LOOKUP_FAILED',
      error: 'Unable to verify vehicle ownership at this time.',
    };
  }

  if (existingCar) {
    const ownerDealerId = String((existingCar as any).dealer_id || '').trim();
    if (params.actor.role === 'dealer') {
      if (!params.actor.dealerId || ownerDealerId !== String(params.actor.dealerId)) {
        return {
          ok: false,
          status: 403,
          code: 'VEHICLE_OWNERSHIP_REQUIRED',
          error: 'You do not have permission to upload or modify images for another dealership’s vehicle.',
        };
      }
    }

    const folderDealerId = sanitizeSegment(ownerDealerId || params.actor.dealerId || 'admin');
    return {
      ok: true,
      folderDealerId: folderDealerId || 'admin',
      isExistingVehicle: true,
      existingCar: existingCar as Record<string, any>,
    };
  }

  if (params.mode === 'edit') {
    return {
      ok: false,
      status: 404,
      code: 'VEHICLE_NOT_FOUND',
      error: 'The selected vehicle listing could not be found.',
    };
  }

  // New draft vehicle upload: Dealers are strictly pinned to their own dealer_id folder.
  if (params.actor.role === 'dealer') {
    const safeDealerFolder = sanitizeSegment(params.actor.dealerId || '');
    if (!safeDealerFolder) {
      return {
        ok: false,
        status: 403,
        code: 'DEALER_ROLE_REQUIRED',
        error: 'Valid dealership identifier is required.',
      };
    }
    return {
      ok: true,
      folderDealerId: safeDealerFolder,
      isExistingVehicle: false,
      existingCar: null,
    };
  }

  const requestedFolder = sanitizeSegment(params.requestedDealerId || '');
  return {
    ok: true,
    folderDealerId: requestedFolder || 'admin',
    isExistingVehicle: false,
    existingCar: null,
  };
}

async function loadExistingVehicleImages(
  client: SupabaseClient,
  vehicleId: string,
  existingCar: Record<string, any> | null
): Promise<Array<{ id?: string; position: number; image_url: string; storage_path?: string | null }>> {
  const byPosition = new Map<number, { id?: string; position: number; image_url: string; storage_path?: string | null }>();

  try {
    const { data, error } = await client
      .from('car_images')
      .select('id, image_url, storage_path, position')
      .eq('car_id', vehicleId)
      .order('position', { ascending: true });

    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const pos = Number((row as any).position);
        const url = String((row as any).image_url || '').trim();
        if (Number.isInteger(pos) && pos >= 1 && pos <= MAX_VEHICLE_IMAGES && url) {
          byPosition.set(pos, {
            id: (row as any).id ? String((row as any).id) : undefined,
            position: pos,
            image_url: url,
            storage_path: (row as any).storage_path || null,
          });
        }
      }
    } else if (error && String(error.message || '').toLowerCase().includes('storage_path')) {
      const { data: fallbackRows } = await client
        .from('car_images')
        .select('id, image_url, position')
        .eq('car_id', vehicleId)
        .order('position', { ascending: true });
      if (Array.isArray(fallbackRows)) {
        for (const row of fallbackRows) {
          const pos = Number((row as any).position);
          const url = String((row as any).image_url || '').trim();
          if (Number.isInteger(pos) && pos >= 1 && pos <= MAX_VEHICLE_IMAGES && url) {
            byPosition.set(pos, {
              id: (row as any).id ? String((row as any).id) : undefined,
              position: pos,
              image_url: url,
            });
          }
        }
      }
    }
  } catch {
    // non-fatal fallback below
  }

  const img1 = String(existingCar?.gallery_image_1_url || '').trim();
  const img2 = String(existingCar?.gallery_image_2_url || '').trim();
  if (img1 && !byPosition.has(1)) {
    byPosition.set(1, { position: 1, image_url: img1 });
  }
  if (img2 && !byPosition.has(2)) {
    byPosition.set(2, { position: 2, image_url: img2 });
  }

  return Array.from(byPosition.values()).sort((a, b) => a.position - b.position);
}

async function persistVehicleSlotImage(params: {
  adminClient: SupabaseClient;
  vehicleId: string;
  position: number;
  publicUrl: string;
  storagePath?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { adminClient, vehicleId, position, publicUrl, storagePath } = params;

  if (position === 1 || position === 2) {
    const column = position === 2 ? 'gallery_image_2_url' : 'gallery_image_1_url';
    const { error: carUpdateError } = await adminClient
      .from('cars')
      .update({
        [column]: publicUrl,
        updated_at: new Date().toISOString(),
      })
      .eq('id', vehicleId);

    if (carUpdateError) {
      return {
        ok: false,
        error: carUpdateError.message || 'Failed to update vehicle image record.',
      };
    }
  }

  try {
    const delRes = await adminClient
      .from('car_images')
      .delete()
      .eq('car_id', vehicleId)
      .eq('position', position);

    if (delRes?.error && position > 2) {
      return {
        ok: false,
        error: delRes.error.message || 'Failed to clear previous gallery photo slot.',
      };
    }

    if (publicUrl) {
      const insertPayload: Record<string, any> = {
        id: crypto.randomUUID(),
        car_id: vehicleId,
        image_url: publicUrl,
        storage_path: storagePath || null,
        position,
        is_primary: position === 1,
      };
      let insRes = await adminClient.from('car_images').insert(insertPayload);
      if (
        insRes?.error &&
        String(insRes.error.message || '').toLowerCase().includes('storage_path')
      ) {
        delete insertPayload.storage_path;
        insRes = await adminClient.from('car_images').insert(insertPayload);
      }
      if (insRes?.error) {
        if (position > 2) {
          return {
            ok: false,
            error: insRes.error.message || 'Failed to attach gallery photo to vehicle.',
          };
        }
        console.warn('[vehicleImages] Non-fatal car_images sync notice:', insRes.error);
      }
    }
  } catch (err: any) {
    if (position > 2) {
      return {
        ok: false,
        error: err?.message || 'Failed to persist gallery photo.',
      };
    }
    console.warn('[vehicleImages] Non-fatal car_images sync notice:', err);
  }

  return { ok: true };
}

export async function processAndStoreVehicleImage(params: {
  rawBuffer: Buffer;
  actor: AuthorizedVehicleImageActor;
  vehicleId: string;
  slot: VehicleImageSlot;
  position?: number;
  mode?: string;
  requestedDealerId?: string;
  previousUrl?: string | null;
  adminClient: SupabaseClient | null;
}): Promise<{
  status: number;
  body: Record<string, any>;
}> {
  const slotResolution = resolveVehicleImageSlot(params.slot, params.position);
  if (slotResolution.ok === false) {
    return {
      status: 400,
      body: { error: slotResolution.error, code: slotResolution.code },
    };
  }
  const { position, filePrefix } = slotResolution.resolved;

  const lookupClient = params.adminClient ?? params.actor.supabase;
  const authTarget = await authorizeVehicleTarget({
    actor: params.actor,
    vehicleId: params.vehicleId,
    mode: params.mode,
    requestedDealerId: params.requestedDealerId,
    lookupClient,
  });

  if (authTarget.ok === false) {
    return {
      status: authTarget.status,
      body: { error: authTarget.error, code: authTarget.code },
    };
  }

  let existingImages: Array<{ id?: string; position: number; image_url: string; storage_path?: string | null }> = [];
  if (authTarget.isExistingVehicle) {
    existingImages = await loadExistingVehicleImages(lookupClient, params.vehicleId.trim(), authTarget.existingCar);
    const alreadyOccupyingPosition = existingImages.some((img) => img.position === position);
    if (!alreadyOccupyingPosition && existingImages.length >= MAX_VEHICLE_IMAGES) {
      return {
        status: 400,
        body: {
          error: `Maximum of ${MAX_VEHICLE_IMAGES} images allowed per vehicle listing.`,
          code: 'MAX_IMAGES_EXCEEDED',
        },
      };
    }
  }

  // 1. Validate, decode, strip metadata & re-encode strictly to WebP on server BEFORE touching Storage or credentials
  let processed;
  try {
    processed = await validateAndReencodeVehicleImage(params.rawBuffer);
  } catch (err: any) {
    if (err instanceof VehicleImageSecurityError) {
      return {
        status: err.statusCode,
        body: { error: err.message, code: err.code },
      };
    }
    return {
      status: 400,
      body: {
        error: 'Unable to validate or process the uploaded image.',
        code: 'DECODE_FAILED',
      },
    };
  }

  if (!params.adminClient) {
    return {
      status: 503,
      body: {
        error:
          'Server storage credentials (SUPABASE_SERVICE_ROLE_KEY) must be configured to upload verified vehicle images.',
        code: 'SERVER_STORAGE_CREDENTIALS_MISSING',
      },
    };
  }

  // 2. Upload newly generated UUID-named WebP file into Storage (never overwrites old image prematurely)
  const cleanVehicleId = sanitizeSegment(params.vehicleId);
  const generatedFileName = `${filePrefix}-${crypto.randomUUID()}.${processed.extension}`;
  const storagePath = authTarget.isExistingVehicle
    ? `${authTarget.folderDealerId}/${cleanVehicleId}/${generatedFileName}`
    : `${authTarget.folderDealerId}/drafts/${cleanVehicleId}/${generatedFileName}`;

  const { error: uploadError } = await params.adminClient.storage
    .from(VEHICLE_IMAGES_BUCKET)
    .upload(storagePath, processed.buffer, {
      contentType: processed.mimeType,
      cacheControl: '31536000',
      upsert: false,
    });

  if (uploadError) {
    return {
      status: 502,
      body: {
        error: uploadError.message || 'Failed to store validated image in Storage.',
        code: 'STORAGE_UPLOAD_FAILED',
      },
    };
  }

  const { data: publicUrlData } = params.adminClient.storage
    .from(VEHICLE_IMAGES_BUCKET)
    .getPublicUrl(storagePath);

  const publicUrl = publicUrlData?.publicUrl || '';
  if (!publicUrl) {
    await params.adminClient.storage.from(VEHICLE_IMAGES_BUCKET).remove([storagePath]).catch(() => {});
    return {
      status: 500,
      body: {
        error: 'Validated photo was uploaded, but its public URL could not be resolved.',
        code: 'PUBLIC_URL_RESOLUTION_FAILED',
      },
    };
  }

  const matchedExistingSlot = existingImages.find((img) => img.position === position);
  const existingPreviousUrl = authTarget.isExistingVehicle
    ? matchedExistingSlot?.image_url ||
      (position === 2
        ? authTarget.existingCar?.gallery_image_2_url
        : position === 1
        ? authTarget.existingCar?.gallery_image_1_url
        : null) ||
      params.previousUrl
    : params.previousUrl;

  // 3. If editing an existing vehicle, update the DB record BEFORE deleting the old image
  if (authTarget.isExistingVehicle) {
    const dbSync = await persistVehicleSlotImage({
      adminClient: params.adminClient,
      vehicleId: cleanVehicleId,
      position,
      publicUrl,
      storagePath,
    });

    if (dbSync.ok === false) {
      // Roll back newly uploaded object cleanly so failed replacements leave old record intact
      await params.adminClient.storage.from(VEHICLE_IMAGES_BUCKET).remove([storagePath]).catch(() => {});
      return {
        status: 500,
        body: {
          error: dbSync.error,
          code: 'VEHICLE_RECORD_UPDATE_FAILED',
        },
      };
    }
  }

  // 4. Only after new upload (and DB update) succeeded, remove previous Storage object inside same dealer folder
  const previousStoragePath =
    matchedExistingSlot?.storage_path || extractVehicleImageStoragePath(existingPreviousUrl);
  if (
    previousStoragePath &&
    previousStoragePath !== storagePath &&
    previousStoragePath.startsWith(`${authTarget.folderDealerId}/`)
  ) {
    await params.adminClient.storage
      .from(VEHICLE_IMAGES_BUCKET)
      .remove([previousStoragePath])
      .catch((err) => {
        console.warn('[vehicleImages] Non-fatal previous image cleanup notice:', err);
      });
  }

  return {
    status: 200,
    body: {
      publicUrl,
      storagePath,
      position,
      originalSizeBytes: processed.originalBytes,
      optimizedSizeBytes: processed.outputBytes,
      width: processed.width,
      height: processed.height,
      mimeType: processed.mimeType,
    },
  };
}

const router = Router();

router.post(
  '/upload',
  requireVehicleImageUploader,
  vehicleImageUploadLimiter,
  (req: Request, res: Response, next: NextFunction) => {
    uploadMiddleware.single('file')(req, res, (err: any) => {
      if (!err) {
        next();
        return;
      }
      if (err?.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          error: `Raw image upload exceeds the ${Math.round(MAX_RAW_UPLOAD_BYTES / (1024 * 1024))} MB limit.`,
          code: 'RAW_FILE_TOO_LARGE',
        });
        return;
      }
      res.status(400).json({
        error: err?.message || 'Invalid multipart image upload request.',
        code: 'INVALID_MULTIPART_UPLOAD',
      });
    });
  },
  async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth;
    if (!auth?.user || !auth.supabase || (auth.role !== 'dealer' && auth.role !== 'admin')) {
      res.status(403).json({ error: 'Authorized dealership session required.', code: 'FORBIDDEN' });
      return;
    }

    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file || !Buffer.isBuffer(file.buffer)) {
      res.status(400).json({ error: 'Image file is required.', code: 'EMPTY_FILE' });
      return;
    }

    const slot = String(req.body?.slot || '') as VehicleImageSlot;
    const position = req.body?.position;
    const vehicleId = String(req.body?.vehicleId || '');
    const mode = req.body?.mode ? String(req.body.mode) : undefined;
    const requestedDealerId = req.body?.dealerId ? String(req.body.dealerId) : undefined;
    const previousUrl = req.body?.previousUrl ? String(req.body.previousUrl) : null;

    const result = await processAndStoreVehicleImage({
      rawBuffer: file.buffer,
      actor: {
        userId: auth.user.id,
        role: auth.role,
        dealerId: auth.dealerId,
        supabase: auth.supabase,
      },
      vehicleId,
      slot,
      position,
      mode,
      requestedDealerId,
      previousUrl,
      adminClient: getSupabaseAdminClient(),
    });

    res.status(result.status).json(result.body);
  }
);

router.post(
  '/import-url',
  requireVehicleImageUploader,
  vehicleImageUploadLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth;
    if (!auth?.user || !auth.supabase || (auth.role !== 'dealer' && auth.role !== 'admin')) {
      res.status(403).json({ error: 'Authorized dealership session required.', code: 'FORBIDDEN' });
      return;
    }

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const slot = String(req.body?.slot || '') as VehicleImageSlot;
    const position = req.body?.position;
    const vehicleId = String(req.body?.vehicleId || '');
    const mode = req.body?.mode ? String(req.body.mode) : undefined;
    const requestedDealerId = req.body?.dealerId ? String(req.body.dealerId) : undefined;
    const previousUrl = req.body?.previousUrl ? String(req.body.previousUrl) : null;

    const slotCheck = resolveVehicleImageSlot(slot, position);
    if (slotCheck.ok === false) {
      res.status(400).json({
        error: slotCheck.error,
        code: slotCheck.code,
      });
      return;
    }

    // Verify ownership/role BEFORE making any outbound network call
    const adminClient = getSupabaseAdminClient();
    const authTarget = await authorizeVehicleTarget({
      actor: {
        userId: auth.user.id,
        role: auth.role,
        dealerId: auth.dealerId,
        supabase: auth.supabase,
      },
      vehicleId,
      mode,
      requestedDealerId,
      lookupClient: adminClient ?? auth.supabase,
    });

    if (authTarget.ok === false) {
      res.status(authTarget.status).json({ error: authTarget.error, code: authTarget.code });
      return;
    }

    if (authTarget.isExistingVehicle) {
      const existingImages = await loadExistingVehicleImages(
        adminClient ?? auth.supabase,
        vehicleId.trim(),
        authTarget.existingCar
      );
      const alreadyOccupying = existingImages.some((i) => i.position === slotCheck.resolved.position);
      if (!alreadyOccupying && existingImages.length >= MAX_VEHICLE_IMAGES) {
        res.status(400).json({
          error: `Maximum of ${MAX_VEHICLE_IMAGES} images allowed per vehicle listing.`,
          code: 'MAX_IMAGES_EXCEEDED',
        });
        return;
      }
    }

    let fetchedBuffer: Buffer;
    try {
      const remote = await fetchSafeRemoteImageBuffer(rawUrl);
      fetchedBuffer = remote.buffer;
    } catch (err: any) {
      if (err instanceof VehicleImageSecurityError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({
        error: 'Unable to fetch the remote image URL safely.',
        code: 'REMOTE_IMAGE_FETCH_FAILED',
      });
      return;
    }

    const result = await processAndStoreVehicleImage({
      rawBuffer: fetchedBuffer,
      actor: {
        userId: auth.user.id,
        role: auth.role,
        dealerId: auth.dealerId,
        supabase: auth.supabase,
      },
      vehicleId,
      slot,
      position,
      mode,
      requestedDealerId,
      previousUrl,
      adminClient,
    });

    res.status(result.status).json(result.body);
  }
);

router.delete(
  '/',
  requireVehicleImageUploader,
  vehicleImageUploadLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth;
    if (!auth?.user || !auth.supabase || (auth.role !== 'dealer' && auth.role !== 'admin')) {
      res.status(403).json({ error: 'Authorized dealership session required.', code: 'FORBIDDEN' });
      return;
    }

    const adminClient = getSupabaseAdminClient();
    if (!adminClient) {
      res.status(503).json({
        error: 'Server storage credentials (SUPABASE_SERVICE_ROLE_KEY) must be configured.',
        code: 'SERVER_STORAGE_CREDENTIALS_MISSING',
      });
      return;
    }

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const rawPath = typeof req.body?.storagePath === 'string' ? req.body.storagePath : '';
    const vehicleId = typeof req.body?.vehicleId === 'string' ? req.body.vehicleId.trim() : '';
    const rawSlot = typeof req.body?.slot === 'string' ? req.body.slot : undefined;
    const rawPosition = req.body?.position;

    const storagePath = rawPath.trim() || extractVehicleImageStoragePath(rawUrl) || '';
    if (!storagePath || storagePath.includes('..') || storagePath.includes('\\')) {
      res.status(400).json({ error: 'Valid storage path is required.', code: 'INVALID_STORAGE_PATH' });
      return;
    }

    if (auth.role === 'dealer') {
      const safeDealerFolder = sanitizeSegment(auth.dealerId || '');
      if (!safeDealerFolder || !storagePath.startsWith(`${safeDealerFolder}/`)) {
        res.status(403).json({
          error: 'You can only remove images inside your own dealership folder.',
          code: 'VEHICLE_OWNERSHIP_REQUIRED',
        });
        return;
      }
    }

    if (vehicleId && VALID_VEHICLE_ID_REGEX.test(vehicleId)) {
      const authTarget = await authorizeVehicleTarget({
        actor: {
          userId: auth.user.id,
          role: auth.role,
          dealerId: auth.dealerId,
          supabase: auth.supabase,
        },
        vehicleId,
        mode: 'edit',
        lookupClient: adminClient,
      });

      if (authTarget.ok === false && authTarget.code === 'VEHICLE_OWNERSHIP_REQUIRED') {
        res.status(403).json({ error: authTarget.error, code: authTarget.code });
        return;
      }

      if (authTarget.ok && authTarget.isExistingVehicle) {
        const slotCheck = resolveVehicleImageSlot(rawSlot, rawPosition);
        const existingImages = await loadExistingVehicleImages(adminClient, vehicleId, authTarget.existingCar);
        const remaining = existingImages.filter((item) => {
          if (rawUrl && item.image_url === rawUrl.trim()) return false;
          if (item.storage_path && item.storage_path === storagePath) return false;
          if (extractVehicleImageStoragePath(item.image_url) === storagePath) return false;
          if (slotCheck.ok && item.position === slotCheck.resolved.position && !rawUrl) return false;
          return true;
        });

        await adminClient.from('car_images').delete().eq('car_id', vehicleId);
        for (let idx = 0; idx < remaining.length; idx += 1) {
          const item = remaining[idx];
          const insertRow: Record<string, any> = {
            id: crypto.randomUUID(),
            car_id: vehicleId,
            image_url: item.image_url,
            storage_path: item.storage_path || extractVehicleImageStoragePath(item.image_url) || null,
            position: idx + 1,
            is_primary: idx === 0,
          };
          const ins = await adminClient.from('car_images').insert(insertRow);
          if (ins.error && String(ins.error.message || '').toLowerCase().includes('storage_path')) {
            delete insertRow.storage_path;
            await adminClient.from('car_images').insert(insertRow);
          }
        }

        await adminClient
          .from('cars')
          .update({
            gallery_image_1_url: remaining[0]?.image_url || '',
            gallery_image_2_url: remaining[1]?.image_url || '',
            updated_at: new Date().toISOString(),
          })
          .eq('id', vehicleId);
      }
    }

    const { error: removeError } = await adminClient.storage
      .from(VEHICLE_IMAGES_BUCKET)
      .remove([storagePath]);

    if (removeError) {
      res.status(502).json({
        error: removeError.message || 'Failed to delete vehicle image from Storage.',
        code: 'STORAGE_DELETE_FAILED',
      });
      return;
    }

    res.json({ deleted: true, storagePath });
  }
);

export const vehicleImagesRouter = router;
