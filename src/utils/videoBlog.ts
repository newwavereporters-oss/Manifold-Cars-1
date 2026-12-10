import { extractYouTubeVideoId, getYouTubeFallbackThumbnailUrl } from './youtube.js';

export type VideoProvider = 'youtube' | 'vimeo';

export type VideoBlogStatus = 'draft' | 'published' | 'archived';

export const VIDEO_BLOG_CATEGORIES = [
  'Car Review',
  'Walkaround',
  'Buying Guide',
  'Comparison',
  'Maintenance',
  'Market Insights',
] as const;

export type VideoBlogCategory = (typeof VIDEO_BLOG_CATEGORIES)[number];

export interface ParsedVideoLink {
  provider: VideoProvider;
  videoId: string;
  canonicalUrl: string;
  embedUrl: string;
  defaultThumbnailUrl: string;
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
  'www.youtu.be',
]);

const VIMEO_HOSTS = new Set([
  'vimeo.com',
  'www.vimeo.com',
  'player.vimeo.com',
]);

export function containsUnsafeMarkup(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    value.includes('<') ||
    value.includes('>') ||
    lower.includes('javascript:') ||
    lower.includes('vbscript:') ||
    lower.includes('data:') ||
    lower.includes('onerror=') ||
    lower.includes('onload=')
  );
}

export function extractVimeoVideoId(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || containsUnsafeMarkup(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!VIMEO_HOSTS.has(host)) return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  // Match /12345678, /video/12345678, /channels/<name>/12345678, /groups/<name>/videos/12345678
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const seg = segments[i];
    if (/^[0-9]{5,14}$/.test(seg)) {
      return seg;
    }
  }

  return null;
}

/**
 * Strictly validates and normalizes a video URL to an approved YouTube or Vimeo link.
 * Rejects raw HTML, <iframe> tags, javascript: URLs, and arbitrary untrusted domains.
 */
export function parseVideoBlogUrl(rawInput: string | null | undefined): ParsedVideoLink | null {
  const trimmed = (rawInput || '').trim();
  if (!trimmed || trimmed.length > 500 || containsUnsafeMarkup(trimmed)) {
    return null;
  }

  // Raw IDs without host are NOT accepted as public Video Blog URLs unless clearly formatted
  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();

  if (YOUTUBE_HOSTS.has(host)) {
    const ytId = extractYouTubeVideoId(trimmed);
    if (!ytId) return null;
    return {
      provider: 'youtube',
      videoId: ytId,
      canonicalUrl: `https://www.youtube.com/watch?v=${ytId}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?rel=0`,
      defaultThumbnailUrl: getYouTubeFallbackThumbnailUrl(ytId),
    };
  }

  if (VIMEO_HOSTS.has(host)) {
    const vimeoId = extractVimeoVideoId(trimmed);
    if (!vimeoId) return null;
    return {
      provider: 'vimeo',
      videoId: vimeoId,
      canonicalUrl: `https://vimeo.com/${vimeoId}`,
      embedUrl: `https://player.vimeo.com/video/${vimeoId}?dnt=1`,
      defaultThumbnailUrl: `https://vumbnail.com/${vimeoId}.jpg`,
    };
  }

  return null;
}

export function validateVideoThumbnailUrl(rawUrl?: string | null): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  if (trimmed.length > 1000 || containsUnsafeMarkup(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
      host.includes(':')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function slugifyVideoTitle(title: string): string {
  const base = (title || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
  return base || 'video-blog-post';
}

export function mapCategoryToLegacyVideoType(
  category?: string | null
): 'full_review' | 'walkaround' | 'car_hunt' | 'buying_guide' {
  const lower = (category || '').trim().toLowerCase();
  if (lower.includes('walkaround')) return 'walkaround';
  if (lower.includes('guide') || lower.includes('maintenance') || lower.includes('insight')) {
    return 'buying_guide';
  }
  if (lower.includes('hunt')) return 'car_hunt';
  return 'full_review';
}

export function mapLegacyVideoTypeToCategory(videoType?: string | null): VideoBlogCategory {
  const lower = (videoType || '').trim().toLowerCase();
  if (lower === 'walkaround') return 'Walkaround';
  if (lower === 'buying_guide') return 'Buying Guide';
  if (lower === 'car_hunt') return 'Car Review';
  return 'Car Review';
}

export function normalizeVideoStatus(status?: string | null): VideoBlogStatus {
  const lower = (status || '').trim().toLowerCase();
  if (lower === 'draft') return 'draft';
  if (lower === 'archived') return 'archived';
  return 'published';
}
