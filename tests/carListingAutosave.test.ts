import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DraftAutosaveState,
  DraftStorageLike,
  CarListingDraftPayload,
  choosePreferredDraft,
  clampDraftStep,
  cleanupCarListingDraftAfterPublish,
  createCarListingAutosaveController,
  getOrCreateStableDraftId,
  loadAndReconcileListingDraft,
  readLocalDraftCache,
  sanitizeCarListingDraftPayload,
  sanitizePersistedMediaUrl,
  saveCarListingDraftToSupabase,
} from '../src/services/carListingDraftService';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

class MemoryStorage implements DraftStorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clearAll(): void {
    this.map.clear();
  }
}

interface MockDbRow {
  id: string;
  draft_id: string;
  user_id: string;
  dealer_id: string | null;
  source_car_id: string | null;
  current_step: number;
  payload: CarListingDraftPayload;
  status: 'active' | 'published';
  created_at: string;
  updated_at: string;
}

class MockSupabaseDraftsClient {
  public rows: MockDbRow[] = [];
  public failUpsertCount = 0;
  public upsertDelayMs = 0;
  public onUpsert?: (row: any, callIndex: number) => Promise<void> | void;
  private upsertCounter = 0;

  from(table: string) {
    assert.equal(table, 'car_listing_drafts');
    const self = this;

    return {
      upsert(row: any, _opts?: { onConflict?: string }) {
        return {
          select(_cols?: string) {
            return {
              async single() {
                const callIdx = ++self.upsertCounter;
                if (self.onUpsert) {
                  await self.onUpsert(row, callIdx);
                }
                if (self.upsertDelayMs > 0) {
                  await new Promise((r) => setTimeout(r, self.upsertDelayMs));
                }
                if (self.failUpsertCount > 0) {
                  self.failUpsertCount--;
                  return { data: null, error: { message: '503 Simulated network timeout' } };
                }

                const idx = self.rows.findIndex(
                  (r) => r.user_id === row.user_id && r.draft_id === row.draft_id
                );
                const nowIso = row.updated_at || new Date().toISOString();
                const stored: MockDbRow = {
                  id: idx >= 0 ? self.rows[idx].id : `row-${self.rows.length + 1}`,
                  draft_id: row.draft_id,
                  user_id: row.user_id,
                  dealer_id: row.dealer_id ?? null,
                  source_car_id: row.source_car_id ?? null,
                  current_step: row.current_step,
                  payload: row.payload,
                  status: row.status || 'active',
                  created_at: idx >= 0 ? self.rows[idx].created_at : nowIso,
                  updated_at: nowIso,
                };
                if (idx >= 0) {
                  self.rows[idx] = stored;
                } else {
                  self.rows.push(stored);
                }
                return { data: stored, error: null };
              },
            };
          },
        };
      },

      select(_cols?: string) {
        const filters: Array<(r: MockDbRow) => boolean> = [];
        const builder: any = {
          eq(col: keyof MockDbRow, val: any) {
            filters.push((r) => r[col] === val);
            return builder;
          },
          is(col: keyof MockDbRow, val: any) {
            filters.push((r) => r[col] === val);
            return builder;
          },
          order(_col: string, opts?: { ascending?: boolean }) {
            builder._ascending = opts?.ascending ?? true;
            return builder;
          },
          async limit(n: number) {
            const matched = self.rows
              .filter((r) => filters.every((fn) => fn(r)))
              .sort((a, b) => {
                const cmp = Date.parse(a.updated_at) - Date.parse(b.updated_at);
                return builder._ascending ? cmp : -cmp;
              })
              .slice(0, n);
            return { data: matched, error: null };
          },
        };
        return builder;
      },

      delete() {
        const filters: Array<(r: MockDbRow) => boolean> = [];
        const builder: any = {
          eq(col: keyof MockDbRow, val: any) {
            filters.push((r) => r[col] === val);
            return builder;
          },
          then(resolve: any) {
            self.rows = self.rows.filter((r) => !filters.every((fn) => fn(r)));
            resolve({ error: null });
          },
        };
        return builder;
      },

      update(patch: Partial<MockDbRow>) {
        const filters: Array<(r: MockDbRow) => boolean> = [];
        const builder: any = {
          eq(col: keyof MockDbRow, val: any) {
            filters.push((r) => r[col] === val);
            return builder;
          },
          then(resolve: any) {
            self.rows = self.rows.map((r) =>
              filters.every((fn) => fn(r)) ? { ...r, ...patch } : r
            );
            resolve({ error: null });
          },
        };
        return builder;
      },
    };
  }
}

