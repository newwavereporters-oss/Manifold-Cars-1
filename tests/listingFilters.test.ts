import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCarsSearchUrl,
  EMPTY_FILTER_STATE,
  normalizeBodyTypeKey,
  parseListingSearchParams,
} from '../src/utils/listingFilters.ts';

test('parseListingSearchParams hydrates query filters, budget, sort, and featured flags', () => {
  const parsed = parseListingSearchParams(
    '?make=Toyota&model=Camry&type=Sedan&minPrice=10000000&maxPrice=35000000&transmission=Automatic&condition=Foreign%20Used&sort=price_asc&featured=true'
  );

  assert.equal(parsed.filters.make, 'Toyota');
  assert.equal(parsed.filters.model, 'Camry');
  assert.equal(parsed.filters.bodyType, 'Sedan');
  assert.equal(parsed.filters.minPrice, 10000000);
  assert.equal(parsed.filters.maxPrice, 35000000);
  assert.equal(parsed.filters.transmission, 'Automatic');
  assert.equal(parsed.filters.condition, 'Foreign Used');
  assert.equal(parsed.sortBy, 'price_asc');
  assert.equal(parsed.featuredOnly, true);
  assert.equal(parsed.hasAnyFilterOrSort, true);
});

test('parseListingSearchParams defaults cleanly when query string is empty', () => {
  const parsed = parseListingSearchParams('');
  assert.deepEqual(parsed.filters, EMPTY_FILTER_STATE);
  assert.equal(parsed.sortBy, 'newest');
  assert.equal(parsed.featuredOnly, false);
  assert.equal(parsed.hasAnyFilterOrSort, false);
});

test('buildCarsSearchUrl omits empty defaults and builds clean /cars query params', () => {
  assert.equal(buildCarsSearchUrl({}), '/cars');

  const url = buildCarsSearchUrl(
    {
      make: 'Lexus',
      bodyType: 'SUV',
      location: 'Lagos',
      maxPrice: 50000000,
    },
    { sort: 'views', featured: true }
  );

  assert.equal(
    url,
    '/cars?make=Lexus&type=SUV&location=Lagos&maxPrice=50000000&featured=true&sort=views'
  );
});

test('normalizeBodyTypeKey normalizes Pick-Up and Pickup consistently', () => {
  assert.equal(normalizeBodyTypeKey('Pick-Up'), 'pickup');
  assert.equal(normalizeBodyTypeKey('Pickup'), 'pickup');
  assert.equal(normalizeBodyTypeKey(' SUV '), 'suv');
});
