import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { VideoBlogStatus, VideoProvider } from '../utils/videoBlog';

export interface VideoBlogPost {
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

export interface VideoBlogListResponse {
  videos: VideoBlogPost[];
  total: number;
  hasMore: boolean;
  categories: string[];
}

export interface VideoBlogCreateInput {
  title: string;
  video_url: string;
  description: string;
  category: string;
  thumbnail_url?: string | null;
  status: VideoBlogStatus;
  published_at?: string | null;
  is_featured?: boolean;
  is_primary?: boolean;
  duration?: string | null;
  presenter?: string | null;
  car_id?: string | null;
}

async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (isSupabaseConfigured) {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }
  return headers;
}

async function parseErrorResponse(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (data && typeof data.error === 'string' && data.error.trim()) {
      return data.error.trim();
    }
  } catch {
    // ignore JSON parse failure
  }
  return fallback;
}

class VideoBlogService {
  public async getPublishedVideos(options?: {
    limit?: number;
    offset?: number;
    category?: string;
    q?: string;
    signal?: AbortSignal;
  }): Promise<VideoBlogListResponse> {
    const params = new URLSearchParams();
    if (options?.limit) params.set('limit', String(options.limit));
    if (options?.offset) params.set('offset', String(options.offset));
    if (options?.category && options.category !== 'All') {
      params.set('category', options.category);
    }
    if (options?.q && options.q.trim()) {
      params.set('q', options.q.trim());
    }

    const qs = params.toString();
    const url = qs ? `/api/videos?${qs}` : '/api/videos';
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: options?.signal,
    });

    if (!res.ok) {
      const errMsg = await parseErrorResponse(res, 'Failed to load published videos.');
      throw new Error(errMsg);
    }

    const payload = await res.json();
    return {
      videos: Array.isArray(payload?.videos) ? payload.videos : [],
      total: Number(payload?.total) || 0,
      hasMore: Boolean(payload?.hasMore),
      categories: Array.isArray(payload?.categories) ? payload.categories : [],
    };
  }

  public async getPublishedVideoBySlug(
    slug: string,
    signal?: AbortSignal
  ): Promise<{ video: VideoBlogPost | null; relatedVideos: VideoBlogPost[] }> {
    const trimmed = (slug || '').trim();
    if (!trimmed) {
      return { video: null, relatedVideos: [] };
    }

    const res = await fetch(`/api/videos/${encodeURIComponent(trimmed)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });

    if (res.status === 404) {
      return { video: null, relatedVideos: [] };
    }

    if (!res.ok) {
      const errMsg = await parseErrorResponse(res, 'Failed to load video post.');
      throw new Error(errMsg);
    }

    const payload = await res.json();
    return {
      video: payload?.video || null,
      relatedVideos: Array.isArray(payload?.relatedVideos) ? payload.relatedVideos : [],
    };
  }

  public async getAdminVideos(options?: {
    status?: string;
    scope?: string;
    q?: string;
    sort?: 'newest' | 'oldest';
  }): Promise<VideoBlogPost[]> {
    const params = new URLSearchParams();
    if (options?.status) params.set('status', options.status);
    if (options?.scope) params.set('scope', options.scope);
    if (options?.q) params.set('q', options.q);
    if (options?.sort) params.set('sort', options.sort);

    const headers = await getAdminAuthHeaders();
    const qs = params.toString();
    const res = await fetch(qs ? `/api/admin/videos?${qs}` : '/api/admin/videos', {
      method: 'GET',
      headers,
    });

    if (!res.ok) {
      const errMsg = await parseErrorResponse(res, 'Failed to load videos.');
      throw new Error(errMsg);
    }

    const payload = await res.json();
    return Array.isArray(payload?.videos) ? payload.videos : [];
  }

  public async createVideo(input: VideoBlogCreateInput): Promise<VideoBlogPost> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/videos', {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
    });

    if (!res.ok) {
      const errMsg = await parseErrorResponse(res, 'Failed to create video post.');
      throw new Error(errMsg);
    }

    const payload = await res.json();
    return payload.video;
  }

  public async updateVideo(
    id: string,
    updates: Partial<VideoBlogCreateInput>
  ): Promise<VideoBlogPost> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch(`/api/admin/videos/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(updates),
    });

    if (!res.ok) {
      const errMsg = await parseErrorResponse(res, 'Failed to update video post.');
      throw new Error(errMsg);
    }

    const payload = await res.json();
    return payload.video;
  }

  public async deleteVideo(id: string): Promise<void> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch(`/api/admin/videos/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers,
    });

    if (!res.ok) {
      const errMsg = await parseErrorResponse(res, 'Failed to delete video post.');
      throw new Error(errMsg);
    }
  }
}

export const videoBlogService = new VideoBlogService();