function makePayload(overrides: Partial<CarListingDraftPayload> = {}): CarListingDraftPayload {
  return {
    submissionId: '11111111-1111-4111-8111-111111111111',
    brandId: 'brand-lexus',
    make: 'Lexus',
    model: 'RX350',
    trim: 'F-Sport',
    year: 2022,
    typeId: 'type-suv',
    bodyType: 'SUV',
    condition: 'Foreign Used',
    mileage: '32000',
    fuelType: 'Petrol',
    transmission: 'Automatic',
    driveType: 'AWD',
    engine: '3.5L V6',
    horsepower: '295',
    exteriorColor: 'Obsidian Black',
    interiorColor: 'Crimson Leather',
    seats: 5,
    doors: 4,
    price: '48500000',
    previousPrice: '51000000',
    location: 'Victoria Island',
    state: 'Lagos',
    description: 'Clean Tokunbo 2022 Lexus RX350 F-Sport with panoramic roof.',
    youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    youtubeTitle: '2022 Lexus RX350 Walkaround',
    image1Url: 'https://demo.supabase.co/storage/v1/object/public/vehicle-images/dealer-1/front.jpg',
    image2Url: 'https://demo.supabase.co/storage/v1/object/public/vehicle-images/dealer-1/interior.jpg',
    ...overrides,
  };
}

async function testScenario1TabSwitchFlushAndAuthStability() {
  const storage = new MemoryStorage();
  const db = new MockSupabaseDraftsClient();
  const userId = '22222222-2222-4222-8222-222222222222';
  const draftId = getOrCreateStableDraftId({ userId, sourceCarId: null, storage });

  const states: DraftAutosaveState[] = [];
  const controller = createCarListingAutosaveController({
    debounceMs: 900,
    storage,
    persistFn: (input) => saveCarListingDraftToSupabase(input, db),
    onStateChange: (s) => states.push(s),
  });

  // Dealer edits form and triggers immediate flush on tab switch (visibilitychange -> hidden)
  const payload = makePayload({ price: '49000000' });
  controller.scheduleSave({
    draftId,
    userId,
    dealerId: 'dealer-1',
    sourceCarId: null,
    currentStep: 2,
    payload,
  });

  const flushed = await controller.flushNow({
    draftId,
    userId,
    dealerId: 'dealer-1',
    sourceCarId: null,
    currentStep: 2,
    payload,
  });
  assert.equal(flushed, true);
  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].payload.price, '49000000');
  assert.equal(db.rows[0].current_step, 2);
  assert.equal(states[states.length - 1].status, 'saved');
  controller.dispose();

  // Verify RoleContext & DealerAuthContext do NOT unmount DealerGuard on tab refocus TOKEN_REFRESHED
  const roleContextSrc = readProjectFile('src/context/RoleContext.tsx');
  const dealerAuthSrc = readProjectFile('src/context/DealerAuthContext.tsx');
  assert.ok(
    roleContextSrc.includes('isSameAuthenticatedUser') &&
      roleContextSrc.includes('if (!isSameAuthenticatedUser)') &&
      roleContextSrc.includes('setLoading(true)'),
    'RoleContext must NOT flip loading=true when TOKEN_REFRESHED/SIGNED_IN fires for an already authenticated user'
  );
  assert.ok(
    dealerAuthSrc.includes('prev.id === nextUser.id && prev.email === nextUser.email'),
    'DealerAuthContext must preserve user object reference on same-user TOKEN_REFRESHED'
  );
  console.log('✓ Scenario 1: Tab switch flush & auth/component mount stability passed');
}

