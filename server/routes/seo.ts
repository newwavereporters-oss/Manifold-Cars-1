import { Router } from 'express';
import type { Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import { getServerEnv } from '../config/env.js';
import { getSupabaseAdminClient, getSupabaseClient } from '../lib/supabaseServer.js';
import { standardApiLimiter } from '../middleware/rateLimit.js';
import {
  fetchPublicCarsFromSupabase,
  isPublicCarStatus,
  sanitizePublicDealerPayload,
} from './cars.js';
import { assignDealerPermalinkSlugs, resolveDealerByPermalinkSlug } from '../../src/utils/dealerSlug.js';
import { parseManifoldRoute } from '../../src/utils/routing.js';
import { isApprovedVehicleImageUrl } from '../../src/utils/vehicleImageUrl.js';
import {
  extractMissingColumnFromError,
  PUBLIC_CAR_COLUMN_LIST,
  PUBLIC_CAR_IMAGE_COLUMNS,
  sanitizePublicCarRow,
} from '../../src/utils/publicCarColumns.js';
import {
  CANONICAL_SITE_URL,
  SeoPageMetadata,
  VehicleSeoInput,
  buildCanonicalUrl,
  buildDealerStorefrontSeo,
  buildVehicleDetailSeo,
  buildVideoBlogDetailSeo,
  getStaticRouteSeo,
} from '../../src/utils/seoSchema.js';
import { SEO_HUB_GUIDES, getSeoGuideMetaBySlug } from '../../src/data/seoHubMeta.js';
import { getPublicVideoBlogPostBySlug, listPublicVideoBlogPosts } from './videos.js';

export const SITEMAP_SPLIT_THRESHOLD = 40000;

export interface StaticSitemapRoute {
  path: string;
  changefreq: 'daily' | 'weekly' | 'monthly';
  priority: string;
}

export const STATIC_SITEMAP_ROUTES: StaticSitemapRoute[] = [
  { path: '/car-marketplace', changefreq: 'daily', priority: '1.0' },
  { path: '/cars', changefreq: 'daily', priority: '0.9' },
  { path: '/dealers', changefreq: 'daily', priority: '0.8' },
  { path: '/video-blog', changefreq: 'daily', priority: '0.8' },
  { path: '/reviews', changefreq: 'weekly', priority: '0.7' },
  { path: '/car-hunt', changefreq: 'weekly', priority: '0.7' },
  { path: '/sell-a-car', changefreq: 'weekly', priority: '0.7' },
  { path: '/services', changefreq: 'monthly', priority: '0.7' },
  { path: '/about', changefreq: 'monthly', priority: '0.6' },
  { path: '/partners', changefreq: 'monthly', priority: '0.6' },
  { path: '/3d-world', changefreq: 'weekly', priority: '0.6' },
  ...SEO_HUB_GUIDES.map((g) => ({
    path: g.slug,
    changefreq: 'weekly' as const,
    priority: '0.8',
  })),
];

export function generateRobotsTxt(siteUrl = CANONICAL_SITE_URL): string {
  const cleanSiteUrl = siteUrl.replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin/',
    'Disallow: /dealer/dashboard',
    'Disallow: /dealer/sign-in',
    'Disallow: /dealer/register',
    'Disallow: /dealer/',
    'Disallow: /api/',
    '',
    `Sitemap: ${cleanSiteUrl}/sitemap.xml`,
    '',
  ].join('\n');
}

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatValidLastMod(rawTimestamp: unknown): string | null {
  if (typeof rawTimestamp !== 'string' || !rawTimestamp.trim()) return null;
  const parsed = Date.parse(rawTimestamp);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

export interface SitemapCarEntry {
  id: string;
  slug?: string | null;
  status?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
}

export interface SitemapDealerEntry {
  id: string;
  name?: string;
  business_name?: string;
  slug?: string | null;
  city?: string;
  state?: string;
  verified_partner?: boolean;
  is_verified?: boolean;
  dealer_status?: string | null;
  joined_year?: number;
  updated_at?: string | null;
}

export interface SitemapVideoEntry {
  id: string;
  slug: string;
  published_at?: string | null;
  updated_at?: string | null;
}

interface SitemapUrlItem {
  loc: string;
  lastmod?: string | null;
  changefreq?: 'daily' | 'weekly' | 'monthly';
  priority?: string;
}

function renderUrlSetXml(items: SitemapUrlItem[]): string {
  const urlNodes = items
    .map((item) => {
      const parts = [`    <loc>${escapeXml(item.loc)}</loc>`];
      if (item.lastmod) parts.push(`    <lastmod>${escapeXml(item.lastmod)}</lastmod>`);
      if (item.changefreq) parts.push(`    <changefreq>${item.changefreq}</changefreq>`);
      if (item.priority) parts.push(`    <priority>${item.priority}</priority>`);
      return `  <url>\n${parts.join('\n')}\n  </url>`;
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urlNodes,
    '</urlset>',
    '',
  ].join('\n');
}

export function generateSitemapXml(params: {
  cars: SitemapCarEntry[];
  dealers: SitemapDealerEntry[];
  videos?: SitemapVideoEntry[];
  siteUrl?: string;
  section?: string;
  splitThreshold?: number;
}): { xml: string; found: boolean; urlCount: number } {
  const base = (params.siteUrl || CANONICAL_SITE_URL).replace(/\/+$/, '');
  const splitThreshold = Math.max(1, params.splitThreshold ?? SITEMAP_SPLIT_THRESHOLD);

  const staticItems: SitemapUrlItem[] = STATIC_SITEMAP_ROUTES.map((r) => ({
    loc: `${base}${r.path}`,
    changefreq: r.changefreq,
    priority: r.priority,
  }));

  const seenCarPaths = new Set<string>();
  const carItems: SitemapUrlItem[] = [];
  for (const car of params.cars || []) {
    if (!isPublicCarStatus(car?.status)) continue;
    const rawSlug = String(car?.slug || car?.id || '').trim();
    if (!rawSlug) continue;
    const pathUrl = `/cars/${encodeURIComponent(rawSlug)}`;
    if (seenCarPaths.has(pathUrl)) continue;
    seenCarPaths.add(pathUrl);
    carItems.push({
      loc: `${base}${pathUrl}`,
      lastmod: formatValidLastMod(car.updated_at || car.created_at),
      changefreq: 'daily',
      priority: '0.8',
    });
  }

  const eligibleDealers = (params.dealers || []).filter((d) => {
    const status = String(d?.dealer_status || '').trim().toLowerCase();
    return status !== 'disapproved' && status !== 'suspended';
  });
  const dealersWithPermalinks = assignDealerPermalinkSlugs(
    eligibleDealers.map((d) => ({
      id: String(d.id),
      name: d.business_name || d.name || '',
      slug: d.slug || null,
      updated_at: d.updated_at || null,
    }))
  );
  const seenDealerPaths = new Set<string>();
  const dealerItems: SitemapUrlItem[] = [];
  for (const dealer of dealersWithPermalinks) {
    if (!dealer.permalinkSlug) continue;
    const pathUrl = `/dealers/${encodeURIComponent(dealer.permalinkSlug)}`;
    if (seenDealerPaths.has(pathUrl)) continue;
    seenDealerPaths.add(pathUrl);
    dealerItems.push({
      loc: `${base}${pathUrl}`,
      lastmod: formatValidLastMod(dealer.updated_at),
      changefreq: 'weekly',
      priority: '0.7',
    });
  }

  const seenVideoPaths = new Set<string>();
  const videoItems: SitemapUrlItem[] = [];
  for (const video of params.videos || []) {
    const rawSlug = String(video?.slug || '').trim();
    if (!rawSlug) continue;
    const pathUrl = `/video-blog/${encodeURIComponent(rawSlug)}`;
    if (seenVideoPaths.has(pathUrl)) continue;
    seenVideoPaths.add(pathUrl);
    videoItems.push({
      loc: `${base}${pathUrl}`,
      lastmod: formatValidLastMod(video.updated_at || video.published_at),
      changefreq: 'weekly',
      priority: '0.7',
    });
  }

  const section = (params.section || '').trim().toLowerCase();
  if (section === 'static') {
    return { xml: renderUrlSetXml(staticItems), found: true, urlCount: staticItems.length };
  }
  if (section === 'dealers') {
    return { xml: renderUrlSetXml(dealerItems), found: true, urlCount: dealerItems.length };
  }
  if (section === 'videos') {
    return { xml: renderUrlSetXml(videoItems), found: true, urlCount: videoItems.length };
  }
  if (section.startsWith('cars-')) {
    const pageNum = Number(section.slice('cars-'.length));
    if (!Number.isInteger(pageNum) || pageNum < 1) {
      return { xml: '', found: false, urlCount: 0 };
    }
    const startIdx = (pageNum - 1) * splitThreshold;
    const slice = carItems.slice(startIdx, startIdx + splitThreshold);
    if (slice.length === 0 && pageNum > 1) {
      return { xml: '', found: false, urlCount: 0 };
    }
    return { xml: renderUrlSetXml(slice), found: true, urlCount: slice.length };
  }
  if (section) {
    return { xml: '', found: false, urlCount: 0 };
  }

  const allItems = [...staticItems, ...carItems, ...dealerItems, ...videoItems];
  if (allItems.length > splitThreshold) {
    const childSitemaps: string[] = [
      `${base}/sitemap-static.xml`,
      ...(dealerItems.length > 0 ? [`${base}/sitemap-dealers.xml`] : []),
      ...(videoItems.length > 0 ? [`${base}/sitemap-videos.xml`] : []),
    ];
    const totalCarChunks = Math.max(1, Math.ceil(carItems.length / splitThreshold));
    for (let i = 1; i <= totalCarChunks; i += 1) {
      childSitemaps.push(`${base}/sitemap-cars-${i}.xml`);
    }

    const indexXml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...childSitemaps.map((loc) => `  <sitemap>\n    <loc>${escapeXml(loc)}</loc>\n  </sitemap>`),
      '</sitemapindex>',
      '',
    ].join('\n');

    return { xml: indexXml, found: true, urlCount: allItems.length };
  }

  return { xml: renderUrlSetXml(allItems), found: true, urlCount: allItems.length };
}

const PUBLIC_DEALER_SEO_CANDIDATES = [
  'id, business_name, slug, city, state, is_verified, dealer_status, joined_year',
  'id, name, business_name, slug, city, state, is_verified, dealer_status, joined_year',
  'id, business_name, slug, city, state, is_verified, joined_year',
  'id, name, slug, city, state, is_verified, joined_year',
];

async function fetchPublicDealersForSeo(client: SupabaseClient | null): Promise<{
  ok: boolean;
  dealers: Array<{
    id: string;
    name: string;
    slug?: string | null;
    city: string;
    state: string;
    verified_partner: boolean;
    dealer_status?: string;
    joined_year: number;
    permalinkSlug: string;
  }>;
}> {
  if (!client) return { ok: false, dealers: [] };

  let query: any = await client
    .from('public_dealers')
    .select('id, name, business_name, slug, city, state, is_verified, dealer_status, joined_year');

  if (query?.error) {
    const adminOrClient = getSupabaseAdminClient() ?? client;
    for (const cols of PUBLIC_DEALER_SEO_CANDIDATES) {
      query = await adminOrClient.from('dealers').select(cols);
      if (!query.error) break;
      if (query.error?.code !== '42703') break;
    }
  }

  if (query?.error) {
    return { ok: false, dealers: [] };
  }

  const eligible = (query.data || [])
    .filter((d: any) => {
      const status = String(d?.dealer_status || '').trim().toLowerCase();
      return status !== 'disapproved' && status !== 'suspended';
    })
    .map((d: any) => sanitizePublicDealerPayload(d))
    .filter(Boolean)
    .map((d: any) => ({
      id: String(d.id),
      name: String(d.business_name || d.name || 'MANIFOLD Dealership'),
      slug: d.slug || null,
      city: String(d.city || 'Lagos'),
      state: String(d.state || 'Lagos'),
      verified_partner: Boolean(d.is_verified ?? d.verified_partner ?? false),
      dealer_status: d.dealer_status || undefined,
      joined_year: Number(d.joined_year) || 2024,
    }));

  return {
    ok: true,
    dealers: assignDealerPermalinkSlugs(eligible),
  };
}

function mapServerRowToVehicleSeoInput(row: any): VehicleSeoInput {
  const dealer = row?.dealers || null;
  let gallery1 = row?.gallery_image_1_url || null;
  let gallery2 = row?.gallery_image_2_url || null;
  let additionalImages: string[] = [];

  if (Array.isArray(row?.car_images) && row.car_images.length > 0) {
    const sorted = [...row.car_images].sort((a: any, b: any) => {
      if (Boolean(a?.is_primary) !== Boolean(b?.is_primary)) {
        return a?.is_primary ? -1 : 1;
      }
      return (Number(a?.position) || 999) - (Number(b?.position) || 999);
    });
    const urls = sorted.map((img: any) => String(img?.image_url || '').trim()).filter(Boolean);
    if (urls[0]) gallery1 = urls[0];
    if (urls[1]) gallery2 = urls[1];
    additionalImages = urls.slice(2, 8);
  }

  return {
    id: String(row.id),
    slug: row.slug || String(row.id),
    title: String(row.title || `${row.year || ''} ${row.make || ''} ${row.model || ''}`.trim()),
    make: String(row.make || ''),
    model: String(row.model || ''),
    year: Number(row.year) || 2024,
    trim: row.trim || row.variant || undefined,
    body_type: row.body_type || undefined,
    condition: row.condition || undefined,
    transmission: row.transmission || undefined,
    fuel_type: row.fuel_type || undefined,
    mileage: typeof row.mileage === 'number' ? row.mileage : Number(row.mileage) || undefined,
    exterior_color: row.exterior_color || undefined,
    price: typeof row.price === 'number' ? row.price : Number(row.price) || undefined,
    location: row.location || row.state || 'Nigeria',
    state: row.state || undefined,
    status: row.status || 'PUBLISHED',
    description: row.description || undefined,
    gallery_image_1_url: gallery1,
    gallery_image_2_url: gallery2,
    additional_images: additionalImages,
    dealer: dealer
      ? {
          name: String(dealer.business_name || dealer.name || ''),
          city: dealer.city || undefined,
          state: dealer.state || undefined,
        }
      : row.dealer_name
      ? { name: String(row.dealer_name) }
      : undefined,
  };
}

async function fetchSingleCarForSeo(
  client: SupabaseClient,
  slugOrId: string,
  supabaseUrl: string | null
): Promise<{ found: boolean; row: any | null }> {
  const listRes = await fetchPublicCarsFromSupabase(client);
  if (listRes.ok) {
    const matched = listRes.cars.find(
      (c) => String(c.slug || '') === slugOrId || String(c.id || '') === slugOrId
    );
    if (matched) return { found: true, row: matched };
  }

  const adminOrClient = getSupabaseAdminClient() ?? client;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let carCols: string[] = [...PUBLIC_CAR_COLUMN_LIST];
  let queryRes: any = { data: null, error: null };

  for (let attempt = 0; attempt < 8; attempt += 1) {
    let q = adminOrClient.from('cars').select(carCols.join(', '));
    q = UUID_RE.test(slugOrId) ? q.eq('id', slugOrId) : q.eq('slug', slugOrId);
    queryRes = await q.maybeSingle();
    if (!queryRes.error) break;
    const missingCol = extractMissingColumnFromError(queryRes.error);
    if (missingCol && carCols.includes(missingCol)) {
      carCols = carCols.filter((c) => c !== missingCol);
      continue;
    }
    break;
  }

  if (queryRes.error) {
    return { found: false, row: null };
  }

  const row = queryRes?.data;
  const upperStatus = String(row?.status || '').trim().toUpperCase();
  if (!row || (upperStatus !== 'PUBLISHED' && upperStatus !== 'SOLD' && upperStatus !== 'RESERVED')) {
    return { found: false, row: null };
  }

  const [imagesRes, dealerRes] = await Promise.allSettled([
    adminOrClient.from('car_images').select(PUBLIC_CAR_IMAGE_COLUMNS).eq('car_id', row.id),
    row.dealer_id
      ? adminOrClient
          .from('dealers')
          .select('id, name, business_name, slug, city, state, is_verified, dealer_status, joined_year')
          .eq('id', row.dealer_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const rawImages =
    imagesRes.status === 'fulfilled' && Array.isArray((imagesRes.value as any)?.data)
      ? (imagesRes.value as any).data
      : [];
  const safeImages = rawImages.filter((img: any) =>
    isApprovedVehicleImageUrl(img?.image_url, supabaseUrl)
  );
  const rawDealer =
    dealerRes.status === 'fulfilled' ? (dealerRes.value as any)?.data || null : null;

  return {
    found: true,
    row: {
      ...sanitizePublicCarRow(row),
      gallery_image_1_url: isApprovedVehicleImageUrl(row?.gallery_image_1_url, supabaseUrl)
        ? row.gallery_image_1_url
        : null,
      gallery_image_2_url: isApprovedVehicleImageUrl(row?.gallery_image_2_url, supabaseUrl)
        ? row.gallery_image_2_url
        : null,
      car_images: safeImages,
      dealers: sanitizePublicDealerPayload(rawDealer),
    },
  };
}

function buildSemanticNavLinksHtml(): string {
  return [
    '<nav aria-label="Primary">',
    '<a href="/car-marketplace">Home</a>',
    '<a href="/cars">Marketplace</a>',
    '<a href="/dealers">Verified Dealers</a>',
    '<a href="/video-blog">Car Video Blog</a>',
    '<a href="/reviews">Reviews &amp; Guides</a>',
    '<a href="/car-hunt">Car Hunt</a>',
    '<a href="/sell-a-car">Sell a Car</a>',
    '<a href="/services">Services</a>',
    '<a href="/about">About MANIFOLD</a>',
    '<a href="/partners">Partners</a>',
    '</nav>',
  ].join(' ');
}

function buildSemanticPageSummaryHtml(params: {
  heading: string;
  description: string;
  extraHtml?: string;
}): string {
  return [
    '<main class="manifold-ssr-shell" style="font-family:Plus Jakarta Sans,sans-serif;max-width:960px;margin:0 auto;padding:32px 16px;">',
    `<header>${buildSemanticNavLinksHtml()}</header>`,
    `<h1 style="font-size:2rem;font-weight:800;color:#071A2B;margin-top:24px;">${escapeHtml(params.heading)}</h1>`,
    `<p style="color:#4B5563;line-height:1.6;">${escapeHtml(params.description)}</p>`,
    params.extraHtml || '',
    '</main>',
  ].join('\n');
}

function replaceOrInsertHeadTag(
  html: string,
  pattern: RegExp,
  replacement: string
): string {
  if (pattern.test(html)) {
    return html.replace(pattern, replacement);
  }
  return html.replace(/<\/head>/i, `  ${replacement}\n  </head>`);
}

export function injectSeoIntoHtml(
  baseHtml: string,
  seo: SeoPageMetadata,
  semanticBodyHtml = ''
): string {
  let out = baseHtml;

  out = replaceOrInsertHeadTag(
    out,
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtml(seo.title)}</title>`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+name=["']description["'][^>]*>/i,
    `<meta name="description" content="${escapeHtml(seo.description)}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+name=["']robots["'][^>]*>/i,
    `<meta name="robots" content="${escapeHtml(seo.robots)}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<link\s+rel=["']canonical["'][^>]*>/i,
    `<link rel="canonical" href="${escapeHtml(seo.canonicalUrl)}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+property=["']og:type["'][^>]*>/i,
    `<meta property="og:type" content="${escapeHtml(seo.ogType)}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+property=["']og:title["'][^>]*>/i,
    `<meta property="og:title" content="${escapeHtml(seo.title)}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+property=["']og:description["'][^>]*>/i,
    `<meta property="og:description" content="${escapeHtml(seo.description)}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+property=["']og:url["'][^>]*>/i,
    `<meta property="og:url" content="${escapeHtml(seo.canonicalUrl)}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+property=["']og:image["'][^>]*>/i,
    `<meta property="og:image" content="${escapeHtml(seo.ogImage)}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+name=["']twitter:card["'][^>]*>/i,
    `<meta name="twitter:card" content="summary_large_image" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+name=["']twitter:title["'][^>]*>/i,
    `<meta name="twitter:title" content="${escapeHtml(seo.title)}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+name=["']twitter:description["'][^>]*>/i,
    `<meta name="twitter:description" content="${escapeHtml(seo.description)}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+name=["']twitter:image["'][^>]*>/i,
    `<meta name="twitter:image" content="${escapeHtml(seo.ogImage)}" />`
  );

  // Remove any previous injected structured data before appending current route JSON-LD
  out = out.replace(
    /<script\b[^>]*id=["']manifold-structured-data["'][^>]*>[\s\S]*?<\/script>\s*/gi,
    ''
  );
  if (seo.jsonLd && seo.jsonLd.length > 0) {
    const serialized = JSON.stringify(seo.jsonLd.length === 1 ? seo.jsonLd[0] : seo.jsonLd).replace(
      /</g,
      '\\u003c'
    );
    out = out.replace(
      /<\/head>/i,
      `  <script id="manifold-structured-data" type="application/ld+json">${serialized}</script>\n  </head>`
    );
  }

  if (semanticBodyHtml) {
    out = out.replace(
      /<div\s+id=["']root["']\s*><\/div>/i,
      `<div id="root">${semanticBodyHtml}</div>`
    );
  }

  return out;
}

const DEFAULT_FALLBACK_HTML_TEMPLATE = [
  '<!doctype html>',
  '<html lang="en">',
  '  <head>',
  '    <meta charset="UTF-8" />',
  '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
  '    <title>MANIFOLD | Buy Verified Cars in Nigeria</title>',
  '    <meta name="description" content="Discover verified cars for sale in Nigeria on MANIFOLD. Compare vehicle prices, explore trusted dealers and find your next car with confidence." />',
  '    <meta name="robots" content="index, follow" />',
  '    <meta name="google-site-verification" content="UN8_Z_CX9s3-2OdhYiBuvrhII0sJvUGn1-iB7kEteV8" />',
  '    <link rel="canonical" href="https://manifold.com.ng/car-marketplace" />',
  '  </head>',
  '  <body>',
  '    <div id="root"></div>',
  '  </body>',
  '</html>',
].join('\n');

export function loadBaseIndexHtml(): string {
  const candidates = [
    path.resolve(process.cwd(), 'dist', 'index.html'),
    path.resolve(process.cwd(), 'index.html'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return fs.readFileSync(candidate, 'utf8');
      }
    } catch {
      // keep trying
    }
  }
  return DEFAULT_FALLBACK_HTML_TEMPLATE;
}

