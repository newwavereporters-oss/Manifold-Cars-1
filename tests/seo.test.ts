import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  generateRobotsTxt,
  generateSitemapXml,
  injectSeoIntoHtml,
  resolveSeoAndHtmlForRequest,
  STATIC_SITEMAP_ROUTES,
} from '../server/routes/seo.ts';
import {
  buildDealerStorefrontSeo,
  buildMarketplaceListingSeo,
  buildSeoGuideMetadata,
  buildVehicleDetailSeo,
  CANONICAL_SITE_URL,
  getStaticRouteSeo,
} from '../src/utils/seoSchema.ts';
import { SEO_HUB_GUIDES } from '../src/data/seoHubMeta.ts';
import { countSeoGuideWords, getSeoGuideContentBySlug } from '../src/data/seoGuides/index.ts';
import { parseManifoldRoute } from '../src/utils/routing.ts';

function isBlockedByRobots(robotsTxt: string, testPath: string): boolean {
  const lines = robotsTxt
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const disallows = lines
    .filter((l) => l.toLowerCase().startsWith('disallow:'))
    .map((l) => l.slice('disallow:'.length).trim())
    .filter(Boolean);

  return disallows.some((rule) => testPath.startsWith(rule));
}

test('robots.txt blocks private portals and APIs without blocking public marketplace or dealer routes', () => {
  const txt = generateRobotsTxt(CANONICAL_SITE_URL);
  assert.ok(txt.includes('User-agent: *'));
  assert.ok(txt.includes('Allow: /'));
  assert.ok(txt.includes('Sitemap: https://manifold.com.ng/sitemap.xml'));

  // Private/non-indexable paths blocked
  assert.equal(isBlockedByRobots(txt, '/admin/dashboard'), true);
  assert.equal(isBlockedByRobots(txt, '/dealer/dashboard'), true);
  assert.equal(isBlockedByRobots(txt, '/dealer/sign-in'), true);
  assert.equal(isBlockedByRobots(txt, '/dealer/register'), true);
  assert.equal(isBlockedByRobots(txt, '/api/cars'), true);

  // Public pages & assets MUST remain crawlable
  assert.equal(isBlockedByRobots(txt, '/car-marketplace'), false);
  assert.equal(isBlockedByRobots(txt, '/cars'), false);
  assert.equal(isBlockedByRobots(txt, '/cars/toyota-camry-2022'), false);
  assert.equal(isBlockedByRobots(txt, '/dealers'), false);
  assert.equal(isBlockedByRobots(txt, '/dealers/apex-luxury-motors'), false);
  assert.equal(isBlockedByRobots(txt, '/cars-for-sale-in-nigeria'), false);
  assert.equal(isBlockedByRobots(txt, '/assets/main.js'), false);

  // Verify static public/robots.txt matches dynamic generator
  const staticRobots = fs.readFileSync(path.resolve(process.cwd(), 'public', 'robots.txt'), 'utf8');
  assert.equal(staticRobots.trim(), txt.trim());
});

test('sitemap.xml includes static routes, PUBLISHED cars, and eligible dealers while excluding drafts/sold/disapproved', () => {
  const result = generateSitemapXml({
    cars: [
      {
        id: 'car-1',
        slug: 'toyota-camry-2022-lagos',
        status: 'PUBLISHED',
        updated_at: '2026-10-12T10:00:00Z',
      },
      {
        id: 'car-2',
        slug: 'draft-suv-2023',
        status: 'DRAFT',
        updated_at: '2026-10-12T10:00:00Z',
      },
      {
        id: 'car-3',
        slug: 'sold-lexus-rx350',
        status: 'SOLD',
        updated_at: '2026-10-12T10:00:00Z',
      },
      {
        id: 'car-4',
        slug: 'reserved-bmw-x5',
        status: 'RESERVED',
      },
      {
        id: 'car-5',
        slug: 'honda-accord-2021-abuja',
        status: 'PUBLISHED',
        updated_at: null,
        created_at: null,
      },
    ],
    dealers: [
      {
        id: 'dlr-1',
        business_name: 'Apex Luxury Motors',
        dealer_status: 'approved',
      },
      {
        id: 'dlr-2',
        business_name: 'Suspended Auto Hub',
        dealer_status: 'suspended',
      },
      {
        id: 'dlr-3',
        business_name: 'Rejected Dealer',
        dealer_status: 'disapproved',
      },
    ],
  });

  assert.equal(result.found, true);
  assert.ok(result.xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(result.xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));

  for (const r of STATIC_SITEMAP_ROUTES) {
    assert.ok(result.xml.includes(`<loc>https://manifold.com.ng${r.path}</loc>`), `Missing ${r.path}`);
  }

  assert.ok(result.xml.includes('<loc>https://manifold.com.ng/cars/toyota-camry-2022-lagos</loc>'));
  assert.ok(result.xml.includes('<lastmod>2026-10-12T10:00:00.000Z</lastmod>'));
  assert.ok(result.xml.includes('<loc>https://manifold.com.ng/cars/honda-accord-2021-abuja</loc>'));
  assert.ok(result.xml.includes('<loc>https://manifold.com.ng/dealers/apex-luxury-motors</loc>'));

  // Exclusions
  assert.equal(result.xml.includes('draft-suv-2023'), false);
  assert.equal(result.xml.includes('sold-lexus-rx350'), false);
  assert.equal(result.xml.includes('reserved-bmw-x5'), false);
  assert.equal(result.xml.includes('suspended-auto-hub'), false);
  assert.equal(result.xml.includes('rejected-dealer'), false);
  assert.equal(result.xml.includes('/admin'), false);
  assert.equal(result.xml.includes('/dealer/dashboard'), false);
});

