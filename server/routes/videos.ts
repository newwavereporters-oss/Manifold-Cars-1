import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getSupabaseAdminClient, getSupabaseClient } from '../lib/supabaseServer.js';
import { requireAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import { standardApiLimiter } from '../middleware/rateLimit.js';
import {
  containsUnsafeMarkup,
  mapCategoryToLegacyVideoType,
  mapLegacyVideoTypeToCategory,
  normalizeVideoStatus,
  parseVideoBlogUrl,
  slugifyVideoTitle,
  validateVideoThumbnailUrl,
  VIDEO_BLOG_CATEGORIES,
  type VideoBlogStatus,
  type VideoProvider,
} from '../../src/utils/videoBlog.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface VideoBlogPostDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  video_url: string;
  embed_url: string;
  video_provider: VideoProvider;
  video_id: string;
  thumbnail_url: string;
  category: string;
  status: VideoBlogStatus;
  published_at: string | null;
  is_featured: boolean;
  is_primary: boolean;
  duration: string | null;
  presenter: string | null;
  views_count: string | null;
  car_id: string | null;
  car_title: string | null;
  created_at: string;
  updated_at: string;
}

const CreateVideoSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Title must be at least 3 characters.')
    .max(180, 'Title cannot exceed 180 characters.'),
  video_url: z
    .string()
    .trim()
    .min(8, 'Please enter a valid YouTube or Vimeo link.')
    .max(500, 'Video link is too long.'),
  description: z
    .string()
    .trim()
    .min(10, 'Short description must be at least 10 characters.')
    .max(2500, 'Description cannot exceed 2500 characters.'),
  category: z.string().trim().min(2).max(60).optional().default('Car Review'),
  thumbnail_url: z.string().trim().max(1000).optional().nullable(),
  status: z
    .enum(['draft', 'published', 'archived', 'Draft', 'Published', 'Archived'])
    .optional()
    .default('draft'),
  published_at: z.string().trim().max(80).optional().nullable(),
  is_featured: z.boolean().optional().default(false),
  is_primary: z.boolean().optional().default(false),
  duration: z.string().trim().max(24).optional().nullable(),
  presenter: z.string().trim().max(100).optional().nullable(),
  car_id: z.string().trim().optional().nullable(),
});

const UpdateVideoSchema = CreateVideoSchema.partial();