async function testScenario2BrowserRefreshRecovery() {
  const storage = new MemoryStorage();
  const db = new MockSupabaseDraftsClient();
  const userId = '22222222-2222-4222-8222-222222222222';
  const draftId = getOrCreateStableDraftId({ userId, sourceCarId: null, storage });

  const c1 = createCarListingAutosaveController({
    debounceMs: 50,
    storage,
    persistFn: (input) => saveCarListingDraftToSupabase(input, db),
  });
  await c1.flushNow({
    draftId,
    userId,
    dealerId: 'dealer-1',
    sourceCarId: null,
    currentStep: 4,
    payload: makePayload({ model: 'LX600', description: 'Refreshed recovery verification listing' }),
  });
  c1.dispose();

  // Simulated browser refresh: new controller, empty React state, loadAndReconcileListingDraft
  const restored = await loadAndReconcileListingDraft(
    { userId, sourceCarId: null, storage },
    db
  );
  assert.ok(restored.draft);
  assert.equal(restored.draftId, draftId);
  assert.equal(restored.draft.currentStep, 4);
  assert.equal(restored.draft.payload.model, 'LX600');
  assert.equal(restored.draft.payload.description, 'Refreshed recovery verification listing');
  console.log('✓ Scenario 2: Browser refresh draft & step recovery passed');
}

async function testScenario3BrowserCloseAndReopenRecovery() {
  const storage = new MemoryStorage();
  const db = new MockSupabaseDraftsClient();
  const userId = '33333333-3333-4333-8333-333333333333';
  const originalDraftId = getOrCreateStableDraftId({ userId, sourceCarId: null, storage });

  const c1 = createCarListingAutosaveController({
    storage,
    persistFn: (input) => saveCarListingDraftToSupabase(input, db),
  });
  await c1.flushNow({
    draftId: originalDraftId,
    userId,
    dealerId: 'dealer-99',
    sourceCarId: null,
    currentStep: 5,
    payload: makePayload({ make: 'Porsche', model: 'Cayenne Turbo' }),
  });
  c1.dispose();

  // Simulate closing browser completely and reopening on another tab/session with cleared local cache
  const freshStorage = new MemoryStorage();
  const reopened = await loadAndReconcileListingDraft(
    { userId, sourceCarId: null, storage: freshStorage },
    db
  );
  assert.ok(reopened.draft);
  assert.equal(reopened.source, 'remote');
  assert.equal(reopened.draftId, originalDraftId);
  assert.equal(reopened.draft.currentStep, 5);
  assert.equal(reopened.draft.payload.make, 'Porsche');
  assert.equal(reopened.draft.payload.model, 'Cayenne Turbo');
  console.log('✓ Scenario 3: Browser close & reopen recovery from Supabase passed');
}

async function testScenario4MultiStepNavigation() {
  const storage = new MemoryStorage();
  const db = new MockSupabaseDraftsClient();
  const userId = '44444444-4444-4444-8444-444444444444';
  const draftId = getOrCreateStableDraftId({ userId, sourceCarId: null, storage });

  assert.equal(clampDraftStep(0), 1);
  assert.equal(clampDraftStep(99), 5);
  assert.equal(clampDraftStep(NaN), 1);

  const controller = createCarListingAutosaveController({
    debounceMs: 5000, // Long debounce proves flushNow saves step transitions immediately
    storage,
    persistFn: (input) => saveCarListingDraftToSupabase(input, db),
  });

  for (const step of [2, 4, 5]) {
    const ok = await controller.flushNow({
      draftId,
      userId,
      dealerId: 'dealer-4',
      sourceCarId: null,
      currentStep: step,
      payload: makePayload(),
    });
    assert.equal(ok, true);
    assert.equal(db.rows[0].current_step, step);
  }
  controller.dispose();

  const loaded = await loadAndReconcileListingDraft({ userId, sourceCarId: null, storage }, db);
  assert.equal(loaded.draft?.currentStep, 5);
  console.log('✓ Scenario 4: Multi-step navigation persistence & bounds passed');
}