test('sitemap generator automatically emits sitemapindex and split child sitemaps above threshold', () => {
  const manyCars = Array.from({ length: 5 }, (_, i) => ({
    id: `car-${i + 1}`,
    slug: `vehicle-${i + 1}`,
    status: 'PUBLISHED',
  }));
  const dealers = [{ id: 'd1', name: 'Metro Motors', dealer_status: 'approved' }];

  const indexRes = generateSitemapXml({
    cars: manyCars,
    dealers,
    splitThreshold: 3,
  });

  assert.equal(indexRes.found, true);
  assert.ok(indexRes.xml.includes('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
  assert.ok(indexRes.xml.includes('https://manifold.com.ng/sitemap-static.xml'));
  assert.ok(indexRes.xml.includes('https://manifold.com.ng/sitemap-dealers.xml'));
  assert.ok(indexRes.xml.includes('https://manifold.com.ng/sitemap-cars-1.xml'));
  assert.ok(indexRes.xml.includes('https://manifold.com.ng/sitemap-cars-2.xml'));

  const childCars1 = generateSitemapXml({
    cars: manyCars,
    dealers,
    section: 'cars-1',
    splitThreshold: 3,
  });
  assert.equal(childCars1.found, true);
  assert.equal(childCars1.urlCount, 3);
  assert.ok(childCars1.xml.includes('vehicle-1'));
  assert.equal(childCars1.xml.includes('vehicle-4'), false);

  const childCars2 = generateSitemapXml({
    cars: manyCars,
    dealers,
    section: 'cars-2',
    splitThreshold: 3,
  });
  assert.equal(childCars2.found, true);
  assert.equal(childCars2.urlCount, 2);
  assert.ok(childCars2.xml.includes('vehicle-4'));
  assert.ok(childCars2.xml.includes('vehicle-5'));
});

test('Page SEO metadata and JSON-LD builders enforce accurate canonicals, schemas, and noindex rules', () => {
  const home = getStaticRouteSeo('/car-marketplace');
  assert.equal(home.title, 'MANIFOLD | Buy Verified Cars in Nigeria');
  assert.equal(home.canonicalUrl, 'https://manifold.com.ng/car-marketplace');
  assert.equal(home.robots, 'index, follow');
  assert.ok(home.jsonLd.some((s) => s['@type'] === 'Organization'));
  assert.ok(home.jsonLd.some((s) => s['@type'] === 'WebSite' && s.potentialAction?.['@type'] === 'SearchAction'));

  const carSeo = buildVehicleDetailSeo(
    {
      id: '123',
      slug: 'toyota-camry-2022-lagos',
      title: '2022 Toyota Camry XSE',
      make: 'Toyota',
      model: 'Camry',
      year: 2022,
      body_type: 'Sedan',
      condition: 'Foreign Used',
      transmission: 'Automatic',
      fuel_type: 'Petrol',
      mileage: 32000,
      price: 32500000,
      location: 'Lekki, Lagos',
      status: 'PUBLISHED',
      gallery_image_1_url: 'https://proj.supabase.co/storage/v1/object/public/car-images/camry.jpg',
      dealer: { name: 'Apex Luxury Motors' },
    },
    'https://proj.supabase.co'
  );

  assert.equal(carSeo.title, 'Toyota Camry 2022 for Sale in Lekki | MANIFOLD');
  assert.equal(carSeo.canonicalUrl, 'https://manifold.com.ng/cars/toyota-camry-2022-lagos');
  assert.equal(carSeo.robots, 'index, follow');
  const productSchema = carSeo.jsonLd.find((s) => Array.isArray(s['@type']) && s['@type'].includes('Car'));
  assert.ok(productSchema);
  assert.equal(productSchema.offers.priceCurrency, 'NGN');
  assert.equal(productSchema.offers.price, 32500000);
  assert.equal(productSchema.offers.availability, 'https://schema.org/InStock');
  assert.equal(productSchema.aggregateRating, undefined);
  assert.equal(productSchema.review, undefined);

  const soldCarSeo = buildVehicleDetailSeo({
    id: '124',
    slug: 'sold-car',
    title: '2020 Lexus RX 350',
    make: 'Lexus',
    model: 'RX 350',
    year: 2020,
    price: 68000000,
    location: 'Abuja',
    status: 'SOLD',
  });
  assert.equal(soldCarSeo.robots, 'noindex, follow');

  const dealerSeo = buildDealerStorefrontSeo({
    name: 'Apex Luxury Motors',
    permalinkSlug: 'apex-luxury-motors',
    city: 'Lekki',
    state: 'Lagos',
    vehicleCount: 4,
  });
  assert.equal(dealerSeo.canonicalUrl, 'https://manifold.com.ng/dealers/apex-luxury-motors');
  assert.equal(dealerSeo.robots, 'index, follow');
  const autoDealerSchema = dealerSeo.jsonLd.find((s) => s['@type'] === 'AutoDealer');
  assert.ok(autoDealerSchema);
  assert.equal(autoDealerSchema.telephone, undefined);
  assert.equal(autoDealerSchema.email, undefined);

  // Marketplace clean make vs noisy facet canonical/noindex rules
  const toyotaSeo = buildMarketplaceListingSeo('make=Toyota');
  assert.equal(toyotaSeo.robots, 'index, follow');
  assert.equal(toyotaSeo.canonicalUrl, 'https://manifold.com.ng/cars?make=Toyota');

  const noisyFacetSeo = buildMarketplaceListingSeo('make=Toyota&maxPrice=40000000&sort=price_asc');
  assert.equal(noisyFacetSeo.robots, 'noindex, follow');
  assert.equal(noisyFacetSeo.canonicalUrl, 'https://manifold.com.ng/cars');

  // Private/error portals must be noindex
  assert.equal(getStaticRouteSeo('/admin/dashboard').robots, 'noindex, nofollow');
  assert.equal(getStaticRouteSeo('/dealer/dashboard').robots, 'noindex, nofollow');
  assert.equal(getStaticRouteSeo('/404').robots, 'noindex, nofollow');
});

test('HTML injection writes escaped SEO tags, valid JSON-LD, and HTTP 404 status on unknown paths', async () => {
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');

  const homeRendered = await resolveSeoAndHtmlForRequest('/car-marketplace', indexHtml);
  assert.equal(homeRendered.status, 200);
  assert.ok(homeRendered.html.includes('<title>MANIFOLD | Buy Verified Cars in Nigeria</title>'));
  assert.ok(homeRendered.html.includes('<link rel="canonical" href="https://manifold.com.ng/car-marketplace" />'));
  assert.ok(
    homeRendered.html.includes(
      '<meta name="google-site-verification" content="UN8_Z_CX9s3-2OdhYiBuvrhII0sJvUGn1-iB7kEteV8" />'
    )
  );
  assert.ok(homeRendered.html.includes('<script id="manifold-structured-data" type="application/ld+json">'));
  assert.ok(homeRendered.html.includes('Find the right car. With confidence.'));

  const notFoundRendered = await resolveSeoAndHtmlForRequest('/unknown/deep/path', indexHtml);
  assert.equal(notFoundRendered.status, 404);
  assert.ok(notFoundRendered.html.includes('<meta name="robots" content="noindex, nofollow" />'));

  const adminRendered = await resolveSeoAndHtmlForRequest('/admin/dashboard', indexHtml);
  assert.equal(adminRendered.status, 200);
  assert.ok(adminRendered.html.includes('<meta name="robots" content="noindex, nofollow" />'));

  // XSS / script breakout escape check inside JSON-LD
  const injected = injectSeoIntoHtml(indexHtml, {
    title: 'Test </title><script>',
    description: 'Safe "desc"',
    canonicalUrl: 'https://manifold.com.ng/cars',
    robots: 'index, follow',
    ogType: 'website',
    ogImage: 'https://manifold.com.ng/icons/splash-1280x720.png',
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: '</script><script>alert(1)</script>' }],
  });
  assert.equal(injected.includes('</script><script>alert(1)'), false);
  assert.ok(injected.includes('\\u003c/script>'));
});

