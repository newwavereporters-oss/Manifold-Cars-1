import { isApprovedVehicleImageUrl } from './vehicleImageUrl.js';
import { getSeoGuideMetaBySlug, SeoGuideMeta } from '../data/seoHubMeta.js';

function formatNgnCurrency(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

export const CANONICAL_SITE_URL = 'https://manifold.com.ng';
export const DEFAULT_OG_IMAGE_URL = `${CANONICAL_SITE_URL}/icons/splash-1280x720.png`;
export const ORGANIZATION_LOGO_URL = `${CANONICAL_SITE_URL}/icons/icon-512.png`;

export interface SeoPageMetadata {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: 'index, follow' | 'noindex, nofollow' | 'noindex, follow';
  ogType: 'website' | 'article' | 'product';
  ogImage: string;
  jsonLd: Record<string, any>[];
}

export function buildCanonicalUrl(pathname: string, query?: string): string {
  let cleanPath = (pathname || '/car-marketplace').trim();
  if (!cleanPath.startsWith('/')) cleanPath = `/${cleanPath}`;
  if (cleanPath === '/' || cleanPath === '/marketplace') {
    cleanPath = '/car-marketplace';
  } else if (cleanPath === '/world') {
    cleanPath = '/3d-world';
  }
  const cleanQuery = (query || '').replace(/^\?/, '').trim();
  return cleanQuery
    ? `${CANONICAL_SITE_URL}${cleanPath}?${cleanQuery}`
    : `${CANONICAL_SITE_URL}${cleanPath}`;
}

export function buildOrganizationSchema(): Record<string, any> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'MANIFOLD',
    url: `${CANONICAL_SITE_URL}/car-marketplace`,
    logo: ORGANIZATION_LOGO_URL,
    description:
      'Verified automotive marketplace in Nigeria connecting buyers with approved dealerships, vehicle details, and inspection support.',
    email: 'concierge@manifold.ng',
    areaServed: {
      '@type': 'Country',
      name: 'Nigeria',
    },
  };
}

export function buildWebSiteSchema(): Record<string, any> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'MANIFOLD',
    url: `${CANONICAL_SITE_URL}/car-marketplace`,
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${CANONICAL_SITE_URL}/cars?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

export function buildWebPageSchema(params: {
  name: string;
  description: string;
  url: string;
}): Record<string, any> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: params.name,
    description: params.description,
    url: params.url,
    isPartOf: {
      '@type': 'WebSite',
      name: 'MANIFOLD',
      url: `${CANONICAL_SITE_URL}/car-marketplace`,
    },
  };
}

export function buildBreadcrumbListSchema(
  items: Array<{ name: string; url: string }>
): Record<string, any> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export interface VehicleSeoInput {
  id: string;
  slug?: string;
  title: string;
  make: string;
  model: string;
  year: number;
  trim?: string;
  body_type?: string;
  condition?: string;
  transmission?: string;
  fuel_type?: string;
  mileage?: number;
  exterior_color?: string;
  price?: number;
  location?: string;
  state?: string;
  status?: string;
  description?: string;
  gallery_image_1_url?: string | null;
  gallery_image_2_url?: string | null;
  additional_images?: string[];
  dealer?: {
    name?: string;
    city?: string;
    state?: string;
  };
}