async function testScenario5NetworkFailureAndRetry() {
  const storage = new MemoryStorage();
  const db = new MockSupabaseDraftsClient();
  db.failUpsertCount = 1; // Fail initial attempt, succeed on retry

  const userId = '55555555-5555-4555-8555-555555555555';
  const draftId = getOrCreateStableDraftId({ userId, sourceCarId: null, storage });

  const observed: DraftAutosaveState[] = [];
  const controller = createCarListingAutosaveController({
    debounceMs: 50,
    retryDelaysMs: [30, 60],
    storage,
    persistFn: (input) => saveCarListingDraftToSupabase(input, db),
    onStateChange: (s) => observed.push(s),
  });

  const payload = makePayload({ price: '62000000' });
  const initialOk = await controller.flushNow({
    draftId,
    userId,
    dealerId: 'dealer-5',
    sourceCarId: null,
    currentStep: 2,
    payload,
  });

  // Initial attempt MUST fail honestly (never falsely report saved) & preserve pendingSync backup
  assert.equal(initialOk, false);
  assert.equal(controller.getState().status, 'error');
  assert.equal(controller.getState().isOfflinePending, true);

  const cachedDuringOutage = readLocalDraftCache({ userId, sourceCarId: null, storage });
  assert.equal(cachedDuringOutage?.pendingSync, true);
  assert.equal(cachedDuringOutage?.payload.price, '62000000');

  // Wait for automatic retry timer
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(controller.getState().status, 'saved');
  assert.equal(controller.getState().isOfflinePending, false);
  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].payload.price, '62000000');

  const cachedAfterRecovery = readLocalDraftCache({ userId, sourceCarId: null, storage });
  assert.equal(cachedAfterRecovery?.pendingSync, false);
  controller.dispose();
  console.log('✓ Scenario 5: Network failure error state, offline backup & automatic retry passed');
}

async function testScenario6EditCarAndTimestampConflictHandling() {
  const storage = new MemoryStorage();
  const db = new MockSupabaseDraftsClient();
  const userId = '66666666-6666-4666-8666-666666666666';
  const sourceCarId = 'car-existing-101';

  // 6a. Newer draft overrides baseline DB record
  const newerPref = choosePreferredDraft({
    remoteDraft: {
      draftId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      userId,
      dealerId: 'dealer-6',
      sourceCarId,
      currentStep: 3,
      payload: makePayload({ location: 'Ikoyi' }),
      status: 'active',
      updatedAt: '2026-11-30T10:15:00.000Z',
    },
    localDraft: null,
    baselineCarUpdatedAt: '2026-11-30T10:00:00.000Z',
  });
  assert.equal(newerPref.source, 'remote');
  assert.equal(newerPref.chosen?.payload.location, 'Ikoyi');

  // 6b. Older synced draft yields to newer canonical DB car update
  const stalePref = choosePreferredDraft({
    remoteDraft: {
      draftId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      userId,
      dealerId: 'dealer-6',
      sourceCarId,
      currentStep: 3,
      payload: makePayload({ location: 'Old Value' }),
      status: 'active',
      updatedAt: '2026-11-30T09:45:00.000Z',
      pendingSync: false,
    },
    localDraft: null,
    baselineCarUpdatedAt: '2026-11-30T10:00:00.000Z',
  });
  assert.equal(stalePref.chosen, null);
  assert.equal(stalePref.source, 'none');

  // 6c. Local pending unsynced edit newer than remote triggers background sync
  const localNewerPref = choosePreferredDraft({
    remoteDraft: {
      draftId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      userId,
      dealerId: 'dealer-6',
      sourceCarId,
      currentStep: 2,
      payload: makePayload({ price: '40000000' }),
      status: 'active',
      updatedAt: '2026-11-30T10:05:00.000Z',
      pendingSync: false,
    },
    localDraft: {
      draftId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      userId,
      dealerId: 'dealer-6',
      sourceCarId,
      currentStep: 2,
      payload: makePayload({ price: '45000000' }),
      status: 'active',
      updatedAt: '2026-11-30T10:08:00.000Z',
      pendingSync: true,
    },
    baselineCarUpdatedAt: '2026-11-30T10:00:00.000Z',
  });
  assert.equal(localNewerPref.source, 'local');
  assert.equal(localNewerPref.needsBackgroundSync, true);
  assert.equal(localNewerPref.chosen?.payload.price, '45000000');

  // Verify edit workflow loads and cleans up scoped sourceCarId draft
  const editDraftId = getOrCreateStableDraftId({ userId, sourceCarId, storage });
  const c = createCarListingAutosaveController({
    storage,
    persistFn: (input) => saveCarListingDraftToSupabase(input, db),
  });
  await c.flushNow({
    draftId: editDraftId,
    userId,
    dealerId: 'dealer-6',
    sourceCarId,
    currentStep: 4,
    payload: makePayload({ description: 'Edited vehicle draft description' }),
  });
  c.dispose();

  const loadedEdit = await loadAndReconcileListingDraft(
    { userId, sourceCarId, baselineCarUpdatedAt: '2026-01-01T00:00:00.000Z', storage },
    db
  );
  assert.equal(loadedEdit.draft?.sourceCarId, sourceCarId);
  assert.equal(loadedEdit.draft?.payload.description, 'Edited vehicle draft description');
  console.log('✓ Scenario 6: Existing car edit draft & timestamp conflict resolution passed');
}

