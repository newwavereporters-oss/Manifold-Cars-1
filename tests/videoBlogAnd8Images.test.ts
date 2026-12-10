import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { AddressInfo } from 'node:net';

import {
  containsUnsafeMarkup,
  parseVideoBlogUrl,
  slugifyVideoTitle,
  validateVideoThumbnailUrl,
} from '../src/utils/videoBlog';
import { getOrderedVehicleImages, MAX_VEHICLE_IMAGES } from '../src/utils/carMedia';
import { sanitizeCarListingDraftPayload } from '../src/services/carListingDraftService';
import { getStaticRouteSeo, buildVideoBlogDetailSeo } from '../src/utils/seoSchema';
import {
  createAdminVideoBlogPost,
  deleteAdminVideoBlogPost,
  getPublicVideoBlogPostBySlug,
  listAdminVideoBlogPosts,
  listPublicVideoBlogPosts,
  publicVideosRouter,
  adminVideosRouter,
  updateAdminVideoBlogPost,
} from '../server/routes/videos';
import { dealerCarsRouter } from '../server/routes/manageCars';

function createMockVideoSupabase(initialRows: any[] = []) {
  const rows: any[] = [...initialRows];

  function createQuery(table: string) {
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let insertPayload: any = null;
    let updatePayload: any = null;
    const filters: Array<(row: any) => boolean> = [];
    let ilikeFilter: { col: string; prefix: string } | null = null;
    let orderSpec: Array<{ col: string; asc: boolean }> = [];

    const executeRows = () => {
      let out = table === 'car_media' ? [...rows] : [];
      for (const fn of filters) {
        out = out.filter(fn);
      }
      if (ilikeFilter) {
        const cleanPrefix = ilikeFilter.prefix.replace(/%/g, '').toLowerCase();
        out = out.filter((r) => String(r[ilikeFilter!.col] || '').toLowerCase().includes(cleanPrefix));
      }
      if (orderSpec.length > 0) {
        out.sort((a, b) => {
          for (const spec of orderSpec) {
            const va = String(a[spec.col] || '');
            const vb = String(b[spec.col] || '');
            if (va !== vb) {
              return spec.asc ? va.localeCompare(vb) : vb.localeCompare(va);
            }
          }
          return 0;
        });
      }
      return out;
    };

    const builder: any = {
      select() {
        return builder;
      },
      insert(payload: any) {
        op = 'insert';
        insertPayload = payload;
        return builder;
      },
      update(payload: any) {
        op = 'update';
        updatePayload = payload;
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      is(col: string, val: any) {
        filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((r) => String(r[col] ?? '') === String(val));
        return builder;
      },
      neq(col: string, val: any) {
        filters.push((r) => String(r[col] ?? '') !== String(val));
        return builder;
      },
      ilike(col: string, val: string) {
        ilikeFilter = { col, prefix: val };
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderSpec.push({ col, asc: opts?.ascending !== false });
        return builder;
      },
      async single() {
        if (op === 'insert' && insertPayload) {
          rows.push({ ...insertPayload });
          return { data: { ...insertPayload }, error: null };
        }
        if (op === 'update' && updatePayload) {
          const matched = executeRows();
          if (matched.length === 0) return { data: null, error: { message: 'Not found' } };
          Object.assign(matched[0], updatePayload);
          return { data: { ...matched[0] }, error: null };
        }
        const matched = executeRows();
        return { data: matched[0] || null, error: null };
      },
      async maybeSingle() {
        const matched = executeRows();
        return { data: matched[0] || null, error: null };
      },
      then(resolve: any, reject?: any) {
        try {
          if (op === 'delete') {
            const toRemove = new Set(executeRows().map((r) => r.id));
            for (let i = rows.length - 1; i >= 0; i -= 1) {
              if (toRemove.has(rows[i].id)) rows.splice(i, 1);
            }
            return Promise.resolve({ data: null, error: null }).then(resolve, reject);
          }
          if (op === 'update' && updatePayload) {
            for (const row of executeRows()) {
              Object.assign(row, updatePayload);
            }
            return Promise.resolve({ data: null, error: null }).then(resolve, reject);
          }
          return Promise.resolve({ data: executeRows(), error: null }).then(resolve, reject);
        } catch (err) {
          return Promise.reject(err).then(resolve, reject);
        }
      },
    };
    return builder;
  }

  return {
    rows,
    client: {
      from(table: string) {
        return createQuery(table);
      },
    } as any,
  };
}

async function runVideoUtilsAndSeoTests() {
  const yt = parseVideoBlogUrl('https://youtu.be/dQw4w9WgXcQ');
  assert.ok(yt);
  assert.equal(yt.provider, 'youtube');
  assert.equal(yt.videoId, 'dQw4w9WgXcQ');
  assert.equal(yt.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0');

  const vimeo = parseVideoBlogUrl('https://vimeo.com/76979871');
  assert.ok(vimeo);
  assert.equal(vimeo.provider, 'vimeo');
  assert.equal(vimeo.embedUrl, 'https://player.vimeo.com/video/76979871?dnt=1');

  assert.equal(parseVideoBlogUrl('<iframe src="https://evil.test"></iframe>'), null);
  assert.equal(parseVideoBlogUrl('javascript:alert(1)'), null);
  assert.equal(parseVideoBlogUrl('https://evil.example/video.mp4'), null);
  assert.equal(containsUnsafeMarkup('Review <script>alert(1)</script>'), true);
  assert.equal(validateVideoThumbnailUrl('http://localhost/thumb.jpg'), null);
  assert.equal(validateVideoThumbnailUrl('https://cdn.manifold.test/thumb.webp'), 'https://cdn.manifold.test/thumb.webp');
  assert.equal(slugifyVideoTitle('2025 Toyota Prado Walkaround!'), '2025-toyota-prado-walkaround');

  const listingSeo = getStaticRouteSeo('/video-blog');
  assert.equal(listingSeo.robots, 'index, follow');
  assert.equal(listingSeo.canonicalUrl, 'https://manifold.com.ng/video-blog');

  const detailSeo = buildVideoBlogDetailSeo({
    slug: 'toyota-camry-review',
    title: 'Toyota Camry Hybrid Nigerian Review',
    description: 'Full walkaround and Nigerian fuel economy breakdown.',
    embed_url: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0',
    thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    category: 'Car Review',
    published_at: '2026-01-10T10:00:00.000Z',
  });
  assert.equal(detailSeo.robots, 'index, follow');
  assert.equal(detailSeo.ogType, 'article');
  assert.ok(detailSeo.jsonLd.some((s) => s['@type'] === 'VideoObject'));
  assert.ok(detailSeo.jsonLd.some((s) => s['@type'] === 'BlogPosting'));
  assert.ok(detailSeo.jsonLd.some((s) => s['@type'] === 'BreadcrumbList'));

  console.log('✓ Video Blog URL normalization, XSS rejection & SEO schema tests passed');
}

async function runVideoBlogCrudAndRouterTests() {
  const mockDb = createMockVideoSupabase();

  // Create published editorial post
  const createdPub = await createAdminVideoBlogPost(
    mockDb.client,
    {
      title: 'Nigerian Car Buying Guide 2026',
      video_url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
      description: 'What to check before buying Tokunbo vehicles in Lagos or Abuja.',
      category: 'Buying Guide',
      status: 'published',
      is_featured: true,
    },
    'admin-1'
  );
  assert.equal(createdPub.statusCode, 201);
  assert.ok(createdPub.video);
  assert.equal(createdPub.video.status, 'published');
  assert.equal(createdPub.video.slug, 'nigerian-car-buying-guide-2026');

  // Create draft post -> must NOT appear in public list
  const createdDraft = await createAdminVideoBlogPost(
    mockDb.client,
    {
      title: 'Upcoming Draft Video',
      video_url: 'https://vimeo.com/76979871',
      description: 'Internal preview draft description for upcoming shoot.',
      category: 'Car Review',
      status: 'draft',
    },
    'admin-1'
  );
  assert.equal(createdDraft.statusCode, 201);

  // Reject unsafe script markup & invalid URL
  const unsafeRes = await createAdminVideoBlogPost(
    mockDb.client,
    {
      title: 'Bad <script>alert(1)</script>',
      video_url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
      description: 'Valid length description here.',
    },
    'admin-1'
  );
  assert.equal(unsafeRes.statusCode, 400);

  const badUrlRes = await createAdminVideoBlogPost(
    mockDb.client,
    {
      title: 'Invalid Embed Attempt',
      video_url: '<iframe src="https://evil.test"></iframe>',
      description: 'Valid length description here.',
    },
    'admin-1'
  );
  assert.equal(badUrlRes.statusCode, 400);

  // Public list returns ONLY published editorial post
  const publicList = await listPublicVideoBlogPosts(mockDb.client, { limit: 12, offset: 0 });
  assert.equal(publicList.ok, true);
  assert.equal(publicList.total, 1);
  assert.equal(publicList.videos[0].slug, 'nigerian-car-buying-guide-2026');

  // Admin list returns both draft and published
  const adminList = await listAdminVideoBlogPosts(mockDb.client, { status: 'all' });
  assert.equal(adminList.ok, true);
  assert.equal(adminList.videos.length, 2);

  // Slug detail lookup works for published & hides draft
  const foundPub = await getPublicVideoBlogPostBySlug(mockDb.client, 'nigerian-car-buying-guide-2026');
  assert.equal(foundPub.ok, true);
  assert.equal(foundPub.video?.id, createdPub.video.id);

  const hiddenDraft = await getPublicVideoBlogPostBySlug(mockDb.client, createdDraft.video!.slug);
  assert.equal(hiddenDraft.notFound, true);

  // Update & delete
  const updated = await updateAdminVideoBlogPost(mockDb.client, createdDraft.video!.id, {
    status: 'published',
  });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.video?.status, 'published');

  const deleted = await deleteAdminVideoBlogPost(mockDb.client, createdDraft.video!.id);
  assert.equal(deleted.statusCode, 200);

  // Auth protection on /api/admin/videos and /api/videos Express routers
  const app = express();
  app.use(express.json());
  app.use('/api/videos', publicVideosRouter);
  app.use('/api/admin/videos', adminVideosRouter);

  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const port = (server.address() as AddressInfo).port;
    const anonAdminGet = await fetch(`http://127.0.0.1:${port}/api/admin/videos`);
    assert.equal(anonAdminGet.status, 401);

    const anonAdminPost = await fetch(`http://127.0.0.1:${port}/api/admin/videos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test' }),
    });
    assert.equal(anonAdminPost.status, 401);
  } finally {
    server.close();
  }

  console.log('✓ Video Blog CRUD, published/draft visibility & admin auth checks passed');
}

async function runEightImageGalleryAndDraftTests() {
  const sampleUrls = Array.from({ length: 8 }, (_, idx) => {
    const n = idx + 1;
    return `https://jxjxojdinpspufsorovc.supabase.co/storage/v1/object/public/vehicle-images/d1/car1/photo-${n}.webp`;
  });

  // Backward compatibility: legacy 1-2 JPG listing
  const legacyOrdered = getOrderedVehicleImages({
    gallery_image_1_url: 'https://jxjxojdinpspufsorovc.supabase.co/storage/v1/object/public/vehicle-images/d1/car1/front-exterior.jpg',
    gallery_image_2_url: 'https://jxjxojdinpspufsorovc.supabase.co/storage/v1/object/public/vehicle-images/d1/car1/cabin.jpeg',
  });
  assert.equal(legacyOrdered.length, 2);

  // 8-image ordered sorting via car_images position (even if unsorted in array)
  const sortedOrdered = getOrderedVehicleImages({
    gallery_image_1_url: sampleUrls[0],
    gallery_image_2_url: sampleUrls[1],
    car_images: [
      { image_url: sampleUrls[7], position: 8, is_primary: false },
      { image_url: sampleUrls[0], position: 1, is_primary: true },
      { image_url: sampleUrls[2], position: 3, is_primary: false },
      { image_url: sampleUrls[1], position: 2, is_primary: false },
    ],
  });
  assert.deepEqual(sortedOrdered, [sampleUrls[0], sampleUrls[1], sampleUrls[2], sampleUrls[7]]);

  // Draft sanitization preserves up to 8 valid HTTPS URLs and strips blob/data + 9th image
  const sanitizedDraft = sanitizeCarListingDraftPayload({
    make: 'Lexus',
    model: 'RX 350',
    year: 2022,
    images: [
      ...sampleUrls,
      'https://jxjxojdinpspufsorovc.supabase.co/storage/v1/object/public/vehicle-images/d1/car1/photo-9.webp',
      'data:image/png;base64,AAAA',
    ],
  });
  assert.equal(sanitizedDraft.images?.length, MAX_VEHICLE_IMAGES);
  assert.equal(sanitizedDraft.image1Url, sampleUrls[0]);
  assert.equal(sanitizedDraft.image2Url, sampleUrls[1]);

  // Verify dealerCarsRouter rejects > 8 images via Zod/resolver before DB write
  const mockSupabaseServer = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    res.setHeader('Content-Type', 'application/json');
    if (reqUrl.pathname === '/auth/v1/user') {
      res.statusCode = 200;
      res.end(JSON.stringify({ id: 'u-dealer', email: 'dealer@manifold.test' }));
      return;
    }
    if (reqUrl.pathname === '/rest/v1/admin_users') {
      res.statusCode = 200;
      res.end(JSON.stringify([]));
      return;
    }
    if (reqUrl.pathname === '/rest/v1/dealer_accounts') {
      res.statusCode = 200;
      res.end(JSON.stringify({ dealer_id: 'd-ok-1', account_status: 'active' }));
      return;
    }
    if (reqUrl.pathname === '/rest/v1/dealers') {
      res.statusCode = 200;
      res.end(JSON.stringify({ id: 'd-ok-1', name: 'Ok Dealer', dealer_status: 'approved', is_verified: true }));
      return;
    }
    res.statusCode = 200;
    res.end(JSON.stringify({}));
  });

  await new Promise<void>((resolve) => mockSupabaseServer.listen(0, '127.0.0.1', () => resolve()));
  const sbPort = (mockSupabaseServer.address() as AddressInfo).port;
  const prevEnv = {
    VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL,
    SUPABASE_URL: process.env.SUPABASE_URL,
    VITE_SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
  };
  process.env.VITE_SUPABASE_URL = `http://127.0.0.1:${sbPort}`;
  process.env.SUPABASE_URL = `http://127.0.0.1:${sbPort}`;
  process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon';
  process.env.SUPABASE_ANON_KEY = 'mock-anon';

  const app = express();
  app.use(express.json());
  app.use('/api/dealer/cars', dealerCarsRouter);

  const apiServer = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const apiPort = (apiServer.address() as AddressInfo).port;
    const nineUrls = [
      ...sampleUrls,
      'https://jxjxojdinpspufsorovc.supabase.co/storage/v1/object/public/vehicle-images/d1/car1/photo-9.webp',
    ];
    const resp = await fetch(`http://127.0.0.1:${apiPort}/api/dealer/cars`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer mock-dealer-token',
      },
      body: JSON.stringify({
        make: 'Toyota',
        model: 'Camry',
        year: 2022,
        price: 25000000,
        images: nineUrls,
        isDraft: true,
      }),
    });
    assert.equal(resp.status, 400, 'Creating a listing with 9 images must return HTTP 400');
  } finally {
    apiServer.close();
    mockSupabaseServer.close();
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  console.log('✓ 8-image gallery ordering, draft sanitization, legacy compat & 9-image API rejection passed');
}

async function main() {
  await runVideoUtilsAndSeoTests();
  await runVideoBlogCrudAndRouterTests();
  await runEightImageGalleryAndDraftTests();
  console.log('\nALL VIDEO BLOG & 8-IMAGE GALLERY TESTS PASSED.');
}

main().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
