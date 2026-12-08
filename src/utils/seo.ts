import { useEffect } from 'react';
import { CANONICAL_SITE_URL, DEFAULT_OG_IMAGE_URL } from './seoSchema';

export interface PageSeoOptions {
  title: string;
  description: string;
  canonicalUrl?: string;
  robots?: 'index, follow' | 'noindex, nofollow' | 'noindex, follow';
  ogType?: 'website' | 'article' | 'product';
  ogImage?: string;
  jsonLd?: Record<string, any>[];
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function upsertJsonLd(schemas: Record<string, any>[]): void {
  const existing = document.getElementById('manifold-structured-data');
  if (!schemas || schemas.length === 0) {
    if (existing) existing.remove();
    return;
  }

  let script = existing as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'manifold-structured-data';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(schemas.length === 1 ? schemas[0] : schemas);
}

export function applyDocumentSeo(options: PageSeoOptions): void {
  if (typeof document === 'undefined') return;

  const canonical =
    options.canonicalUrl ||
    `${CANONICAL_SITE_URL}${
      typeof window !== 'undefined' ? window.location.pathname : '/car-marketplace'
    }`;
  const robots = options.robots || 'index, follow';
  const ogType = options.ogType || 'website';
  const ogImage = options.ogImage || DEFAULT_OG_IMAGE_URL;

  document.title = options.title;
  upsertMeta('name', 'description', options.description);
  upsertMeta('name', 'robots', robots);
  upsertCanonical(canonical);

  upsertMeta('property', 'og:site_name', 'MANIFOLD');
  upsertMeta('property', 'og:type', ogType);
  upsertMeta('property', 'og:title', options.title);
  upsertMeta('property', 'og:description', options.description);
  upsertMeta('property', 'og:url', canonical);
  upsertMeta('property', 'og:image', ogImage);

  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', options.title);
  upsertMeta('name', 'twitter:description', options.description);
  upsertMeta('name', 'twitter:image', ogImage);

  upsertJsonLd(options.jsonLd || []);
}

export function usePageSeo(options: PageSeoOptions, enabled = true): void {
  const jsonLdKey = JSON.stringify(options.jsonLd || []);

  useEffect(() => {
    if (!enabled) return;
    applyDocumentSeo(options);
  }, [
    enabled,
    options.title,
    options.description,
    options.canonicalUrl,
    options.robots,
    options.ogType,
    options.ogImage,
    jsonLdKey,
  ]);
}