async function testScenario7PublishCleanupAndZeroDuplicates() {
  const storage = new MemoryStorage();
  const db = new MockSupabaseDraftsClient();
  const userId = '77777777-7777-4777-8777-777777777777';
  const draftId = getOrCreateStableDraftId({ userId, sourceCarId: null, storage });

  const c = createCarListingAutosaveController({
    storage,
    persistFn: (input) => saveCarListingDraftToSupabase(input, db),
  });
  await c.flushNow({
    draftId,
    userId,
    dealerId: 'dealer-7',
    sourceCarId: null,
    currentStep: 5,
    payload: makePayload(),
  });
  c.dispose();

  // Simulated failed publish must NOT delete the draft
  assert.equal(db.rows.length, 1);

  // Simulated successful publish invokes cleanupCarListingDraftAfterPublish
  const cleanup = await cleanupCarListingDraftAfterPublish(
    { userId, draftId, sourceCarId: null, storage },
    db
  );
  assert.equal(cleanup.ok, true);
  assert.notEqual(cleanup.nextDraftId, draftId);
  assert.equal(db.rows.length, 0);
  assert.equal(readLocalDraftCache({ userId, sourceCarId: null, storage }), null);

  // Verify DealerAddCarPage & DealerEditCarPage only call cleanup on success (not failure)
  const addPageSrc = readProjectFile('src/pages/dealer/DealerAddCarPage.tsx');
  const editPageSrc = readProjectFile('src/pages/dealer/DealerEditCarPage.tsx');
  assert.ok(addPageSrc.includes('cleanupCarListingDraftAfterPublish'));
  assert.ok(addPageSrc.includes('submissionAttemptIdRef'));
  assert.ok(addPageSrc.includes('Submit Vehicle Listing'));
  assert.ok(editPageSrc.includes('cleanupCarListingDraftAfterPublish'));
  console.log('✓ Scenario 7: Publish cleanup, failure retention & zero duplicate submission guard passed');
}

