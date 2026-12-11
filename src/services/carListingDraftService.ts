import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { generateUuid, MAX_VEHICLE_IMAGES } from '../utils/carMedia';

export const CAR_LISTING_STEPS = [
  { step: 1, key: 'vehicle_info', label: 'Vehicle Information' },
  { step: 2, key: 'pricing_location', label: 'Pricing & Location' },
  { step: 3, key: 'description', label: 'Vehicle Description' },
  { step: 4, key: 'photos_video', label: 'Photos & Video' },
  { step: 5, key: 'review_submit', label: 'Review & Submit' },
] as const;

export const CAR_LISTING_TOTAL_STEPS = CAR_LISTING_STEPS.length;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DRAFT_ID_PREFIX = 'manifold_car_draft_id';
const DRAFT_CACHE_PREFIX = 'manifold_car_draft_cache';

export interface CarListingDraftPayload {
  submissionId?: string;
  brandId: string;
  make: string;
  model: string;
  trim: string;
  year: number;
  typeId: string;
  bodyType: string;
  condition: string;
  mileage: string;
  fuelType: string;
  transmission: string;
  driveType: string;
  engine: string;
  horsepower: string;
  exteriorColor: string;
  interiorColor: string;
  seats: number;
  doors: number;
  price: string;
  previousPrice: string;
  minimumPrice?: string;
  location: string;
  state: string;
  description: string;
  youtubeUrl: string;
  youtubeTitle: string;
  image1Url: string;
  image2Url: string;
  images?: string[];
}

export interface CarListingDraftSnapshot {
  draftId: string;
  userId: string;
  dealerId: string | null;
  sourceCarId: string | null;
  currentStep: number;
  payload: CarListingDraftPayload;
  status: 'active' | 'published';
  updatedAt: string;
  createdAt?: string;
  pendingSync?: boolean;
}

export type DraftAutosaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface DraftAutosaveState {
  status: DraftAutosaveStatus;
  lastSavedAt: string | null;
  errorMessage: string | null;
  isOfflinePending: boolean;
  pendingRetryCount: number;
}

export interface DraftStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): DraftStorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore storage access issues
  }
  return null;
}

function buildScopeKey(sourceCarId?: string | null): string {
  const clean = typeof sourceCarId === 'string' ? sourceCarId.trim() : '';
  return clean ? `edit:${clean}` : 'new';
}

export function getDraftIdStorageKey(userId: string, sourceCarId?: string | null): string {
  return `${DRAFT_ID_PREFIX}:${userId}:${buildScopeKey(sourceCarId)}`;
}

export function getDraftCacheStorageKey(userId: string, sourceCarId?: string | null): string {
  return `${DRAFT_CACHE_PREFIX}:${userId}:${buildScopeKey(sourceCarId)}`;
}

export function clampDraftStep(step: unknown): number {
  const numeric = Math.round(Number(step));
  if (!Number.isFinite(numeric)) return 1;
  return Math.min(CAR_LISTING_TOTAL_STEPS, Math.max(1, numeric));
}

function sanitizePlainString(value: unknown, maxLength = 4000): string {
  if (typeof value !== 'string') return '';
  return value.slice(0, maxLength);
}

/**
 * Validates and sanitizes image/media URL strings for draft persistence.
 * Strictly strips base64 / data URIs / blob URIs and File objects so JSONB
 * drafts never bloat with raw binary payloads or unuploaded blobs.
 */
export function sanitizePersistedMediaUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^(data|blob|javascript|vbscript):/i.test(trimmed)) {
    return '';
  }
  if (trimmed.length > 2048) {
    return '';
  }
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    return trimmed;
  }
  return '';
}

