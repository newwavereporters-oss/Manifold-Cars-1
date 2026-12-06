/**
 * Explicit public column projections for MANIFOLD `cars` queries.
 * Ensures public catalog, search, and detail reads never use `SELECT *`
 * and cannot accidentally expose private dealer pricing, floor prices,
 * commercial terms, or internal fields added in subsequent phases.
 */

export const PUBLIC_CAR_COLUMN_LIST = [
  'id',
  'slug',
  'title',
  'year',
  'brand_id',
  'make',
  'model',
  'variant',
  'trim',
  'type_id',
  'body_type',
  'condition',
  'price',
  'previous_price',
  'original_price',
  'is_price_reduced',
  'currency',
  'location',
  'state',
  'mileage',
  'transmission',
  'fuel_type',
  'drive_type',
  'engine',
  'horsepower',
  'exterior_color',
  'interior_color',
  'seats',
  'doors',
  'is_featured',
  'status',
  'views_count',
  'description',
  'features',
  'youtube_video_id',
  'youtube_url',
  'youtube_thumbnail_url',
  'video_title',
  'video_duration',
  'video_type',
  'video_presenter',
  'gallery_image_1_url',
  'gallery_image_2_url',
  'is_verified',
  'inspection_score',
  'verified_date',
  'verified_by',
  'dealer_id',
  'dealer_name',
  'dealer_city',
  'dealer_state',
  'short_summary',
  'selling_highlights',
  'seo_title',
  'seo_meta_description',
  'ai_generated_at',
  'created_at',
  'updated_at',
] as const;

export const PUBLIC_CAR_COLUMNS = PUBLIC_CAR_COLUMN_LIST.join(', ');

export const PUBLIC_CAR_MEDIA_COLUMNS =
  'id, car_id, media_type, video_type, title, youtube_url, youtube_video_id, youtube_thumbnail_url, description, is_primary, status, sort_order, duration, presenter, created_at';

export const PUBLIC_CAR_IMAGE_COLUMNS =
  'id, car_id, image_url, storage_path, position, is_primary, created_at';

const ALLOWED_PUBLIC_CAR_SET = new Set<string>(PUBLIC_CAR_COLUMN_LIST);

export const PRIVATE_COMMERCIAL_CAR_FIELDS = new Set<string>([
  'minimum_price',
  'min_price',
  'reserve_price',
  'floor_price',
  'cost_price',
  'dealer_cost_price',
  'wholesale_price',
  'private_notes',
  'internal_notes',
  'commercial_agreement_id',
  'commission_rate',
]);

export function sanitizePublicCarRow<T extends Record<string, any>>(row: T): T {
  if (!row || typeof row !== 'object') return row;
  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(row)) {
    if (PRIVATE_COMMERCIAL_CAR_FIELDS.has(key)) continue;
    if (
      ALLOWED_PUBLIC_CAR_SET.has(key) ||
      key === 'car_media' ||
      key === 'car_images' ||
      key === 'dealers' ||
      key === 'car_brands' ||
      key === 'car_types'
    ) {
      cleaned[key] = value;
    }
  }
  return cleaned as T;
}

export function extractMissingColumnFromError(error: any): string | null {
  if (!error) return null;
  const code = String(error.code || '');
  const msg = String(error.message || '');
  if (code !== '42703' && !msg.toLowerCase().includes('does not exist')) {
    return null;
  }
  const pgMatch = msg.match(/column\s+(?:[a-z0-9_]+\.)?"?([a-z0-9_]+)"?\s+does not exist/i);
  if (pgMatch?.[1]) return pgMatch[1];
  const pgrstMatch = msg.match(/Could not find the '([a-z0-9_]+)' column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1];
  return null;
}