function getMissingColumnName(error: any): string | null {
  const msg = String(error?.message || error?.details || '');
  const pgMatch = msg.match(/column\s+(?:[a-z_]+\.)?["']?([a-z0-9_]+)["']?\s+does not exist/i);
  if (pgMatch?.[1]) return pgMatch[1];
  const pgrstMatch = msg.match(/Could not find the '([a-z0-9_]+)' column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1];
  return null;
}

function mapRowToVideoBlogDto(row: any): VideoBlogPostDto {
  const rawUrl = String(row?.video_url || row?.youtube_url || '').trim();
  const parsed = parseVideoBlogUrl(rawUrl);

  const fallbackYtId =
    typeof row?.youtube_video_id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(row.youtube_video_id.trim())
      ? row.youtube_video_id.trim()
      : '';

  const provider: VideoProvider =
    row?.video_provider === 'vimeo' || parsed?.provider === 'vimeo' ? 'vimeo' : 'youtube';

  const videoId = parsed?.videoId || fallbackYtId || '';
  const canonicalUrl =
    parsed?.canonicalUrl ||
    (provider === 'youtube' && videoId ? `https://www.youtube.com/watch?v=${videoId}` : rawUrl);
  const embedUrl =
    parsed?.embedUrl ||
    (typeof row?.embed_url === 'string' &&
    (row.embed_url.startsWith('https://www.youtube-nocookie.com/embed/') ||
      row.embed_url.startsWith('https://player.vimeo.com/video/'))
      ? row.embed_url
      : provider === 'youtube' && videoId
      ? `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`
      : '');

  const safeCustomThumb = validateVideoThumbnailUrl(row?.thumbnail_url || row?.youtube_thumbnail_url);
  const thumbnailUrl = safeCustomThumb || parsed?.defaultThumbnailUrl || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '');

  const rawCategory = String(row?.category || '').trim();
  const category = rawCategory || mapLegacyVideoTypeToCategory(row?.video_type);

  const normalizedStatus = normalizeVideoStatus(row?.status);
  const slug =
    typeof row?.slug === 'string' && row.slug.trim()
      ? row.slug.trim()
      : `${slugifyVideoTitle(String(row?.title || 'video'))}-${String(row?.id || '').slice(0, 6)}`;

  return {
    id: String(row.id),
    slug,
    title: String(row.title || 'Vehicle Video'),
    description: String(row.description || ''),
    video_url: canonicalUrl,
    embed_url: embedUrl,
    video_provider: provider,
    video_id: videoId,
    thumbnail_url: thumbnailUrl,
    category,
    status: normalizedStatus,
    published_at: row?.published_at || (normalizedStatus === 'published' ? row?.created_at || null : null),
    is_featured: Boolean(row?.is_featured),
    is_primary: Boolean(row?.is_primary),
    duration: row?.duration ? String(row.duration) : null,
    presenter: row?.presenter ? String(row.presenter) : null,
    views_count: row?.views_count ? String(row.views_count) : null,
    car_id: row?.car_id ? String(row.car_id) : null,
    car_title: row?.cars?.title ? String(row.cars.title) : null,
    created_at: String(row?.created_at || new Date().toISOString()),
    updated_at: String(row?.updated_at || row?.created_at || new Date().toISOString()),
  };
}

function normalizeIsoTimestamp(raw?: string | null): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

async function generateUniqueVideoSlug(
  client: SupabaseClient,
  title: string,
  excludeId?: string
): Promise<string> {
  const base = slugifyVideoTitle(title);

  // Query existing slugs matching this prefix
  const { data, error } = await client
    .from('car_media')
    .select('id, slug')
    .ilike('slug', `${base}%`);

  if (error) {
    // If slug column not migrated yet, fall back safely
    return `${base}-${crypto.randomUUID().slice(0, 6)}`;
  }

  const taken = new Set(
    (data || [])
      .filter((row: any) => !excludeId || String(row.id) !== excludeId)
      .map((row: any) => String(row.slug || '').trim().toLowerCase())
      .filter(Boolean)
  );

  if (!taken.has(base.toLowerCase())) {
    return base;
  }

  let suffix = 2;
  while (taken.has(`${base}-${suffix}`.toLowerCase())) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

async function selectCarMediaRows(
  client: SupabaseClient,
  configure: (query: any, includeExtendedSort: boolean) => any
): Promise<{ data: any[]; error: any }> {
  // Attempt with cars join first; fall back cleanly if older schema lacks slug/published_at
  const selectOptions = [
    '*, cars(id, title)',
    '*',
  ];

  for (const selectExpr of selectOptions) {
    for (const usePublishedSort of [true, false]) {
      const baseQuery = client.from('car_media').select(selectExpr);
      const res = await configure(baseQuery, usePublishedSort);
      if (!res.error) {
        return { data: Array.isArray(res.data) ? res.data : [], error: null };
      }
      const missingCol = getMissingColumnName(res.error);
      if (missingCol === 'published_at' && usePublishedSort) {
        continue;
      }
      if (res.error?.code === 'PGRST200' && selectExpr !== '*') {
        break;
      }
      return { data: [], error: res.error };
    }
  }

  return { data: [], error: { message: 'Unable to load videos.' } };
}

async function persistCarMediaWrite(
  client: SupabaseClient,
  mode: 'insert' | 'update',
  payload: Record<string, any>,
  id?: string
): Promise<{ data: any | null; error: any }> {
  const working = { ...payload };
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const query =
      mode === 'insert'
        ? client.from('car_media').insert(working).select('*').single()
        : client.from('car_media').update(working).eq('id', id!).select('*').single();

    const { data, error } = await query;
    if (!error) {
      return { data, error: null };
    }

    const missingCol = getMissingColumnName(error);
    if (missingCol && missingCol in working) {
      delete working[missingCol];
      continue;
    }

    const msg = String(error?.message || '');
    const enumMatch = msg.match(
      /invalid input value for enum\s+(?:[a-z_]+\.)?["']?([a-z0-9_]+)["']?:\s*["']([^"']+)["']/i
    );
    if (enumMatch) {
      const enumName = enumMatch[1].toLowerCase();
      const badVal = enumMatch[2];
      if (enumName.includes('media_type') && working.media_type === badVal && badVal !== 'youtube_video') {
        working.media_type = 'youtube_video';
        continue;
      }
      if (enumName.includes('video_type') && working.video_type === badVal && badVal !== 'full_review') {
        working.video_type = 'full_review';
        continue;
      }
      if (enumName.includes('status') && typeof working.status === 'string') {
        const capitalized = working.status.charAt(0).toUpperCase() + working.status.slice(1).toLowerCase();
        if (working.status !== capitalized) {
          working.status = capitalized;
          continue;
        }
      }
    }

    return { data: null, error };
  }

  return { data: null, error: { message: 'Failed to save video record.' } };
}

export async function listPublicVideoBlogPosts(
  client: SupabaseClient,
  params: {
    limit?: number;
    offset?: number;
    category?: string;
    q?: string;
  } = {}
): Promise<{
  ok: boolean;
  videos: VideoBlogPostDto[];
  total: number;
  hasMore: boolean;
  categories: string[];
  error?: string;
}> {
  const limit = Math.min(Math.max(Number(params.limit) || 12, 1), 50);
  const offset = Math.max(Number(params.offset) || 0, 0);
  const categoryFilter = (params.category || '').trim();
  const searchQuery = (params.q || '').trim().toLowerCase();

  const res = await selectCarMediaRows(client, (query, usePublishedSort) => {
    let q = query.is('car_id', null);

    if (usePublishedSort) {
      q = q.order('published_at', { ascending: false, nullsFirst: false });
    }
    return q.order('created_at', { ascending: false });
  });

  if (res.error) {
    return {
      ok: false,
      videos: [],
      total: 0,
      hasMore: false,
      categories: [...VIDEO_BLOG_CATEGORIES],
      error: res.error.message || 'Failed to load published videos.',
    };
  }

  const allPublished = res.data
    .map(mapRowToVideoBlogDto)
    .filter((item) => item.status === 'published' && !item.car_id && Boolean(item.embed_url));

  // Ensure deterministic descending sort by published_at -> created_at
  allPublished.sort((a, b) => {
    const aTime = Date.parse(a.published_at || a.created_at) || 0;
    const bTime = Date.parse(b.published_at || b.created_at) || 0;
    return bTime - aTime;
  });

  const dynamicCategories = Array.from(
    new Set<string>([
      ...VIDEO_BLOG_CATEGORIES,
      ...allPublished.map((v) => v.category).filter(Boolean),
    ])
  );

  let filtered = allPublished;

  if (categoryFilter && categoryFilter.toLowerCase() !== 'all') {
    const targetCat = categoryFilter.toLowerCase();
    filtered = filtered.filter((item) => item.category.toLowerCase() === targetCat);
  }

  if (searchQuery) {
    filtered = filtered.filter((item) => {
      const haystack = `${item.title} ${item.description} ${item.category} ${item.presenter || ''}`.toLowerCase();
      return haystack.includes(searchQuery);
    });
  }

  const total = filtered.length;
  const sliced = filtered.slice(offset, offset + limit);

  return {
    ok: true,
    videos: sliced,
    total,
    hasMore: offset + sliced.length < total,
    categories: dynamicCategories,
  };
}

export async function getPublicVideoBlogPostBySlug(
  client: SupabaseClient,
  rawSlugOrId: string
): Promise<{
  ok: boolean;
  video: VideoBlogPostDto | null;
  relatedVideos: VideoBlogPostDto[];
  notFound?: boolean;
  error?: string;
}> {
  const target = (rawSlugOrId || '').trim();
  if (!target) {
    return { ok: false, video: null, relatedVideos: [], notFound: true };
  }

  const listResult = await listPublicVideoBlogPosts(client, { limit: 50, offset: 0 });
  if (!listResult.ok) {
    return {
      ok: false,
      video: null,
      relatedVideos: [],
      error: listResult.error || 'Failed to load video post.',
    };
  }

  const lowerTarget = target.toLowerCase();
  const matched =
    listResult.videos.find(
      (v) => v.slug.toLowerCase() === lowerTarget || v.id.toLowerCase() === lowerTarget
    ) || null;

  if (!matched) {
    return { ok: true, video: null, relatedVideos: [], notFound: true };
  }

  const relatedVideos = listResult.videos
    .filter((v) => v.id !== matched.id)
    .sort((a, b) => {
      const aSameCat = a.category.toLowerCase() === matched.category.toLowerCase() ? 1 : 0;
      const bSameCat = b.category.toLowerCase() === matched.category.toLowerCase() ? 1 : 0;
      return bSameCat - aSameCat;
    })
    .slice(0, 3);

  return {
    ok: true,
    video: matched,
    relatedVideos,
  };
}

export async function listAdminVideoBlogPosts(
  client: SupabaseClient,
  params: {
    status?: string;
    scope?: string;
    q?: string;
    sort?: 'newest' | 'oldest';
  } = {}
): Promise<{ ok: boolean; videos: VideoBlogPostDto[]; error?: string }> {
  const statusFilter = (params.status || 'all').trim().toLowerCase();
  const scopeFilter = (params.scope || 'all').trim().toLowerCase();
  const qFilter = (params.q || '').trim().toLowerCase();
  const sortOrder = params.sort === 'oldest' ? 'oldest' : 'newest';

  const res = await selectCarMediaRows(client, (query) =>
    query.order('created_at', { ascending: sortOrder === 'oldest' })
  );

  if (res.error) {
    return {
      ok: false,
      videos: [],
      error: res.error.message || 'Failed to fetch videos.',
    };
  }

  let items = res.data.map(mapRowToVideoBlogDto);

  if (scopeFilter === 'editorial' || scopeFilter === 'blog') {
    items = items.filter((item) => !item.car_id);
  } else if (scopeFilter === 'vehicle' || scopeFilter === 'walkaround') {
    items = items.filter((item) => Boolean(item.car_id));
  }

  if (statusFilter !== 'all') {
    items = items.filter((item) => item.status === statusFilter);
  }

  if (qFilter) {
    items = items.filter((item) => {
      const hay = `${item.title} ${item.description} ${item.category} ${item.car_title || ''} ${item.slug}`.toLowerCase();
      return hay.includes(qFilter);
    });
  }

  items.sort((a, b) => {
    const aTime = Date.parse(a.published_at || a.created_at) || 0;
    const bTime = Date.parse(b.published_at || b.created_at) || 0;
    return sortOrder === 'oldest' ? aTime - bTime : bTime - aTime;
  });

  return { ok: true, videos: items };
}

export async function createAdminVideoBlogPost(
  client: SupabaseClient,
  rawBody: unknown,
  adminUserId?: string
): Promise<{ statusCode: number; video?: VideoBlogPostDto; error?: string }> {
  const parsedBody = CreateVideoSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return {
      statusCode: 400,
      error: parsedBody.error.issues[0]?.message || 'Invalid video payload.',
    };
  }

  const input = parsedBody.data;
  if (
    containsUnsafeMarkup(input.title) ||
    containsUnsafeMarkup(input.description) ||
    containsUnsafeMarkup(input.category)
  ) {
    return { statusCode: 400, error: 'HTML tags or unsafe script markup are not allowed.' };
  }

  const parsedLink = parseVideoBlogUrl(input.video_url);
  if (!parsedLink) {
    return {
      statusCode: 400,
      error: 'Video link must be a valid YouTube or Vimeo URL (raw iframe or script markup is not allowed).',
    };
  }

  const rawThumb = (input.thumbnail_url || '').trim();
  let customThumb: string | null = null;
  if (rawThumb) {
    customThumb = validateVideoThumbnailUrl(rawThumb);
    if (!customThumb) {
      return { statusCode: 400, error: 'Custom thumbnail URL must be a valid public HTTPS image URL.' };
    }
  }

  const carId = input.car_id && input.car_id.trim() ? input.car_id.trim() : null;
  if (carId && !UUID_REGEX.test(carId)) {
    return { statusCode: 400, error: 'Invalid associated vehicle ID format.' };
  }

  const normalizedStatus = normalizeVideoStatus(input.status);
  let publishedAt = normalizeIsoTimestamp(input.published_at);
  if (normalizedStatus === 'published' && !publishedAt) {
    publishedAt = new Date().toISOString();
  }
  if (input.published_at && !publishedAt) {
    return { statusCode: 400, error: 'Publication date is invalid.' };
  }

  const id = crypto.randomUUID();
  const slug = await generateUniqueVideoSlug(client, input.title);
  const nowIso = new Date().toISOString();
  const finalThumb = customThumb || parsedLink.defaultThumbnailUrl;

  if (carId && input.is_primary) {
    await client.from('car_media').update({ is_primary: false }).eq('car_id', carId);
  }

  const insertPayload: Record<string, any> = {
    id,
    slug,
    car_id: carId,
    media_type: parsedLink.provider === 'vimeo' ? 'vimeo_video' : 'youtube_video',
    video_type: mapCategoryToLegacyVideoType(input.category),
    category: input.category,
    title: input.title,
    description: input.description,
    video_url: parsedLink.canonicalUrl,
    video_provider: parsedLink.provider,
    embed_url: parsedLink.embedUrl,
    thumbnail_url: finalThumb,
    youtube_url: parsedLink.canonicalUrl,
    youtube_video_id: parsedLink.provider === 'youtube' ? parsedLink.videoId : `vimeo:${parsedLink.videoId}`,
    youtube_thumbnail_url: finalThumb,
    status: normalizedStatus,
    published_at: publishedAt,
    is_featured: Boolean(input.is_featured),
    is_primary: Boolean(carId ? input.is_primary : false),
    sort_order: 1,
    duration: input.duration || null,
    presenter: input.presenter || 'MANIFOLD Editorial',
    created_by: adminUserId || null,
    updated_by: adminUserId || null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const { data, error } = await persistCarMediaWrite(client, 'insert', insertPayload);
  if (error || !data) {
    return {
      statusCode: 500,
      error: error?.message || 'Failed to save video post.',
    };
  }

  return {
    statusCode: 201,
    video: mapRowToVideoBlogDto(data),
  };
}

export async function updateAdminVideoBlogPost(
  client: SupabaseClient,
  id: string,
  rawBody: unknown,
  adminUserId?: string
): Promise<{ statusCode: number; video?: VideoBlogPostDto; error?: string }> {
  const trimmedId = (id || '').trim();
  if (!trimmedId) {
    return { statusCode: 400, error: 'Video ID is required.' };
  }

  const parsedBody = UpdateVideoSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return {
      statusCode: 400,
      error: parsedBody.error.issues[0]?.message || 'Invalid video update payload.',
    };
  }

  const { data: existing, error: fetchErr } = await client
    .from('car_media')
    .select('*')
    .eq('id', trimmedId)
    .maybeSingle();

  if (fetchErr) {
    return { statusCode: 500, error: fetchErr.message || 'Failed to look up video record.' };
  }
  if (!existing) {
    return { statusCode: 404, error: 'Video post not found.' };
  }

  const input = parsedBody.data;
  if (
    (input.title && containsUnsafeMarkup(input.title)) ||
    (input.description && containsUnsafeMarkup(input.description)) ||
    (input.category && containsUnsafeMarkup(input.category))
  ) {
    return { statusCode: 400, error: 'HTML tags or unsafe script markup are not allowed.' };
  }

  const updatePayload: Record<string, any> = {
    updated_at: new Date().toISOString(),
    updated_by: adminUserId || null,
  };

  if (input.title !== undefined) {
    updatePayload.title = input.title;
    if (!existing.slug) {
      updatePayload.slug = await generateUniqueVideoSlug(client, input.title, trimmedId);
    }
  }

  if (input.description !== undefined) {
    updatePayload.description = input.description;
  }

  if (input.category !== undefined) {
    updatePayload.category = input.category;
    updatePayload.video_type = mapCategoryToLegacyVideoType(input.category);
  }

  let parsedLink = null;
  if (input.video_url !== undefined) {
    parsedLink = parseVideoBlogUrl(input.video_url);
    if (!parsedLink) {
      return {
        statusCode: 400,
        error: 'Video link must be a valid YouTube or Vimeo URL (raw iframe or script markup is not allowed).',
      };
    }
    updatePayload.video_url = parsedLink.canonicalUrl;
    updatePayload.video_provider = parsedLink.provider;
    updatePayload.embed_url = parsedLink.embedUrl;
    updatePayload.media_type = parsedLink.provider === 'vimeo' ? 'vimeo_video' : 'youtube_video';
    updatePayload.youtube_url = parsedLink.canonicalUrl;
    updatePayload.youtube_video_id =
      parsedLink.provider === 'youtube' ? parsedLink.videoId : `vimeo:${parsedLink.videoId}`;
  }

  if (input.thumbnail_url !== undefined) {
    const rawThumb = (input.thumbnail_url || '').trim();
    if (rawThumb) {
      const validThumb = validateVideoThumbnailUrl(rawThumb);
      if (!validThumb) {
        return {
          statusCode: 400,
          error: 'Custom thumbnail URL must be a valid public HTTPS image URL.',
        };
      }
      updatePayload.thumbnail_url = validThumb;
      updatePayload.youtube_thumbnail_url = validThumb;
    } else if (parsedLink) {
      updatePayload.thumbnail_url = parsedLink.defaultThumbnailUrl;
      updatePayload.youtube_thumbnail_url = parsedLink.defaultThumbnailUrl;
    } else {
      const existingParsed = parseVideoBlogUrl(existing.video_url || existing.youtube_url);
      if (existingParsed) {
        updatePayload.thumbnail_url = existingParsed.defaultThumbnailUrl;
        updatePayload.youtube_thumbnail_url = existingParsed.defaultThumbnailUrl;
      }
    }
  } else if (parsedLink && !existing.thumbnail_url) {
    updatePayload.thumbnail_url = parsedLink.defaultThumbnailUrl;
    updatePayload.youtube_thumbnail_url = parsedLink.defaultThumbnailUrl;
  }

  if (input.car_id !== undefined) {
    const carId = input.car_id && input.car_id.trim() ? input.car_id.trim() : null;
    if (carId && !UUID_REGEX.test(carId)) {
      return { statusCode: 400, error: 'Invalid associated vehicle ID format.' };
    }
    updatePayload.car_id = carId;
  }

  const nextCarId = updatePayload.car_id !== undefined ? updatePayload.car_id : existing.car_id;
  if (nextCarId && input.is_primary) {
    await client
      .from('car_media')
      .update({ is_primary: false })
      .eq('car_id', nextCarId)
      .neq('id', trimmedId);
  }
  if (input.is_primary !== undefined) {
    updatePayload.is_primary = Boolean(nextCarId ? input.is_primary : false);
  }
  if (input.is_featured !== undefined) {
    updatePayload.is_featured = Boolean(input.is_featured);
  }
  if (input.duration !== undefined) {
    updatePayload.duration = input.duration || null;
  }
  if (input.presenter !== undefined) {
    updatePayload.presenter = input.presenter || null;
  }

  if (input.published_at !== undefined) {
    if (input.published_at === null || input.published_at.trim() === '') {
      updatePayload.published_at = null;
    } else {
      const iso = normalizeIsoTimestamp(input.published_at);
      if (!iso) {
        return { statusCode: 400, error: 'Publication date is invalid.' };
      }
      updatePayload.published_at = iso;
    }
  }

  if (input.status !== undefined) {
    const nextStatus = normalizeVideoStatus(input.status);
    updatePayload.status = nextStatus;
    if (nextStatus === 'published' && updatePayload.published_at === undefined && !existing.published_at) {
      updatePayload.published_at = new Date().toISOString();
    }
  }

  const { data, error } = await persistCarMediaWrite(client, 'update', updatePayload, trimmedId);
  if (error || !data) {
    return {
      statusCode: 500,
      error: error?.message || 'Failed to update video post.',
    };
  }

  return {
    statusCode: 200,
    video: mapRowToVideoBlogDto(data),
  };
}

export async function deleteAdminVideoBlogPost(
  client: SupabaseClient,
  id: string
): Promise<{ statusCode: number; error?: string }> {
  const trimmedId = (id || '').trim();
  if (!trimmedId) {
    return { statusCode: 400, error: 'Video ID is required.' };
  }

  const { data: existing, error: lookupError } = await client
    .from('car_media')
    .select('id')
    .eq('id', trimmedId)
    .maybeSingle();

  if (lookupError) {
    return { statusCode: 500, error: lookupError.message || 'Failed to look up video post.' };
  }
  if (!existing) {
    return { statusCode: 404, error: 'Video post not found.' };
  }

  const { error } = await client.from('car_media').delete().eq('id', trimmedId);
  if (error) {
    return { statusCode: 500, error: error.message || 'Failed to delete video post.' };
  }

  return { statusCode: 200 };
}

// -----------------------------------------------------------------------------
// Express Routers
// -----------------------------------------------------------------------------

const publicRouter = Router();

publicRouter.get('/', standardApiLimiter, async (req: Request, res: Response) => {
  const client = getSupabaseAdminClient() ?? getSupabaseClient();
  if (!client) {
    res.status(503).json({ error: 'Database connection unavailable.' });
    return;
  }

  const result = await listPublicVideoBlogPosts(client, {
    limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : 12,
    offset: typeof req.query.offset === 'string' ? Number(req.query.offset) : 0,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    q: typeof req.query.q === 'string' ? req.query.q : undefined,
  });

  if (!result.ok) {
    res.status(500).json({ error: result.error || 'Failed to fetch published videos.' });
    return;
  }

  res.status(200).json({
    videos: result.videos,
    total: result.total,
    hasMore: result.hasMore,
    categories: result.categories,
  });
});

publicRouter.get('/:slug', standardApiLimiter, async (req: Request, res: Response) => {
  const client = getSupabaseAdminClient() ?? getSupabaseClient();
  if (!client) {
    res.status(503).json({ error: 'Database connection unavailable.' });
    return;
  }

  const result = await getPublicVideoBlogPostBySlug(client, String(req.params.slug || ''));
  if (!result.ok) {
    res.status(500).json({ error: result.error || 'Failed to load video post.' });
    return;
  }

  if (result.notFound || !result.video) {
    res.status(404).json({ error: 'Video not found or unavailable.' });
    return;
  }

  res.status(200).json({
    video: result.video,
    relatedVideos: result.relatedVideos,
  });
});

const adminRouter = Router();
adminRouter.use(requireAdmin);

adminRouter.get('/', standardApiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const client = getSupabaseAdminClient() ?? req.auth?.supabase;
  if (!client) {
    res.status(503).json({ error: 'Database connection unavailable.' });
    return;
  }

  const result = await listAdminVideoBlogPosts(client, {
    status: typeof req.query.status === 'string' ? req.query.status : 'all',
    scope: typeof req.query.scope === 'string' ? req.query.scope : 'all',
    q: typeof req.query.q === 'string' ? req.query.q : undefined,
    sort: req.query.sort === 'oldest' ? 'oldest' : 'newest',
  });

  if (!result.ok) {
    res.status(500).json({ error: result.error || 'Failed to load admin videos.' });
    return;
  }

  res.status(200).json({ videos: result.videos });
});

adminRouter.post('/', standardApiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const client = getSupabaseAdminClient() ?? req.auth?.supabase;
  if (!client) {
    res.status(503).json({ error: 'Database connection unavailable.' });
    return;
  }

  const result = await createAdminVideoBlogPost(client, req.body, req.auth?.user?.id);
  if (result.statusCode !== 201 || !result.video) {
    res.status(result.statusCode).json({ error: result.error || 'Failed to create video.' });
    return;
  }

  res.status(201).json({ video: result.video });
});

adminRouter.patch('/:id', standardApiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const client = getSupabaseAdminClient() ?? req.auth?.supabase;
  if (!client) {
    res.status(503).json({ error: 'Database connection unavailable.' });
    return;
  }

  const result = await updateAdminVideoBlogPost(
    client,
    String(req.params.id || ''),
    req.body,
    req.auth?.user?.id
  );
  if (result.statusCode !== 200 || !result.video) {
    res.status(result.statusCode).json({ error: result.error || 'Failed to update video.' });
    return;
  }

  res.status(200).json({ video: result.video });
});

adminRouter.delete('/:id', standardApiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const client = getSupabaseAdminClient() ?? req.auth?.supabase;
  if (!client) {
    res.status(503).json({ error: 'Database connection unavailable.' });
    return;
  }

  const result = await deleteAdminVideoBlogPost(client, String(req.params.id || ''));
  if (result.statusCode !== 200) {
    res.status(result.statusCode).json({ error: result.error || 'Failed to delete video.' });
    return;
  }

  res.status(200).json({ success: true });
});

export const publicVideosRouter = publicRouter;
export const adminVideosRouter = adminRouter;