export function sanitizeCarListingDraftPayload(
  raw: Record<string, unknown> | Partial<CarListingDraftPayload> | null | undefined
): CarListingDraftPayload {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawSubmissionId = typeof src.submissionId === 'string' ? src.submissionId.trim() : '';
  const parsedYear = Number(src.year);
  const parsedSeats = Number(src.seats);
  const parsedDoors = Number(src.doors);

  const hasExplicitImagesArray = Array.isArray(src.images);
  const rawImage1 = sanitizePersistedMediaUrl(src.image1Url);
  const rawImage2 = sanitizePersistedMediaUrl(src.image2Url);
  const seenImages = new Set<string>();
  const sanitizedImages: string[] = [];
  const pushDraftImage = (candidate: unknown) => {
    const clean = sanitizePersistedMediaUrl(candidate);
    if (!clean || seenImages.has(clean) || sanitizedImages.length >= MAX_VEHICLE_IMAGES) return;
    seenImages.add(clean);
    sanitizedImages.push(clean);
  };

  if (hasExplicitImagesArray) {
    (src.images as unknown[]).forEach((item) => pushDraftImage(item));
  } else {
    pushDraftImage(rawImage1);
    pushDraftImage(rawImage2);
  }

  return {
    ...(rawSubmissionId && UUID_REGEX.test(rawSubmissionId) ? { submissionId: rawSubmissionId } : {}),
    brandId: sanitizePlainString(src.brandId, 128).trim(),
    make: sanitizePlainString(src.make, 128),
    model: sanitizePlainString(src.model, 128),
    trim: sanitizePlainString(src.trim, 128),
    year: Number.isFinite(parsedYear) && parsedYear >= 1950 && parsedYear <= 2035 ? parsedYear : 2021,
    typeId: sanitizePlainString(src.typeId, 128).trim(),
    bodyType: sanitizePlainString(src.bodyType, 128),
    condition: sanitizePlainString(src.condition, 64) || 'Foreign Used',
    mileage: sanitizePlainString(src.mileage, 32),
    fuelType: sanitizePlainString(src.fuelType, 64) || 'Petrol',
    transmission: sanitizePlainString(src.transmission, 64) || 'Automatic',
    driveType: sanitizePlainString(src.driveType, 64) || 'AWD',
    engine: sanitizePlainString(src.engine, 128),
    horsepower: sanitizePlainString(src.horsepower, 32),
    exteriorColor: sanitizePlainString(src.exteriorColor, 128),
    interiorColor: sanitizePlainString(src.interiorColor, 128),
    seats: Number.isFinite(parsedSeats) && parsedSeats >= 1 && parsedSeats <= 20 ? parsedSeats : 5,
    doors: Number.isFinite(parsedDoors) && parsedDoors >= 1 && parsedDoors <= 10 ? parsedDoors : 4,
    price: sanitizePlainString(src.price, 64),
    previousPrice: sanitizePlainString(src.previousPrice, 64),
    minimumPrice: sanitizePlainString(src.minimumPrice, 64),
    location: sanitizePlainString(src.location, 256),
    state: sanitizePlainString(src.state, 128) || 'Lagos',
    description: sanitizePlainString(src.description, 15000),
    youtubeUrl: sanitizePersistedMediaUrl(src.youtubeUrl),
    youtubeTitle: sanitizePlainString(src.youtubeTitle, 256),
    image1Url: hasExplicitImagesArray ? sanitizedImages[0] || '' : rawImage1,
    image2Url: hasExplicitImagesArray ? sanitizedImages[1] || '' : rawImage2,
    images: sanitizedImages,
  };
}

export function getDraftFingerprint(currentStep: number, payload: CarListingDraftPayload): string {
  return JSON.stringify({
    step: clampDraftStep(currentStep),
    payload: sanitizeCarListingDraftPayload(payload),
  });
}

export function getOrCreateStableDraftId(params: {
  userId: string;
  sourceCarId?: string | null;
  storage?: DraftStorageLike | null;
}): string {
  const storage = params.storage === undefined ? getDefaultStorage() : params.storage;
  const key = getDraftIdStorageKey(params.userId, params.sourceCarId);

  if (storage && params.userId) {
    try {
      const existing = storage.getItem(key);
      if (existing && UUID_REGEX.test(existing.trim())) {
        return existing.trim();
      }
      const next = generateUuid();
      storage.setItem(key, next);
      return next;
    } catch {
      // fallback below
    }
  }
  return generateUuid();
}