export function buildVehicleDetailSeo(
  car: VehicleSeoInput,
  supabaseUrl?: string | null
): SeoPageMetadata {
  const pathSlug = encodeURIComponent(car.slug || car.id);
  const canonicalUrl = buildCanonicalUrl(`/cars/${pathSlug}`);
  const primaryLocation = (car.location || car.state || 'Nigeria').split(',')[0].trim();
  const titleCore = `${car.make} ${car.model} ${car.year}`.trim();
  const title = `${titleCore} for Sale in ${primaryLocation} | MANIFOLD`;

  const priceText =
    typeof car.price === 'number' && car.price > 0 ? ` Listed at ${formatNgnCurrency(car.price)}.` : '';
  const description = `Explore this ${titleCore} listed on MANIFOLD in ${primaryLocation}.${priceText} View specifications, photos, and dealer details to buy with confidence.`.slice(
    0,
    160
  );

  const rawImages = Array.from(
    new Set(
      [car.gallery_image_1_url, car.gallery_image_2_url, ...(car.additional_images || [])]
        .map((u) => (u || '').trim())
        .filter((u) => u && isApprovedVehicleImageUrl(u, supabaseUrl || null))
    )
  ).slice(0, 8);

  const ogImage = rawImages[0] || DEFAULT_OG_IMAGE_URL;
  const upperStatus = String(car.status || '').trim().toUpperCase();
  const isSold = upperStatus === 'SOLD';
  const isPublished = upperStatus === 'PUBLISHED';

  const conditionLower = String(car.condition || '').trim().toLowerCase();
  const itemCondition =
    conditionLower === 'brand new' || conditionLower === 'new'
      ? 'https://schema.org/NewCondition'
      : 'https://schema.org/UsedCondition';

  const vehicleProductSchema: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': ['Product', 'Car'],
    name: car.title || titleCore,
    description:
      (car.description || '').trim() ||
      `${titleCore} ${car.body_type || ''} for sale in ${primaryLocation}, Nigeria.`,
    url: canonicalUrl,
    brand: {
      '@type': 'Brand',
      name: car.make,
    },
    model: car.model,
    vehicleModelDate: String(car.year),
    ...(car.body_type ? { bodyType: car.body_type } : {}),
    ...(car.transmission ? { vehicleTransmission: car.transmission } : {}),
    ...(car.fuel_type ? { fuelType: car.fuel_type } : {}),
    ...(car.exterior_color ? { color: car.exterior_color } : {}),
    ...(typeof car.mileage === 'number' && car.mileage > 0
      ? {
          mileageFromOdo: {
            '@type': 'QuantitativeValue',
            value: car.mileage,
            unitCode: 'KMT',
          },
        }
      : {}),
    itemCondition,
    ...(rawImages.length > 0 ? { image: rawImages } : {}),
    ...(typeof car.price === 'number' && car.price > 0
      ? {
          offers: {
            '@type': 'Offer',
            url: canonicalUrl,
            priceCurrency: 'NGN',
            price: car.price,
            availability: isSold
              ? 'https://schema.org/SoldOut'
              : 'https://schema.org/InStock',
            itemCondition,
            ...(car.dealer?.name
              ? {
                  seller: {
                    '@type': 'AutoDealer',
                    name: car.dealer.name,
                  },
                }
              : {}),
          },
        }
      : {}),
  };

  const breadcrumbs = buildBreadcrumbListSchema([
    { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
    { name: 'Marketplace', url: buildCanonicalUrl('/cars') },
    ...(car.make
      ? [{ name: car.make, url: buildCanonicalUrl('/cars', `make=${encodeURIComponent(car.make)}`) }]
      : []),
    { name: car.title || titleCore, url: canonicalUrl },
  ]);

  return {
    title,
    description,
    canonicalUrl,
    robots: isPublished ? 'index, follow' : 'noindex, follow',
    ogType: 'product',
    ogImage,
    jsonLd: [
      vehicleProductSchema,
      breadcrumbs,
      buildWebPageSchema({ name: title, description, url: canonicalUrl }),
    ],
  };
}

export interface DealerSeoInput {
  name: string;
  permalinkSlug: string;
  city?: string;
  state?: string;
  vehicleCount?: number;
}

