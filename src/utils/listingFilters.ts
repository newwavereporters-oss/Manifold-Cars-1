import { FilterState } from '../types';

export type ListingSortOption = 'newest' | 'price_asc' | 'price_desc' | 'views' | 'featured';

export const EMPTY_FILTER_STATE: FilterState = {
  make: '',
  model: '',
  location: '',
  minPrice: '',
  maxPrice: '',
  yearFrom: '',
  yearTo: '',
  bodyType: '',
  condition: '',
  transmission: '',
  fuelType: '',
  driveType: '',
  maxMileage: '',
  searchQuery: '',
};

export function normalizeBodyTypeKey(value?: string | null): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const VALID_SORT_OPTIONS = new Set<ListingSortOption>([
  'newest',
  'price_asc',
  'price_desc',
  'views',
  'featured',
]);

function parseOptionalNumber(raw: string | null): number | '' {
  if (!raw) return '';
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : '';
}

export interface ParsedListingSearchParams {
  filters: FilterState;
  sortBy: ListingSortOption;
  featuredOnly: boolean;
  aiQuery: string;
  hasAnyFilterOrSort: boolean;
}

export function parseListingSearchParams(queryString: string): ParsedListingSearchParams {
  const cleanQuery = queryString.startsWith('?') ? queryString.slice(1) : queryString;
  const params = new URLSearchParams(cleanQuery);

  const make = (params.get('make') || '').trim();
  const model = (params.get('model') || '').trim();
  const location = (params.get('location') || '').trim();
  const minPrice = parseOptionalNumber(params.get('minPrice'));
  const maxPrice = parseOptionalNumber(params.get('maxPrice'));
  const yearFrom = parseOptionalNumber(params.get('yearFrom'));
  const yearTo = parseOptionalNumber(params.get('yearTo'));
  const bodyType = (params.get('type') || params.get('bodyType') || '').trim();
  const condition = (params.get('condition') || '').trim();
  const transmission = (params.get('transmission') || '').trim();
  const fuelType = (params.get('fuelType') || '').trim();
  const driveType = (params.get('driveType') || '').trim();
  const maxMileage = parseOptionalNumber(params.get('maxMileage'));
  const searchQuery = (params.get('q') || params.get('searchQuery') || '').trim();
  const aiQuery = (params.get('ai') || '').trim();
  const featuredOnly = params.get('featured') === 'true' || params.get('featured') === '1';

  const rawSort = (params.get('sort') || '').trim() as ListingSortOption;
  const sortBy: ListingSortOption = VALID_SORT_OPTIONS.has(rawSort)
    ? rawSort
    : featuredOnly
    ? 'featured'
    : 'newest';

  const filters: FilterState = {
    make,
    model,
    location,
    minPrice,
    maxPrice,
    yearFrom,
    yearTo,
    bodyType,
    condition,
    transmission,
    fuelType,
    driveType,
    maxMileage,
    searchQuery,
  };

  const hasAnyFilterOrSort =
    Boolean(
      make ||
        model ||
        location ||
        minPrice !== '' ||
        maxPrice !== '' ||
        yearFrom !== '' ||
        yearTo !== '' ||
        bodyType ||
        condition ||
        transmission ||
        fuelType ||
        driveType ||
        maxMileage !== '' ||
        searchQuery ||
        featuredOnly ||
        (rawSort && VALID_SORT_OPTIONS.has(rawSort))
    );

  return {
    filters,
    sortBy,
    featuredOnly,
    aiQuery,
    hasAnyFilterOrSort,
  };
}

export function buildCarsSearchUrl(
  filters: Partial<FilterState>,
  options?: {
    sort?: ListingSortOption;
    featured?: boolean;
    ai?: string;
  }
): string {
  const params = new URLSearchParams();

  if (filters.make?.trim()) params.set('make', filters.make.trim());
  if (filters.model?.trim()) params.set('model', filters.model.trim());
  if (filters.bodyType?.trim()) params.set('type', filters.bodyType.trim());
  if (filters.location?.trim() && filters.location !== 'All Locations') {
    params.set('location', filters.location.trim());
  }
  if (filters.minPrice !== undefined && filters.minPrice !== '') {
    params.set('minPrice', String(filters.minPrice));
  }
  if (filters.maxPrice !== undefined && filters.maxPrice !== '') {
    params.set('maxPrice', String(filters.maxPrice));
  }
  if (filters.yearFrom !== undefined && filters.yearFrom !== '') {
    params.set('yearFrom', String(filters.yearFrom));
  }
  if (filters.yearTo !== undefined && filters.yearTo !== '') {
    params.set('yearTo', String(filters.yearTo));
  }
  if (filters.condition?.trim()) params.set('condition', filters.condition.trim());
  if (filters.transmission?.trim()) params.set('transmission', filters.transmission.trim());
  if (filters.fuelType?.trim()) params.set('fuelType', filters.fuelType.trim());
  if (filters.driveType?.trim()) params.set('driveType', filters.driveType.trim());
  if (filters.maxMileage !== undefined && filters.maxMileage !== '') {
    params.set('maxMileage', String(filters.maxMileage));
  }
  if (filters.searchQuery?.trim()) params.set('q', filters.searchQuery.trim());
  if (options?.featured) params.set('featured', 'true');
  if (options?.sort && options.sort !== 'newest') params.set('sort', options.sort);
  if (options?.ai?.trim()) params.set('ai', options.ai.trim());

  const qs = params.toString();
  return qs ? `/cars?${qs}` : '/cars';
}
