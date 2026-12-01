import { useEffect } from 'react';

interface PageSeoOptions {
  title: string;
  description: string;
}

let initialDefaults: {
  title: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
} | null = null;

function getMetaContent(selector: string): string {
  const el = document.querySelector<HTMLMetaElement>(selector);
  return el?.getAttribute('content') || '';
}

function setMetaContent(selector: string, content: string): void {
  const el = document.querySelector<HTMLMetaElement>(selector);
  if (el) {
    el.setAttribute('content', content);
  }
}

export function usePageSeo({ title, description }: PageSeoOptions): void {
  useEffect(() => {
    if (typeof document === 'undefined') return;

    if (!initialDefaults) {
      initialDefaults = {
        title: document.title,
        description: getMetaContent('meta[name="description"]'),
        ogTitle: getMetaContent('meta[property="og:title"]'),
        ogDescription: getMetaContent('meta[property="og:description"]'),
      };
    }

    document.title = title;
    setMetaContent('meta[name="description"]', description);
    setMetaContent('meta[property="og:title"]', title);
    setMetaContent('meta[property="og:description"]', description);

    return () => {
      if (!initialDefaults) return;
      document.title = initialDefaults.title;
      setMetaContent('meta[name="description"]', initialDefaults.description);
      setMetaContent('meta[property="og:title"]', initialDefaults.ogTitle);
      setMetaContent('meta[property="og:description"]', initialDefaults.ogDescription);
    };
  }, [title, description]);
}