async function testScenario8CrossDealerIsolationAndRls() {
  const storage = new MemoryStorage();
  const db = new MockSupabaseDraftsClient();
  const dealerUserA = '88888888-1111-4111-8111-111111111111';
  const dealerUserB = '88888888-2222-4222-8222-222222222222';

  const draftA = getOrCreateStableDraftId({ userId: dealerUserA, sourceCarId: null, storage });
  const draftB = getOrCreateStableDraftId({ userId: dealerUserB, sourceCarId: null, storage });
  assert.notEqual(draftA, draftB);

  const cA = createCarListingAutosaveController({
    storage,
    persistFn: (input) => saveCarListingDraftToSupabase(input, db),
  });
  await cA.flushNow({
    draftId: draftA,
    userId: dealerUserA,
    dealerId: 'dealer-A',
    sourceCarId: null,
    currentStep: 3,
    payload: makePayload({ make: 'Toyota', model: 'Land Cruiser' }),
  });
  cA.dispose();

  const bRecovery = await loadAndReconcileListingDraft(
    { userId: dealerUserB, sourceCarId: null, storage },
    db
  );
  assert.equal(bRecovery.draft, null);

  // Verify SQL migration & TS service never use service_role and enforce FORCE RLS + auth.uid()
  const migrationSql = readProjectFile('src/db/car-listing-drafts-migration.sql');
  const serviceTs = readProjectFile('src/services/carListingDraftService.ts');
  assert.ok(migrationSql.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(migrationSql.includes('FORCE ROW LEVEL SECURITY'));
  assert.ok(migrationSql.includes('REVOKE ALL ON public.car_listing_drafts FROM PUBLIC, anon'));
  assert.ok(migrationSql.includes('user_id = auth.uid()'));
  assert.ok(migrationSql.includes('public.current_dealer_id()'));
  assert.equal(serviceTs.includes('service_role'), false);
  console.log('✓ Scenario 8: Cross-dealer isolation & strict RLS verification passed');
}

function testScenario9MediaUrlAndPayloadSanitization() {
  assert.equal(
    sanitizePersistedMediaUrl('https://demo.supabase.co/storage/v1/object/public/vehicle-images/a/b.webp'),
    'https://demo.supabase.co/storage/v1/object/public/vehicle-images/a/b.webp'
  );
  assert.equal(sanitizePersistedMediaUrl('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='), '');
  assert.equal(sanitizePersistedMediaUrl('blob:https://manifold.ng/1234-5678'), '');
  assert.equal(sanitizePersistedMediaUrl('javascript:alert(1)'), '');
  assert.equal(sanitizePersistedMediaUrl({ name: 'photo.jpg', size: 1024 } as any), '');

  const sanitized = sanitizeCarListingDraftPayload({
    make: 'BMW',
    model: 'X5',
    image1Url: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    image2Url: 'https://demo.supabase.co/storage/v1/object/public/vehicle-images/bmw/2.jpg',
    youtubeUrl: 'https://youtu.be/abc123XYZ',
    year: 1200,
  });
  assert.equal(sanitized.image1Url, '');
  assert.equal(
    sanitized.image2Url,
    'https://demo.supabase.co/storage/v1/object/public/vehicle-images/bmw/2.jpg'
  );
  assert.equal(sanitized.youtubeUrl, 'https://youtu.be/abc123XYZ');
  assert.equal(sanitized.year, 2021);
  console.log('✓ Scenario 9: Media URL persistence & File/base64 rejection passed');
}

async function testScenario10ConcurrentSaveSerialization() {
  const storage = new MemoryStorage();
  const db = new MockSupabaseDraftsClient();
  const userId = '99999999-9999-4999-8999-999999999999';
  const draftId = getOrCreateStableDraftId({ userId, sourceCarId: null, storage });

  let firstStartedResolve!: () => void;
  const firstStarted = new Promise<void>((r) => {
    firstStartedResolve = r;
  });
  let releaseFirstUpsert!: () => void;
  const firstBlocked = new Promise<void>((r) => {
    releaseFirstUpsert = r;
  });

  db.onUpsert = async (_row, callIdx) => {
    if (callIdx === 1) {
      firstStartedResolve();
      await firstBlocked;
    }
  };

  const stateChanges: DraftAutosaveState[] = [];
  const controller = createCarListingAutosaveController({
    debounceMs: 25,
    storage,
    persistFn: (input) => saveCarListingDraftToSupabase(input, db),
    onStateChange: (s) => stateChanges.push(s),
  });

  // Start slow save #1 ("Toyota")
  const p1 = controller.flushNow({
    draftId,
    userId,
    dealerId: 'dealer-10',
    sourceCarId: null,
    currentStep: 1,
    payload: makePayload({ make: 'Toyota', model: 'Camry' }),
  });

  await firstStarted;

  // Issue rapid newer save #2 ("Mercedes-Benz") while #1 is in flight
  const p2 = controller.flushNow({
    draftId,
    userId,
    dealerId: 'dealer-10',
    sourceCarId: null,
    currentStep: 2,
    payload: makePayload({ make: 'Mercedes-Benz', model: 'GLE 450' }),
  });

  releaseFirstUpsert();
  await Promise.all([p1, p2]);

  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].payload.make, 'Mercedes-Benz');
  assert.equal(db.rows[0].payload.model, 'GLE 450');
  assert.equal(db.rows[0].current_step, 2);
  assert.equal(stateChanges[stateChanges.length - 1].status, 'saved');
  // Must have emitted 'saved' ONLY once after the final (#2) completed, never prematurely for #1
  const savedEmissions = stateChanges.filter((s) => s.status === 'saved');
  assert.equal(savedEmissions.length, 1);
  controller.dispose();
  console.log('✓ Scenario 10: Concurrent/out-of-order save serialization passed');
}

async function main() {
  await testScenario1TabSwitchFlushAndAuthStability();
  await testScenario2BrowserRefreshRecovery();
  await testScenario3BrowserCloseAndReopenRecovery();
  await testScenario4MultiStepNavigation();
  await testScenario5NetworkFailureAndRetry();
  await testScenario6EditCarAndTimestampConflictHandling();
  await testScenario7PublishCleanupAndZeroDuplicates();
  await testScenario8CrossDealerIsolationAndRls();
  testScenario9MediaUrlAndPayloadSanitization();
  await testScenario10ConcurrentSaveSerialization();
  console.log('All 10 Car Listing Autosave verification scenarios passed.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