test('15-page automotive SEO content hub satisfies depth (>=1500 words), unique titles, routing, SSR, and sitemap coverage', async () => {
  assert.equal(SEO_HUB_GUIDES.length, 15, 'Must define exactly 15 SEO guide pages');

  const slugs = new Set<string>();
  const seoTitles = new Set<string>();
  const h1s = new Set<string>();
  const descriptions = new Set<string>();

  const sitemapResult = generateSitemapXml({ cars: [], dealers: [] });
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');

  for (const guide of SEO_HUB_GUIDES) {
    assert.ok(guide.slug.startsWith('/'), `Slug must start with '/': ${guide.slug}`);
    assert.ok(/^Manifold Cars \| .+$/.test(guide.seoTitle), `Invalid SEO title format: ${guide.seoTitle}`);

    assert.equal(slugs.has(guide.slug), false, `Duplicate slug: ${guide.slug}`);
    assert.equal(seoTitles.has(guide.seoTitle), false, `Duplicate SEO title: ${guide.seoTitle}`);
    assert.equal(h1s.has(guide.h1), false, `Duplicate H1: ${guide.h1}`);
    assert.equal(descriptions.has(guide.metaDescription), false, `Duplicate meta description: ${guide.slug}`);

    slugs.add(guide.slug);
    seoTitles.add(guide.seoTitle);
    h1s.add(guide.h1);
    descriptions.add(guide.metaDescription);

    // Article prose & mid-article split verification
    const content = getSeoGuideContentBySlug(guide.slug);
    assert.ok(content, `Missing article content for ${guide.slug}`);
    assert.ok(content.beforeListingsSections.length >= 2, `Expected pre-listings sections for ${guide.slug}`);
    assert.ok(content.afterListingsSections.length >= 2, `Expected post-listings sections for ${guide.slug}`);

    const wordCount = countSeoGuideWords(guide.slug);
    assert.ok(
      wordCount >= 1500,
      `Guide ${guide.slug} has ${wordCount} words; expected >= 1500`
    );

    // Route parsing must NOT collapse into /:dealerSlug
    const parsed = parseManifoldRoute(guide.slug);
    assert.equal(parsed.isKnownRoute, true, `Route not marked known: ${guide.slug}`);
    assert.equal(parsed.normalizedRoute, guide.slug, `Route misrouted to ${parsed.normalizedRoute}`);
    assert.equal(parsed.dealerSlug, null, `Route collided with dealerSlug: ${guide.slug}`);

    // Sitemap inclusion
    assert.ok(
      STATIC_SITEMAP_ROUTES.some((r) => r.path === guide.slug),
      `Missing from STATIC_SITEMAP_ROUTES: ${guide.slug}`
    );
    assert.ok(
      sitemapResult.xml.includes(`<loc>https://manifold.com.ng${guide.slug}</loc>`),
      `Missing from sitemap XML: ${guide.slug}`
    );

    // JSON-LD & SEO metadata builder
    const builtSeo = buildSeoGuideMetadata(guide);
    assert.equal(builtSeo.title, guide.seoTitle);
    assert.equal(builtSeo.canonicalUrl, `https://manifold.com.ng${guide.slug}`);
    assert.equal(builtSeo.robots, 'index, follow');
    assert.ok(builtSeo.jsonLd.some((s) => s['@type'] === 'Article'));
    assert.ok(builtSeo.jsonLd.some((s) => s['@type'] === 'WebPage'));
    assert.ok(builtSeo.jsonLd.some((s) => s['@type'] === 'BreadcrumbList'));
    assert.ok(builtSeo.jsonLd.some((s) => s['@type'] === 'FAQPage'));

    // SSR metadata & semantic HTML rendering
    const rendered = await resolveSeoAndHtmlForRequest(guide.slug, indexHtml);
    assert.equal(rendered.status, 200, `Expected SSR 200 for ${guide.slug}`);
    assert.equal(rendered.seo.title, guide.seoTitle);
    assert.ok(
      rendered.html.includes(`<link rel="canonical" href="https://manifold.com.ng${guide.slug}" />`),
      `Canonical missing in SSR HTML for ${guide.slug}`
    );
    assert.ok(
      rendered.html.includes(guide.h1.replace(/&/g, '&amp;')),
      `H1 missing in SSR semantic HTML for ${guide.slug}`
    );
  }
});

test('Footer and HomePage render crawlable SEO hub navigation links and three-paragraph expansion', () => {
  const footerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'components', 'Footer.tsx'), 'utf8');
  assert.ok(footerSrc.includes('SEO_HUB_GUIDES'));
  assert.ok(footerSrc.includes('Nigerian Car Buying Guides'));
  assert.ok(footerSrc.includes('href={guide.slug}'));

  const homeSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'pages', 'HomePage.tsx'), 'utf8');
  assert.ok(homeSrc.includes('Ready to find your next car?'));
  assert.ok(homeSrc.includes('/cars-for-sale-in-nigeria'));
  assert.ok(homeSrc.includes('/tokunbo-cars-in-nigeria'));
  assert.ok(homeSrc.includes('/how-to-inspect-a-used-car-in-nigeria'));

  const seoPageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'pages', 'SeoGuidePage.tsx'), 'utf8');
  assert.ok(seoPageSrc.includes('<LatestAvailableCarsSection'));
  assert.ok(seoPageSrc.includes('limit={10}'));
});