export async function resolveSeoAndHtmlForRequest(
  rawUrl: string,
  baseHtml: string
): Promise<{ status: number; html: string; seo: SeoPageMetadata }> {
  const parsed = parseManifoldRoute(rawUrl);
  const env = getServerEnv();
  const client = getSupabaseAdminClient() ?? getSupabaseClient();
  const supabaseUrl = env.supabaseUrl || null;

  // 1. Unmatched route -> 404 + noindex, nofollow
  if (!parsed.isKnownRoute) {
    const seo = getStaticRouteSeo('/404');
    const html = injectSeoIntoHtml(
      baseHtml,
      seo,
      buildSemanticPageSummaryHtml({
        heading: 'Page Not Found',
        description: seo.description,
      })
    );
    return { status: 404, html, seo };
  }

  // 2. Private Admin or Dealer portals -> strictly noindex, nofollow
  if (parsed.scope === 'admin' || parsed.scope === 'dealer') {
    const seo = getStaticRouteSeo(parsed.normalizedRoute);
    const html = injectSeoIntoHtml(
      baseHtml,
      seo,
      buildSemanticPageSummaryHtml({
        heading: 'MANIFOLD Portal',
        description: seo.description,
      })
    );
    return { status: 200, html, seo };
  }

  // 3. Dynamic Vehicle Detail Page (/cars/:slug)
  if (parsed.normalizedRoute === '/cars/:slug' && parsed.slug) {
    if (client) {
      const carLookup = await fetchSingleCarForSeo(client, parsed.slug, supabaseUrl);
      if (!carLookup.found || !carLookup.row) {
        const notFoundSeo = getStaticRouteSeo('/404');
        const html = injectSeoIntoHtml(
          baseHtml,
          notFoundSeo,
          buildSemanticPageSummaryHtml({
            heading: 'Vehicle Not Found',
            description: 'The requested vehicle listing could not be found on MANIFOLD.',
          })
        );
        return { status: 404, html, seo: notFoundSeo };
      }

      const vehicleInput = mapServerRowToVehicleSeoInput(carLookup.row);
      const seo = buildVehicleDetailSeo(vehicleInput, supabaseUrl);
      const priceLine =
        typeof vehicleInput.price === 'number' && vehicleInput.price > 0
          ? `<p>Price: ₦${vehicleInput.price.toLocaleString('en-NG')}</p>`
          : '';
      const extraLinks = [
        priceLine,
        `<p>Make: <a href="/cars?make=${encodeURIComponent(vehicleInput.make)}">${escapeHtml(vehicleInput.make)}</a> · Location: ${escapeHtml(vehicleInput.location || 'Nigeria')}</p>`,
        vehicleInput.body_type
          ? `<p>Category: <a href="/cars?type=${encodeURIComponent(vehicleInput.body_type)}">${escapeHtml(vehicleInput.body_type)}</a></p>`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const html = injectSeoIntoHtml(
        baseHtml,
        seo,
        buildSemanticPageSummaryHtml({
          heading: vehicleInput.title,
          description: seo.description,
          extraHtml: extraLinks,
        })
      );
      return { status: 200, html, seo };
    }

    const fallbackCarSeo: SeoPageMetadata = {
      title: 'Vehicle Details | MANIFOLD',
      description: 'Inspect vehicle details and verified dealer information on MANIFOLD.',
      canonicalUrl: buildCanonicalUrl(`/cars/${encodeURIComponent(parsed.slug)}`),
      robots: 'noindex, follow',
      ogType: 'product',
      ogImage: getStaticRouteSeo('/cars').ogImage,
      jsonLd: [],
    };
    return {
      status: 200,
      html: injectSeoIntoHtml(baseHtml, fallbackCarSeo),
      seo: fallbackCarSeo,
    };
  }

  // 4. Dynamic Dealer Storefront (/dealers/:dealerSlug or /:dealerSlug)
  if (
    (parsed.normalizedRoute === '/dealers/:dealerSlug' || parsed.normalizedRoute === '/:dealerSlug') &&
    parsed.dealerSlug
  ) {
    const dealersRes = await fetchPublicDealersForSeo(client);
    const matchedDealer = dealersRes.ok
      ? resolveDealerByPermalinkSlug(parsed.dealerSlug, dealersRes.dealers)
      : null;

    if (dealersRes.ok && !matchedDealer) {
      const notFoundSeo = getStaticRouteSeo('/404');
      const html = injectSeoIntoHtml(
        baseHtml,
        notFoundSeo,
        buildSemanticPageSummaryHtml({
          heading: 'Page Not Found',
          description: notFoundSeo.description,
        })
      );
      return { status: 404, html, seo: notFoundSeo };
    }

    if (matchedDealer) {
      const seo = buildDealerStorefrontSeo({
        name: matchedDealer.name,
        permalinkSlug: matchedDealer.permalinkSlug,
        city: matchedDealer.city,
        state: matchedDealer.state,
      });
      const html = injectSeoIntoHtml(
        baseHtml,
        seo,
        buildSemanticPageSummaryHtml({
          heading: `${matchedDealer.name} Showroom`,
          description: seo.description,
          extraHtml: `<p>Location: ${escapeHtml([matchedDealer.city, matchedDealer.state].filter(Boolean).join(', '))} · <a href="/dealers">All MANIFOLD Dealers</a></p>`,
        })
      );
      return { status: 200, html, seo };
    }

    const fallbackDealerSeo = getStaticRouteSeo('/dealers');
    return {
      status: 200,
      html: injectSeoIntoHtml(baseHtml, fallbackDealerSeo),
      seo: fallbackDealerSeo,
    };
  }

  // 4B. Dynamic Car Video Blog Detail (/video-blog/:slug)
  if (parsed.normalizedRoute === '/video-blog/:slug' && parsed.slug) {
    if (client) {
      const videoRes = await getPublicVideoBlogPostBySlug(client, parsed.slug);
      if (videoRes.notFound || !videoRes.video) {
        const notFoundSeo = getStaticRouteSeo('/404');
        const html = injectSeoIntoHtml(
          baseHtml,
          notFoundSeo,
          buildSemanticPageSummaryHtml({
            heading: 'Video Not Found',
            description: 'The requested video blog episode could not be found on MANIFOLD.',
          })
        );
        return { status: 404, html, seo: notFoundSeo };
      }

      const videoSeo = buildVideoBlogDetailSeo(videoRes.video);
      const html = injectSeoIntoHtml(
        baseHtml,
        videoSeo,
        buildSemanticPageSummaryHtml({
          heading: videoRes.video.title,
          description: videoRes.video.description,
          extraHtml: `<p>Category: ${escapeHtml(videoRes.video.category)} · <a href="/video-blog">All Car Video Blog Episodes</a> · <a href="/cars">Browse Verified Cars</a></p>`,
        })
      );
      return { status: 200, html, seo: videoSeo };
    }

    const fallbackVideoSeo = getStaticRouteSeo('/video-blog');
    return {
      status: 200,
      html: injectSeoIntoHtml(baseHtml, fallbackVideoSeo),
      seo: fallbackVideoSeo,
    };
  }

  // 5. Public Static, SEO Hub Guides & Marketplace Routes
  const seo = getStaticRouteSeo(parsed.normalizedRoute, parsed.queryString);
  const matchedGuide = getSeoGuideMetaBySlug(parsed.normalizedRoute);
  if (matchedGuide) {
    const relatedLinksHtml = matchedGuide.relatedSlugs
      .map((relSlug) => getSeoGuideMetaBySlug(relSlug))
      .filter((g): g is NonNullable<typeof g> => Boolean(g))
      .map((g) => `<a href="${escapeHtml(g.slug)}">${escapeHtml(g.shortTitle)}</a>`)
      .join(' · ');

    const faqHtml = matchedGuide.faqs
      .map(
        (faq) =>
          `<section><h2>${escapeHtml(faq.question)}</h2><p>${escapeHtml(faq.answer)}</p></section>`
      )
      .join('\n');

    const guideExtraHtml = [
      `<p>${escapeHtml(matchedGuide.introSummary)}</p>`,
      `<p><a href="${escapeHtml(matchedGuide.browseHref)}">${escapeHtml(matchedGuide.browseLabel)}</a></p>`,
      faqHtml,
      relatedLinksHtml ? `<nav aria-label="Related Buying Guides">${relatedLinksHtml}</nav>` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const html = injectSeoIntoHtml(
      baseHtml,
      seo,
      buildSemanticPageSummaryHtml({
        heading: matchedGuide.h1,
        description: matchedGuide.metaDescription,
        extraHtml: guideExtraHtml,
      })
    );
    return { status: 200, html, seo };
  }

  const staticHeadingMap: Record<string, string> = {
    '/car-marketplace': 'Find the right car. With confidence.',
    '/cars': 'Verified Cars for Sale in Nigeria',
    '/dealers': 'Verified Car Dealers in Nigeria',
    '/video-blog': 'Car Video Blog | MANIFOLD',
    '/reviews': 'Real Car Reviews & Nigerian Buying Guides',
    '/car-hunt': 'MANIFOLD Car Hunt Sourcing Concierge',
    '/sell-a-car': 'Sell Your Car in Nigeria with MANIFOLD',
    '/services': 'Vehicle Inspection & Automotive Services',
    '/about': 'About MANIFOLD Auto Ecosystem',
    '/partners': 'MANIFOLD Strategic Automotive Partnerships',
    '/3d-world': 'MANIFOLD 3D World Virtual Showrooms',
  };

  const extraHomeLinks =
    parsed.normalizedRoute === '/car-marketplace'
      ? [
          '<section aria-label="Popular Categories">',
          '<a href="/cars?type=SUV">SUV Cars for Sale</a> · ',
          '<a href="/cars?type=Sedan">Sedan Cars for Sale</a> · ',
          '<a href="/cars?type=Pickup">Pickup Trucks for Sale</a> · ',
          '<a href="/cars?make=Toyota">Toyota Cars</a> · ',
          '<a href="/cars?make=Lexus">Lexus Cars</a> · ',
          '<a href="/cars?make=Mercedes-Benz">Mercedes-Benz Cars</a>',
          '</section>',
          '<nav aria-label="Nigerian Car Buying Guides">',
          SEO_HUB_GUIDES.map(
            (g) => `<a href="${escapeHtml(g.slug)}">${escapeHtml(g.shortTitle)}</a>`
          ).join(' · '),
          '</nav>',
        ].join('')
      : '';

  const html = injectSeoIntoHtml(
    baseHtml,
    seo,
    buildSemanticPageSummaryHtml({
      heading: staticHeadingMap[parsed.normalizedRoute] || seo.title,
      description: seo.description,
      extraHtml: extraHomeLinks,
    })
  );
  return { status: 200, html, seo };
}

export async function handleRobotsTxt(_req: Request, res: Response): Promise<void> {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
  res.status(200).send(generateRobotsTxt(CANONICAL_SITE_URL));
}

async function fetchSitemapEntities(): Promise<{
  cars: SitemapCarEntry[];
  dealers: SitemapDealerEntry[];
  videos: SitemapVideoEntry[];
}> {
  const client = getSupabaseAdminClient() ?? getSupabaseClient();
  if (!client) {
    return { cars: [], dealers: [], videos: [] };
  }

  const [carsSettled, dealersSettled, videosSettled] = await Promise.allSettled([
    fetchPublicCarsFromSupabase(client),
    fetchPublicDealersForSeo(client),
    listPublicVideoBlogPosts(client, { limit: 50, offset: 0 }),
  ]);

  const cars: SitemapCarEntry[] =
    carsSettled.status === 'fulfilled' && carsSettled.value.ok
      ? carsSettled.value.cars.map((c: any) => ({
          id: String(c.id),
          slug: c.slug || null,
          status: c.status,
          updated_at: c.updated_at || null,
          created_at: c.created_at || null,
        }))
      : [];

  const dealers: SitemapDealerEntry[] =
    dealersSettled.status === 'fulfilled' && dealersSettled.value.ok
      ? dealersSettled.value.dealers.map((d) => ({
          id: d.id,
          name: d.name,
          slug: d.slug || null,
          city: d.city,
          state: d.state,
          verified_partner: d.verified_partner,
          dealer_status: d.dealer_status,
          joined_year: d.joined_year,
        }))
      : [];

  const videos: SitemapVideoEntry[] =
    videosSettled.status === 'fulfilled' && videosSettled.value.ok
      ? videosSettled.value.videos.map((v) => ({
          id: v.id,
          slug: v.slug,
          published_at: v.published_at,
          updated_at: v.updated_at,
        }))
      : [];

  return { cars, dealers, videos };
}

export async function handleSitemapXml(_req: Request, res: Response): Promise<void> {
  const { cars, dealers, videos } = await fetchSitemapEntities();
  const result = generateSitemapXml({ cars, dealers, videos, siteUrl: CANONICAL_SITE_URL });
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=900');
  res.status(200).send(result.xml);
}

export async function handleSitemapSectionXml(req: Request, res: Response): Promise<void> {
  const section = String(req.params.section || '').trim();
  const { cars, dealers, videos } = await fetchSitemapEntities();
  const result = generateSitemapXml({
    cars,
    dealers,
    videos,
    siteUrl: CANONICAL_SITE_URL,
    section,
  });
  if (!result.found) {
    res.status(404).setHeader('Content-Type', 'text/plain; charset=utf-8').send('Sitemap not found.');
    return;
  }
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=900');
  res.status(200).send(result.xml);
}

const router = Router();

router.get('/robots.txt', standardApiLimiter, handleRobotsTxt);
router.get('/sitemap.xml', standardApiLimiter, handleSitemapXml);
router.get('/sitemap-:section.xml', standardApiLimiter, handleSitemapSectionXml);

router.get('/render', standardApiLimiter, async (req: Request, res: Response) => {
  const pathParam = typeof req.query.__path === 'string' ? req.query.__path : '/';
  const extraParams = new URLSearchParams();
  for (const [key, val] of Object.entries(req.query)) {
    if (key === '__path' || key === '__route') continue;
    if (typeof val === 'string') {
      extraParams.append(key, val);
    } else if (Array.isArray(val)) {
      val.forEach((v) => {
        if (typeof v === 'string') extraParams.append(key, v);
      });
    }
  }
  const normalizedPath = pathParam.startsWith('/') ? pathParam : `/${pathParam}`;
  const queryString = extraParams.toString();
  const targetUrl = queryString ? `${normalizedPath}?${queryString}` : normalizedPath;

  const baseHtml = loadBaseIndexHtml();
  const rendered = await resolveSeoAndHtmlForRequest(targetUrl, baseHtml);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
  res.status(rendered.status).send(rendered.html);
});

export const seoRouter = router;