export function setStableDraftId(params: {
  userId: string;
  sourceCarId?: string | null;
  draftId: string;
  storage?: DraftStorageLike | null;
}): void {
  const storage = params.storage === undefined ? getDefaultStorage() : params.storage;
  if (!storage || !params.userId || !UUID_REGEX.test(params.draftId)) return;
  try {
    storage.setItem(getDraftIdStorageKey(params.userId, params.sourceCarId), params.draftId);
  } catch {
    // ignore
  }
}

export function rotateStableDraftId(params: {
  userId: string;
  sourceCarId?: string | null;
  storage?: DraftStorageLike | null;
}): string {
  const storage = params.storage === undefined ? getDefaultStorage() : params.storage;
  const next = generateUuid();
  if (storage && params.userId) {
    try {
      storage.setItem(getDraftIdStorageKey(params.userId, params.sourceCarId), next);
    } catch {
      // ignore
    }
  }
  return next;
}

export function readLocalDraftCache(params: {
  userId: string;
  sourceCarId?: string | null;
  storage?: DraftStorageLike | null;
}): CarListingDraftSnapshot | null {
  const storage = params.storage === undefined ? getDefaultStorage() : params.storage;
  if (!storage || !params.userId) return null;

  try {
    const raw = storage.getItem(getDraftCacheStorageKey(params.userId, params.sourceCarId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.userId !== params.userId) return null;
    if (!parsed.draftId || !UUID_REGEX.test(String(parsed.draftId))) return null;

    return {
      draftId: String(parsed.draftId),
      userId: String(parsed.userId),
      dealerId: parsed.dealerId ? String(parsed.dealerId) : null,
      sourceCarId: parsed.sourceCarId ? String(parsed.sourceCarId) : null,
      currentStep: clampDraftStep(parsed.currentStep),
      payload: sanitizeCarListingDraftPayload(parsed.payload),
      status: parsed.status === 'published' ? 'published' : 'active',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      pendingSync: Boolean(parsed.pendingSync),
    };
  } catch {
    return null;
  }
}

export function writeLocalDraftCache(
  snapshot: CarListingDraftSnapshot,
  storage?: DraftStorageLike | null
): void {
  const targetStorage = storage === undefined ? getDefaultStorage() : storage;
  if (!targetStorage || !snapshot.userId || !snapshot.draftId) return;
  try {
    const sanitized: CarListingDraftSnapshot = {
      ...snapshot,
      currentStep: clampDraftStep(snapshot.currentStep),
      payload: sanitizeCarListingDraftPayload(snapshot.payload),
    };
    targetStorage.setItem(
      getDraftCacheStorageKey(snapshot.userId, snapshot.sourceCarId),
      JSON.stringify(sanitized)
    );
  } catch {
    // ignore quota errors cleanly
  }
}

export function clearLocalDraftCache(params: {
  userId: string;
  sourceCarId?: string | null;
  storage?: DraftStorageLike | null;
}): void {
  const storage = params.storage === undefined ? getDefaultStorage() : params.storage;
  if (!storage || !params.userId) return;
  try {
    storage.removeItem(getDraftCacheStorageKey(params.userId, params.sourceCarId));
  } catch {
    // ignore
  }
}

function parseTimestampMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Compares remote Supabase draft, local pending backup, and optional persisted car baseline timestamp.
 * Guarantees newer edits are NEVER overwritten by stale initial values or stale remote snapshots.
 */
export function choosePreferredDraft(params: {
  remoteDraft: CarListingDraftSnapshot | null;
  localDraft: CarListingDraftSnapshot | null;
  baselineCarUpdatedAt?: string | null;
}): {
  chosen: CarListingDraftSnapshot | null;
  source: 'remote' | 'local' | 'none';
  needsBackgroundSync: boolean;
} {
  const { remoteDraft, localDraft, baselineCarUpdatedAt } = params;
  const remoteMs = parseTimestampMs(remoteDraft?.updatedAt);
  const localMs = parseTimestampMs(localDraft?.updatedAt);
  const baselineMs = parseTimestampMs(baselineCarUpdatedAt);

  let chosen: CarListingDraftSnapshot | null = null;
  let source: 'remote' | 'local' | 'none' = 'none';
  let needsBackgroundSync = false;

  if (remoteDraft && localDraft) {
    if (localMs > remoteMs && (localDraft.pendingSync || localMs - remoteMs > 100)) {
      chosen = localDraft;
      source = 'local';
      needsBackgroundSync = true;
    } else {
      chosen = remoteDraft;
      source = 'remote';
      needsBackgroundSync = false;
    }
  } else if (remoteDraft) {
    chosen = remoteDraft;
    source = 'remote';
  } else if (localDraft) {
    chosen = localDraft;
    source = 'local';
    needsBackgroundSync = Boolean(localDraft.pendingSync);
  }

  // If editing an existing car whose DB record was modified strictly after this draft
  // AND there are no unsynced local edits, respect the newer canonical DB car record.
  if (chosen && baselineMs > 0) {
    const chosenMs = parseTimestampMs(chosen.updatedAt);
    if (chosenMs > 0 && chosenMs < baselineMs && !chosen.pendingSync) {
      return { chosen: null, source: 'none', needsBackgroundSync: false };
    }
  }

  return { chosen, source, needsBackgroundSync };
}

function mapDbRowToDraftSnapshot(row: any): CarListingDraftSnapshot {
  return {
    draftId: String(row.draft_id),
    userId: String(row.user_id),
    dealerId: row.dealer_id ? String(row.dealer_id) : null,
    sourceCarId: row.source_car_id ? String(row.source_car_id) : null,
    currentStep: clampDraftStep(row.current_step),
    payload: sanitizeCarListingDraftPayload(row.payload),
    status: row.status === 'published' ? 'published' : 'active',
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : new Date().toISOString(),
    pendingSync: false,
  };
}

export interface SaveDraftInput {
  draftId: string;
  userId: string;
  dealerId?: string | null;
  sourceCarId?: string | null;
  currentStep: number;
  payload: Partial<CarListingDraftPayload>;
  updatedAt?: string;
}

export async function saveCarListingDraftToSupabase(
  input: SaveDraftInput,
  client: any = supabase
): Promise<{ draft: CarListingDraftSnapshot | null; error: string | null }> {
  if (!isSupabaseConfigured && client === supabase) {
    return { draft: null, error: 'Supabase is not configured.' };
  }
  if (!input.userId || !UUID_REGEX.test(input.draftId)) {
    return { draft: null, error: 'Missing valid draft identity.' };
  }

  const sanitizedPayload = sanitizeCarListingDraftPayload(input.payload);
  const clampedStep = clampDraftStep(input.currentStep);
  const nowIso = input.updatedAt || new Date().toISOString();

  const row = {
    draft_id: input.draftId,
    user_id: input.userId,
    dealer_id: input.dealerId ? String(input.dealerId) : null,
    source_car_id: input.sourceCarId ? String(input.sourceCarId) : null,
    current_step: clampedStep,
    payload: sanitizedPayload,
    status: 'active',
    updated_at: nowIso,
  };

  try {
    const { data, error } = await client
      .from('car_listing_drafts')
      .upsert(row, { onConflict: 'user_id,draft_id' })
      .select('*')
      .single();

    if (error) {
      return {
        draft: null,
        error: error.message || 'Failed to persist listing draft.',
      };
    }

    if (!data) {
      return {
        draft: {
          draftId: input.draftId,
          userId: input.userId,
          dealerId: row.dealer_id,
          sourceCarId: row.source_car_id,
          currentStep: clampedStep,
          payload: sanitizedPayload,
          status: 'active',
          updatedAt: nowIso,
          pendingSync: false,
        },
        error: null,
      };
    }

    return {
      draft: mapDbRowToDraftSnapshot(data),
      error: null,
    };
  } catch (err: any) {
    return {
      draft: null,
      error: err?.message || 'Network error while saving listing draft.',
    };
  }
}

export async function loadCarListingDraftFromSupabase(
  params: {
    userId: string;
    sourceCarId?: string | null;
    draftId?: string | null;
  },
  client: any = supabase
): Promise<{ draft: CarListingDraftSnapshot | null; error: string | null }> {
  if ((!isSupabaseConfigured && client === supabase) || !params.userId) {
    return { draft: null, error: null };
  }

  try {
    let query = client
      .from('car_listing_drafts')
      .select('*')
      .eq('user_id', params.userId)
      .eq('status', 'active');

    if (params.sourceCarId) {
      query = query.eq('source_car_id', params.sourceCarId);
    } else {
      query = query.is('source_car_id', null);
    }

    const { data, error } = await query
      .order('updated_at', { ascending: false })
      .limit(1);

    if (error) {
      return { draft: null, error: error.message || 'Unable to load saved draft.' };
    }

    const rows = Array.isArray(data) ? data : data ? [data] : [];
    if (rows.length === 0) {
      return { draft: null, error: null };
    }

    return {
      draft: mapDbRowToDraftSnapshot(rows[0]),
      error: null,
    };
  } catch (err: any) {
    return { draft: null, error: err?.message || 'Unable to load saved draft.' };
  }
}

export async function loadAndReconcileListingDraft(
  params: {
    userId: string;
    sourceCarId?: string | null;
    baselineCarUpdatedAt?: string | null;
    storage?: DraftStorageLike | null;
  },
  client: any = supabase
): Promise<{
  draft: CarListingDraftSnapshot | null;
  draftId: string;
  source: 'remote' | 'local' | 'none';
  needsBackgroundSync: boolean;
}> {
  const storage = params.storage === undefined ? getDefaultStorage() : params.storage;
  const fallbackDraftId = getOrCreateStableDraftId({
    userId: params.userId,
    sourceCarId: params.sourceCarId,
    storage,
  });

  const localDraft = readLocalDraftCache({
    userId: params.userId,
    sourceCarId: params.sourceCarId,
    storage,
  });

  const { draft: remoteDraft } = await loadCarListingDraftFromSupabase(
    {
      userId: params.userId,
      sourceCarId: params.sourceCarId,
      draftId: fallbackDraftId,
    },
    client
  );

  const reconciled = choosePreferredDraft({
    remoteDraft,
    localDraft,
    baselineCarUpdatedAt: params.baselineCarUpdatedAt,
  });

  const resolvedDraftId = reconciled.chosen?.draftId || fallbackDraftId;
  if (reconciled.chosen?.draftId) {
    setStableDraftId({
      userId: params.userId,
      sourceCarId: params.sourceCarId,
      draftId: reconciled.chosen.draftId,
      storage,
    });
  }

  return {
    draft: reconciled.chosen,
    draftId: resolvedDraftId,
    source: reconciled.source,
    needsBackgroundSync: reconciled.needsBackgroundSync,
  };
}

export async function cleanupCarListingDraftAfterPublish(
  params: {
    userId: string;
    draftId: string;
    sourceCarId?: string | null;
    storage?: DraftStorageLike | null;
    keepCompletedRecord?: boolean;
  },
  client: any = supabase
): Promise<{ ok: boolean; nextDraftId: string; error: string | null }> {
  const storage = params.storage === undefined ? getDefaultStorage() : params.storage;
  clearLocalDraftCache({
    userId: params.userId,
    sourceCarId: params.sourceCarId,
    storage,
  });
  const nextDraftId = rotateStableDraftId({
    userId: params.userId,
    sourceCarId: params.sourceCarId,
    storage,
  });

  if ((!isSupabaseConfigured && client === supabase) || !params.userId) {
    return { ok: true, nextDraftId, error: null };
  }

  try {
    if (params.keepCompletedRecord) {
      const { error } = await client
        .from('car_listing_drafts')
        .update({ status: 'published', updated_at: new Date().toISOString() })
        .eq('user_id', params.userId)
        .eq('draft_id', params.draftId);
      if (error) {
        return { ok: false, nextDraftId, error: error.message || 'Cleanup warning' };
      }
    } else {
      const { error } = await client
        .from('car_listing_drafts')
        .delete()
        .eq('user_id', params.userId)
        .eq('draft_id', params.draftId);
      if (error) {
        return { ok: false, nextDraftId, error: error.message || 'Cleanup warning' };
      }
    }

    if (params.sourceCarId) {
      await client
        .from('car_listing_drafts')
        .delete()
        .eq('user_id', params.userId)
        .eq('source_car_id', params.sourceCarId)
        .eq('status', 'active');
    }

    return { ok: true, nextDraftId, error: null };
  } catch (err: any) {
    return { ok: false, nextDraftId, error: err?.message || 'Cleanup exception' };
  }
}

export interface AutosaveControllerSnapshot {
  draftId: string;
  userId: string;
  dealerId: string | null;
  sourceCarId: string | null;
  currentStep: number;
  payload: CarListingDraftPayload;
}

export interface CreateAutosaveControllerOptions {
  debounceMs?: number;
  retryDelaysMs?: number[];
  storage?: DraftStorageLike | null;
  persistFn?: (
    input: SaveDraftInput
  ) => Promise<{ draft: CarListingDraftSnapshot | null; error: string | null }>;
  onStateChange?: (state: DraftAutosaveState) => void;
}

/**
 * Concurrency-safe, debounced + immediate autosave controller with serialized queue,
 * monotonic sequence ordering, local crash cache, and automatic failure retries.
 */
export function createCarListingAutosaveController(options: CreateAutosaveControllerOptions = {}) {
  const debounceMs = options.debounceMs ?? 800;
  const retryDelaysMs = options.retryDelaysMs ?? [2000, 5000, 10000];
  const storage = options.storage === undefined ? getDefaultStorage() : options.storage;
  const persistFn = options.persistFn ?? ((input: SaveDraftInput) => saveCarListingDraftToSupabase(input));

  let state: DraftAutosaveState = {
    status: 'idle',
    lastSavedAt: null,
    errorMessage: null,
    isOfflinePending: false,
    pendingRetryCount: 0,
  };

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let latestIssuedSeq = 0;
  let latestAttemptedSeq = 0;
  let lastConfirmedHash = '';
  let inFlightPromise: Promise<boolean> | null = null;
  let queuedSnapshot: { seq: number; snapshot: AutosaveControllerSnapshot } | null = null;
  const peekQueued = (): { seq: number; snapshot: AutosaveControllerSnapshot } | null => queuedSnapshot;
  let disposed = false;

  const emitState = (next: Partial<DraftAutosaveState>) => {
    state = { ...state, ...next };
    options.onStateChange?.(state);
  };

  const clearTimers = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const writeBackup = (snapshot: AutosaveControllerSnapshot, pendingSync: boolean) => {
    writeLocalDraftCache(
      {
        draftId: snapshot.draftId,
        userId: snapshot.userId,
        dealerId: snapshot.dealerId,
        sourceCarId: snapshot.sourceCarId,
        currentStep: clampDraftStep(snapshot.currentStep),
        payload: sanitizeCarListingDraftPayload(snapshot.payload),
        status: 'active',
        updatedAt: new Date().toISOString(),
        pendingSync,
      },
      storage
    );
  };

  const executeQueuedLoop = async (): Promise<boolean> => {
    let lastSuccess = true;

    while (!disposed) {
      const current = peekQueued();
      if (!current) break;
      queuedSnapshot = null;

      const sanitizedPayload = sanitizeCarListingDraftPayload(current.snapshot.payload);
      const clampedStep = clampDraftStep(current.snapshot.currentStep);
      const currentHash = getDraftFingerprint(clampedStep, sanitizedPayload);

      if (currentHash === lastConfirmedHash && !state.isOfflinePending) {
        if (current.seq >= latestIssuedSeq && state.status !== 'saved') {
          emitState({ status: 'saved', errorMessage: null, isOfflinePending: false, pendingRetryCount: 0 });
        }
        continue;
      }

      latestAttemptedSeq = current.seq;
      emitState({ status: 'saving', errorMessage: null });

      const nowIso = new Date().toISOString();
      const result = await persistFn({
        draftId: current.snapshot.draftId,
        userId: current.snapshot.userId,
        dealerId: current.snapshot.dealerId,
        sourceCarId: current.snapshot.sourceCarId,
        currentStep: clampedStep,
        payload: sanitizedPayload,
        updatedAt: nowIso,
      });

      if (disposed) return false;

      // If a newer save was queued while this request was in flight, continue immediately
      // and do NOT prematurely report this older request as the final saved state.
      const pendingAfterAwait = peekQueued();
      if (pendingAfterAwait && pendingAfterAwait.seq > current.seq) {
        if (!result.error && result.draft) {
          lastConfirmedHash = currentHash;
        }
        continue;
      }

      if (result.error || !result.draft) {
        lastSuccess = false;
        writeBackup(current.snapshot, true);
        const nextRetryCount = state.pendingRetryCount + 1;
        emitState({
          status: 'error',
          errorMessage: result.error || 'Unable to sync draft.',
          isOfflinePending: true,
          pendingRetryCount: nextRetryCount,
        });

        const delayIdx = Math.min(nextRetryCount - 1, retryDelaysMs.length - 1);
        const retryDelay = retryDelaysMs[delayIdx];
        if (retryDelay !== undefined && nextRetryCount <= retryDelaysMs.length && !disposed) {
          if (retryTimer) clearTimeout(retryTimer);
          retryTimer = setTimeout(() => {
            if (!disposed) {
              void flushNow(current.snapshot);
            }
          }, retryDelay);
        }
      } else {
        lastSuccess = true;
        lastConfirmedHash = currentHash;
        writeLocalDraftCache({ ...result.draft, pendingSync: false }, storage);
        if (!peekQueued() && current.seq >= latestIssuedSeq) {
          emitState({
            status: 'saved',
            lastSavedAt: result.draft.updatedAt || nowIso,
            errorMessage: null,
            isOfflinePending: false,
            pendingRetryCount: 0,
          });
        }
      }
    }

    return lastSuccess;
  };

  const enqueueAndFlush = (snapshot: AutosaveControllerSnapshot, seq: number): Promise<boolean> => {
    queuedSnapshot = { seq, snapshot };
    if (!inFlightPromise) {
      inFlightPromise = executeQueuedLoop().finally(() => {
        inFlightPromise = null;
      });
    }
    return inFlightPromise;
  };

  const scheduleSave = (snapshot: AutosaveControllerSnapshot) => {
    if (disposed || !snapshot.userId || !snapshot.draftId) return;
    const seq = ++latestIssuedSeq;
    writeBackup(snapshot, true);

    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }

    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (!disposed) {
        void enqueueAndFlush(snapshot, seq);
      }
    }, debounceMs);
  };

  const flushNow = async (snapshot: AutosaveControllerSnapshot): Promise<boolean> => {
    if (disposed || !snapshot.userId || !snapshot.draftId) return false;
    clearTimers();
    const seq = ++latestIssuedSeq;
    writeBackup(snapshot, true);
    return enqueueAndFlush(snapshot, seq);
  };

  const seedSavedHash = (currentStep: number, payload: CarListingDraftPayload, savedAt?: string | null) => {
    lastConfirmedHash = getDraftFingerprint(currentStep, payload);
    if (savedAt) {
      emitState({
        status: 'saved',
        lastSavedAt: savedAt,
        errorMessage: null,
        isOfflinePending: false,
        pendingRetryCount: 0,
      });
    }
  };

  const reset = () => {
    clearTimers();
    queuedSnapshot = null;
    lastConfirmedHash = '';
    latestIssuedSeq = 0;
    latestAttemptedSeq = 0;
    emitState({
      status: 'idle',
      lastSavedAt: null,
      errorMessage: null,
      isOfflinePending: false,
      pendingRetryCount: 0,
    });
  };

  const dispose = () => {
    disposed = true;
    clearTimers();
    queuedSnapshot = null;
  };

  return {
    scheduleSave,
    flushNow,
    seedSavedHash,
    reset,
    dispose,
    getState: () => state,
    getLatestAttemptedSeq: () => latestAttemptedSeq,
  };
}