export function buildDealerStorefrontSeo(dealer: DealerSeoInput): SeoPageMetadata {
  const canonicalUrl = buildCanonicalUrl(`/dealers/${encodeURIComponent(dealer.permalinkSlug)}`);
  const locationParts = [dealer.city, dealer.state].filter(Boolean).join(', ') || 'Nigeria';
  const title = `${dealer.name} Showroom in ${locationParts} | MANIFOLD`;
  const countText =
    typeof dealer.vehicleCount === 'number' && dealer.vehicleCount > 0
      ? ` Browse ${dealer.vehicleCount} published vehicle${dealer.vehicleCount === 1 ? '' : 's'}.`
      : '';
  const description = `Explore verified listings from ${dealer.name} in ${locationParts} on MANIFOLD.${countText} Compare vehicle specifications and connect directly.`.slice(
    0,
    160
  );

  const dealerSchema: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': 'AutoDealer',
    name: dealer.name,
    url: canonicalUrl,
    address: {
      '@type': 'PostalAddress',
      ...(dealer.city ? { addressLocality: dealer.city } : {}),
      ...(dealer.state ? { addressRegion: dealer.state } : {}),
      addressCountry: 'NG',
    },
  };

  const breadcrumbs = buildBreadcrumbListSchema([
    { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
    { name: 'Dealers', url: buildCanonicalUrl('/dealers') },
    { name: dealer.name, url: canonicalUrl },
  ]);

  return {
    title,
    description,
    canonicalUrl,
    robots: 'index, follow',
    ogType: 'website',
    ogImage: DEFAULT_OG_IMAGE_URL,
    jsonLd: [
      dealerSchema,
      breadcrumbs,
      buildWebPageSchema({ name: title, description, url: canonicalUrl }),
    ],
  };
}

export function buildMarketplaceListingSeo(queryString: string): SeoPageMetadata {
  const params = new URLSearchParams((queryString || '').replace(/^\?/, ''));
  const make = (params.get('make') || '').trim();
  const bodyType = (params.get('type') || params.get('bodyType') || '').trim();
  const condition = (params.get('condition') || '').trim();
  const hasComplexFacet = Boolean(
    params.get('q') ||
      params.get('ai') ||
      params.get('minPrice') ||
      params.get('maxPrice') ||
      params.get('yearFrom') ||
      params.get('yearTo') ||
      params.get('maxMileage') ||
      params.get('transmission') ||
      params.get('fuelType') ||
      params.get('driveType') ||
      params.get('location') ||
      params.get('sort') ||
      params.get('featured')
  );

  const singleMakeOnly = Boolean(make && !bodyType && !condition && !hasComplexFacet);
  const singleTypeOnly = Boolean(bodyType && !make && !condition && !hasComplexFacet);

  let title = 'Verified Cars for Sale in Nigeria | MANIFOLD Marketplace';
  let description =
    'Browse verified cars for sale from approved Nigerian dealerships. Filter by make, model, body type, budget, and location on MANIFOLD.';
  let canonicalUrl = buildCanonicalUrl('/cars');
  let robots: SeoPageMetadata['robots'] = 'index, follow';

  if (singleMakeOnly) {
    title = `${make} Cars for Sale in Nigeria | MANIFOLD Marketplace`;
    description = `Compare ${make} vehicles for sale from trusted dealerships across Nigeria on MANIFOLD. View prices, specifications, and dealer locations.`;
    canonicalUrl = buildCanonicalUrl('/cars', `make=${encodeURIComponent(make)}`);
  } else if (singleTypeOnly) {
    title = `${bodyType} Cars for Sale in Nigeria | MANIFOLD Marketplace`;
    description = `Explore ${bodyType} vehicles listed by verified Nigerian dealers on MANIFOLD. Filter by budget, mileage, and location.`;
    canonicalUrl = buildCanonicalUrl('/cars', `type=${encodeURIComponent(bodyType)}`);
  } else if (hasComplexFacet || (make && bodyType) || condition) {
    robots = 'noindex, follow';
    canonicalUrl = buildCanonicalUrl('/cars');
  }

  return {
    title,
    description,
    canonicalUrl,
    robots,
    ogType: 'website',
    ogImage: DEFAULT_OG_IMAGE_URL,
    jsonLd: [
      buildWebPageSchema({ name: title, description, url: canonicalUrl }),
      buildBreadcrumbListSchema([
        { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
        { name: 'Marketplace', url: canonicalUrl },
      ]),
    ],
  };
}

export function buildSeoGuideMetadata(guide: SeoGuideMeta): SeoPageMetadata {
  const canonicalUrl = buildCanonicalUrl(guide.slug);

  const articleSchema: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: guide.h1,
    name: guide.seoTitle,
    description: guide.metaDescription,
    url: canonicalUrl,
    mainEntityOfPage: canonicalUrl,
    datePublished: guide.publishedDate,
    dateModified: guide.lastReviewedDate,
    inLanguage: 'en-NG',
    author: {
      '@type': 'Organization',
      name: guide.author,
      url: `${CANONICAL_SITE_URL}/about`,
    },
    publisher: {
      '@type': 'Organization',
      name: 'MANIFOLD',
      url: `${CANONICAL_SITE_URL}/car-marketplace`,
      logo: {
        '@type': 'ImageObject',
        url: ORGANIZATION_LOGO_URL,
      },
    },
    about: {
      '@type': 'Place',
      name: 'Nigeria',
    },
  };

  const breadcrumbs = buildBreadcrumbListSchema([
    { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
    { name: 'Marketplace', url: buildCanonicalUrl('/cars') },
    { name: guide.shortTitle, url: canonicalUrl },
  ]);

  const schemas: Record<string, any>[] = [
    articleSchema,
    buildWebPageSchema({
      name: guide.seoTitle,
      description: guide.metaDescription,
      url: canonicalUrl,
    }),
    breadcrumbs,
  ];

  if (guide.faqs && guide.faqs.length > 0) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: guide.faqs.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer,
        },
      })),
    });
  }

  return {
    title: guide.seoTitle,
    description: guide.metaDescription,
    canonicalUrl,
    robots: 'index, follow',
    ogType: 'article',
    ogImage: DEFAULT_OG_IMAGE_URL,
    jsonLd: schemas,
  };
}

export function getStaticRouteSeo(
  normalizedRoute: string,
  queryString = ''
): SeoPageMetadata {
  const matchedGuide = getSeoGuideMetaBySlug(normalizedRoute);
  if (matchedGuide) {
    return buildSeoGuideMetadata(matchedGuide);
  }
  if (normalizedRoute === '/' || normalizedRoute === '/car-marketplace' || normalizedRoute === '/marketplace') {
    const url = buildCanonicalUrl('/car-marketplace');
    const title = 'MANIFOLD | Buy Verified Cars in Nigeria';
    const description =
      'Discover verified cars for sale in Nigeria on MANIFOLD. Compare vehicle prices, explore trusted dealers and find your next car with confidence.';
    return {
      title,
      description,
      canonicalUrl: url,
      robots: 'index, follow',
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE_URL,
      jsonLd: [
        buildOrganizationSchema(),
        buildWebSiteSchema(),
        buildWebPageSchema({ name: title, description, url }),
      ],
    };
  }

  if (normalizedRoute === '/cars') {
    return buildMarketplaceListingSeo(queryString);
  }

  if (normalizedRoute === '/dealers') {
    const url = buildCanonicalUrl('/dealers');
    const title = 'Verified Car Dealers in Nigeria | MANIFOLD Directory';
    const description =
      'Browse approved car dealerships across Lagos, Abuja, and Nigeria on MANIFOLD. Open individual dealer showrooms and inspect live stock.';
    return {
      title,
      description,
      canonicalUrl: url,
      robots: 'index, follow',
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE_URL,
      jsonLd: [
        buildWebPageSchema({ name: title, description, url }),
        buildBreadcrumbListSchema([
          { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
          { name: 'Dealers', url },
        ]),
      ],
    };
  }

  if (normalizedRoute === '/reviews') {
    const url = buildCanonicalUrl('/reviews');
    const title = 'Car Reviews & Buying Guides in Nigeria | MANIFOLD';
    const description =
      'Watch MANIFOLD automotive video reviews, inspection tips, and Nigerian car buying guides before choosing your next vehicle.';
    return {
      title,
      description,
      canonicalUrl: url,
      robots: 'index, follow',
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE_URL,
      jsonLd: [
        buildWebPageSchema({ name: title, description, url }),
        buildBreadcrumbListSchema([
          { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
          { name: 'Reviews & Guides', url },
        ]),
      ],
    };
  }

  if (normalizedRoute === '/video-blog') {
    const url = buildCanonicalUrl('/video-blog');
    const title = 'Manifold Cars | Car Video Blog';
    const description =
      'Watch car reviews, vehicle walkarounds, buying guides and automotive videos on MANIFOLD. Explore cars and learn more before making your next vehicle purchase.';
    return {
      title,
      description,
      canonicalUrl: url,
      robots: 'index, follow',
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE_URL,
      jsonLd: [
        buildWebPageSchema({ name: title, description, url }),
        buildBreadcrumbListSchema([
          { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
          { name: 'Car Video Blog', url },
        ]),
      ],
    };
  }

  if (normalizedRoute === '/car-hunt') {
    const url = buildCanonicalUrl('/car-hunt');
    const title = 'MANIFOLD Car Hunt | Source Verified Cars in Nigeria';
    const description =
      'Submit your budget and preferred model to MANIFOLD Car Hunt. Our specialists source matching vehicles across verified Nigerian dealerships.';
    return {
      title,
      description,
      canonicalUrl: url,
      robots: 'index, follow',
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE_URL,
      jsonLd: [
        buildWebPageSchema({ name: title, description, url }),
        buildBreadcrumbListSchema([
          { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
          { name: 'Car Hunt', url },
        ]),
      ],
    };
  }

  if (normalizedRoute === '/sell-a-car') {
    const url = buildCanonicalUrl('/sell-a-car');
    const title = 'Sell Your Car in Nigeria | MANIFOLD Marketplace';
    const description =
      'List your vehicle or connect with MANIFOLD to reach verified automotive buyers across Nigeria quickly and transparently.';
    return {
      title,
      description,
      canonicalUrl: url,
      robots: 'index, follow',
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE_URL,
      jsonLd: [
        buildWebPageSchema({ name: title, description, url }),
        buildBreadcrumbListSchema([
          { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
          { name: 'Sell a Car', url },
        ]),
      ],
    };
  }

  if (normalizedRoute === '/services') {
    const url = buildCanonicalUrl('/services');
    const title = 'Vehicle Inspection & Buying Services | MANIFOLD';
    const description =
      'Explore MANIFOLD pre-purchase diagnostics, dealer sourcing, buying concierge, and ownership support across Nigeria.';
    return {
      title,
      description,
      canonicalUrl: url,
      robots: 'index, follow',
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE_URL,
      jsonLd: [
        buildWebPageSchema({ name: title, description, url }),
        buildBreadcrumbListSchema([
          { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
          { name: 'Services', url },
        ]),
      ],
    };
  }

  if (normalizedRoute === '/about') {
    const url = buildCanonicalUrl('/about');
    const title = 'About MANIFOLD | Connected Nigerian Car Marketplace';
    const description =
      'Learn how MANIFOLD connects Nigerian vehicle buyers, verified dealerships, inspection support, and automotive services.';
    return {
      title,
      description,
      canonicalUrl: url,
      robots: 'index, follow',
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE_URL,
      jsonLd: [
        buildOrganizationSchema(),
        buildWebPageSchema({ name: title, description, url }),
        buildBreadcrumbListSchema([
          { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
          { name: 'About', url },
        ]),
      ],
    };
  }

  if (normalizedRoute === '/partners') {
    const url = buildCanonicalUrl('/partners');
    const title = 'MANIFOLD Partnerships | Dealership & Auto Ecosystem';
    const description =
      'Partner with MANIFOLD across automotive dealerships, vehicle inspections, media, and mobility services in Nigeria.';
    return {
      title,
      description,
      canonicalUrl: url,
      robots: 'index, follow',
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE_URL,
      jsonLd: [
        buildWebPageSchema({ name: title, description, url }),
        buildBreadcrumbListSchema([
          { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
          { name: 'Partners', url },
        ]),
      ],
    };
  }

  if (normalizedRoute === '/3d-world' || normalizedRoute === '/world') {
    const url = buildCanonicalUrl('/3d-world');
    const title = 'MANIFOLD 3D World | Interactive Automotive Showcase';
    const description =
      'Drive through MANIFOLD 3D World, explore interactive virtual showrooms, and inspect featured Nigerian dealership vehicles.';
    return {
      title,
      description,
      canonicalUrl: url,
      robots: 'index, follow',
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE_URL,
      jsonLd: [
        buildWebPageSchema({ name: title, description, url }),
        buildBreadcrumbListSchema([
          { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
          { name: '3D World', url },
        ]),
      ],
    };
  }

  // Private Admin / Dealer Portal / Unmatched Routes -> strictly noindex, nofollow
  const privateUrl = buildCanonicalUrl(normalizedRoute);
  const isPrivatePortal =
    normalizedRoute.startsWith('/admin') || normalizedRoute.startsWith('/dealer');
  return {
    title: isPrivatePortal ? 'MANIFOLD Portal' : 'Page Not Found | MANIFOLD',
    description: isPrivatePortal
      ? 'MANIFOLD operational management portal.'
      : 'The requested page could not be found on MANIFOLD.',
    canonicalUrl: privateUrl,
    robots: 'noindex, nofollow',
    ogType: 'website',
    ogImage: DEFAULT_OG_IMAGE_URL,
    jsonLd: [],
  };
}

export interface VideoBlogSeoInput {
  slug: string;
  title: string;
  description: string;
  embed_url: string;
  thumbnail_url?: string | null;
  category?: string | null;
  published_at?: string | null;
  updated_at?: string | null;
}

export function buildVideoBlogDetailSeo(video: VideoBlogSeoInput): SeoPageMetadata {
  const canonicalUrl = buildCanonicalUrl(`/video-blog/${encodeURIComponent(video.slug)}`);
  const title = `${video.title} | Car Video Blog | MANIFOLD`;
  const description = (video.description || '').trim().slice(0, 160) ||
    'Watch this automotive video review and buying guide on the MANIFOLD Car Video Blog.';
  const ogImage = (video.thumbnail_url || '').trim() || DEFAULT_OG_IMAGE_URL;
  const uploadDate = video.published_at || video.updated_at || new Date().toISOString();

  const videoObjectSchema: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: video.title,
    description,
    thumbnailUrl: [ogImage],
    uploadDate,
    embedUrl: video.embed_url,
    url: canonicalUrl,
    publisher: {
      '@type': 'Organization',
      name: 'MANIFOLD',
      logo: {
        '@type': 'ImageObject',
        url: ORGANIZATION_LOGO_URL,
      },
    },
  };

  const blogPostingSchema: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: video.title,
    description,
    image: ogImage,
    url: canonicalUrl,
    mainEntityOfPage: canonicalUrl,
    datePublished: uploadDate,
    dateModified: video.updated_at || uploadDate,
    articleSection: video.category || 'Car Review',
    author: {
      '@type': 'Organization',
      name: 'MANIFOLD',
    },
    publisher: {
      '@type': 'Organization',
      name: 'MANIFOLD',
      logo: {
        '@type': 'ImageObject',
        url: ORGANIZATION_LOGO_URL,
      },
    },
  };

  const breadcrumbs = buildBreadcrumbListSchema([
    { name: 'Home', url: buildCanonicalUrl('/car-marketplace') },
    { name: 'Car Video Blog', url: buildCanonicalUrl('/video-blog') },
    { name: video.title, url: canonicalUrl },
  ]);

  return {
    title,
    description,
    canonicalUrl,
    robots: 'index, follow',
    ogType: 'article',
    ogImage,
    jsonLd: [
      videoObjectSchema,
      blogPostingSchema,
      breadcrumbs,
      buildWebPageSchema({ name: title, description, url: canonicalUrl }),
    ],
  };
}
