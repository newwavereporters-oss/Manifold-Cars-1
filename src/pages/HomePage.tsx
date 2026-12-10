import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, AlertCircle, CarFront, RefreshCw } from 'lucide-react';
import { Hero } from '../components/Hero';
import { BrowseByType } from '../components/BrowseByType';
import { BrowseByBrand } from '../components/BrowseByBrand';
import { VideoCarCard } from '../components/VideoCarCard';
import { YouTubeSection } from '../components/YouTubeSection';
import { WhyManifold } from '../components/WhyManifold';
import { HowItWorks } from '../components/HowItWorks';
import { CarHuntBanner } from '../components/CarHuntBanner';
import { Car } from '../types';
import { YouTubeMediaItem } from '../data/brandsAndTypes';
import { FORMAT_CURRENCY, FORMAT_NUMBER } from '../data/mockCars';
import { getCarCardPrimaryImage } from '../utils/carMedia';
import { carService, CarServiceLoadState } from '../services/carService';
import {
  buildCarsSearchUrl,
  ListingSortOption,
  normalizeBodyTypeKey,
} from '../utils/listingFilters';
import { usePageSeo } from '../utils/seo';
import { getStaticRouteSeo } from '../utils/seoSchema';

interface HomePageProps {
  cars: Car[];
  favorites: string[];
  onToggleFavorite: (carId: string) => void;
  onSelectCar: (car: Car) => void;
  onPlayVideo: (car: Car) => void;
  onPlayMedia: (item: YouTubeMediaItem) => void;
  onInterested: (car: Car) => void;
  onOpenGeneralInquiry?: () => void;
  onSearch: (filters: {
    make: string;
    model: string;
    bodyType?: string;
    location: string;
    minPrice: number | '';
    maxPrice: number | '';
  }) => void;
  onOpenAdvancedSearch: () => void;
  navigate: (route: string) => void;
}

type HomeQuickFilter =
  | 'all'
  | 'SUV'
  | 'Sedan'
  | 'Pickup'
  | 'Foreign Used'
  | 'under30m';

const QUICK_FILTER_TABS: { id: HomeQuickFilter; label: string }[] = [
  { id: 'all', label: 'All Cars' },
  { id: 'SUV', label: 'SUV' },
  { id: 'Sedan', label: 'Sedan' },
  { id: 'Pickup', label: 'Pickup' },
  { id: 'Foreign Used', label: 'Tokunbo' },
  { id: 'under30m', label: 'Under ₦30m' },
];

export const HomePage: React.FC<HomePageProps> = ({
  cars,
  favorites,
  onToggleFavorite,
  onSelectCar,
  onPlayVideo,
  onPlayMedia,
  onInterested,
  onOpenGeneralInquiry,
  onSearch,
  onOpenAdvancedSearch,
  navigate,
}) => {
  const [quickFilter, setQuickFilter] = useState<HomeQuickFilter>('all');
  const [sortBy, setSortBy] = useState<ListingSortOption>('newest');
  const [loadState, setLoadState] = useState<CarServiceLoadState>(() =>
    carService.getLoadState()
  );

  usePageSeo(getStaticRouteSeo('/car-marketplace'));

  useEffect(() => {
    return carService.subscribeLoadState(setLoadState);
  }, []);

  // Strict defensive filter: only PUBLISHED cars, never SOLD, DRAFT, or ARCHIVED
  const eligibleCars = useMemo(() => {
    return cars.filter((car) => {
      const statusUpper = String(car.status || '').trim().toUpperCase();
      return statusUpper === 'PUBLISHED';
    });
  }, [cars]);

  const filteredArrivals = useMemo(() => {
    const filtered = eligibleCars.filter((car) => {
      switch (quickFilter) {
        case 'SUV':
          return normalizeBodyTypeKey(car.body_type) === 'suv';
        case 'Sedan':
          return normalizeBodyTypeKey(car.body_type) === 'sedan';
        case 'Pickup':
          return normalizeBodyTypeKey(car.body_type) === 'pickup';
        case 'Foreign Used':
          return String(car.condition || '').trim().toLowerCase() === 'foreign used';
        case 'under30m':
          return Number(car.price) > 0 && Number(car.price) <= 30000000;
        case 'all':
        default:
          return true;
      }
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortBy === 'price_asc') return Number(a.price) - Number(b.price);
      if (sortBy === 'price_desc') return Number(b.price) - Number(a.price);
      if (sortBy === 'views') return Number(b.views_count || 0) - Number(a.views_count || 0);
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

    return sorted;
  }, [eligibleCars, quickFilter, sortBy]);

  const latestCarsToDisplay = useMemo(
    () => filteredArrivals.slice(0, 8),
    [filteredArrivals]
  );

  // Popular right now: max 5 real listings ranked by real view counts & featured priority
  const popularCars = useMemo(() => {
    return [...eligibleCars]
      .sort((a, b) => {
        const viewDiff = Number(b.views_count || 0) - Number(a.views_count || 0);
        if (viewDiff !== 0) return viewDiff;
        if (b.is_featured !== a.is_featured) return b.is_featured ? 1 : -1;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      })
      .slice(0, 5);
  }, [eligibleCars]);

  const viewAllUrlForCurrentFilter = useMemo(() => {
    if (quickFilter === 'SUV' || quickFilter === 'Sedan' || quickFilter === 'Pickup') {
      return buildCarsSearchUrl({ bodyType: quickFilter }, { sort: sortBy });
    }
    if (quickFilter === 'Foreign Used') {
      return buildCarsSearchUrl({ condition: 'Foreign Used' }, { sort: sortBy });
    }
    if (quickFilter === 'under30m') {
      return buildCarsSearchUrl({ maxPrice: 30000000 }, { sort: sortBy });
    }
    return buildCarsSearchUrl({}, { sort: sortBy });
  }, [quickFilter, sortBy]);

  const isLoadingInitial = loadState.loading && eligibleCars.length === 0;
  const hasLoadError = Boolean(loadState.error) && eligibleCars.length === 0;

  return (
    <div className="min-h-screen bg-[#F7F8FA]">
      {/* 1. Compact Dark Automotive Hero + Horizontal Search Panel + Popular Chips */}
      <Hero
        cars={eligibleCars}
        onSearch={onSearch}
        onOpenAdvancedSearch={onOpenAdvancedSearch}
        navigate={navigate}
      />

      {/* 2. Primary Marketplace Inventory: Latest Verified Arrivals (Max 8) */}
      <section className="py-12 sm:py-16 bg-[#F7F8FA] border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Header Row */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
            <div className="space-y-1.5">
              <span className="inline-block text-xs font-bold uppercase tracking-[0.18em] text-[#EF233C]">
                Marketplace
              </span>
              <h2 className="text-2xl sm:text-[2rem] font-extrabold text-[#071A2B] tracking-tight leading-[1.2] font-display">
                Latest Verified Arrivals
              </h2>
              <p className="text-sm sm:text-base text-gray-600 leading-[1.6]">
                Browse published verified cars for sale from approved dealerships across Nigeria.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              {eligibleCars.length > 0 && (
                <div className="text-[13px] sm:text-sm text-gray-600 font-medium tabular-nums">
                  <span className="font-extrabold text-[#EF233C]">
                    {FORMAT_NUMBER(filteredArrivals.length)}
                  </span>{' '}
                  {filteredArrivals.length === 1 ? 'vehicle available' : 'vehicles available'}
                </div>
              )}

              <div className="flex items-center gap-2.5">
                <label
                  htmlFor="home-sort-select"
                  className="text-[13px] text-gray-600 font-medium whitespace-nowrap"
                >
                  Sort by:
                </label>
                <select
                  id="home-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as ListingSortOption)}
                  className="h-9 pl-3 pr-7 text-[13px] font-semibold text-[#071A2B] bg-white border border-gray-200 rounded-lg focus:outline-none focus:border-[#071A2B] cursor-pointer"
                >
                  <option value="newest">Newest First</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                  <option value="views">Most Viewed</option>
                </select>
              </div>
            </div>
          </div>

          {/* Quick Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-7">
            <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar py-1">
              {QUICK_FILTER_TABS.map((tab) => {
                const active = quickFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setQuickFilter(tab.id)}
                    className={`h-9 px-4 rounded-lg text-[13px] font-semibold border transition-all whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-red-50 border-[#EF233C] text-[#EF233C]'
                        : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300 hover:text-[#071A2B]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={onOpenAdvancedSearch}
                className="h-9 px-4 rounded-lg text-[13px] font-semibold border border-gray-200 bg-white text-gray-700 hover:border-[#071A2B] hover:text-[#071A2B] transition-all whitespace-nowrap cursor-pointer"
              >
                More Filters
              </button>
            </div>

            <div className="flex items-center gap-4">
              {quickFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setQuickFilter('all')}
                  className="text-[13px] font-semibold text-gray-500 hover:text-[#EF233C] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Clear Filter
                </button>
              )}

              <button
                type="button"
                onClick={() => navigate(viewAllUrlForCurrentFilter)}
                className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#EF233C] hover:text-[#071A2B] transition-colors whitespace-nowrap cursor-pointer group"
              >
                <span>View all cars</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </button>
            </div>
          </div>

          {/* States: Loading / Error / Empty / Real Vehicle Grid */}
          {isLoadingInitial ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-6">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={idx}
                  className="bg-white rounded-xl border border-gray-200 overflow-hidden animate-pulse"
                >
                  <div className="aspect-[16/10] bg-gray-200" />
                  <div className="p-5 space-y-3">
                    <div className="h-4 bg-gray-200 rounded w-3/4" />
                    <div className="h-3 bg-gray-100 rounded w-1/2" />
                    <div className="h-3 bg-gray-100 rounded w-2/3 mt-2" />
                    <div className="pt-3 border-t border-gray-100 space-y-2.5">
                      <div className="h-5 bg-gray-200 rounded w-1/2" />
                      <div className="h-10 bg-gray-100 rounded" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : hasLoadError ? (
            <div className="bg-white rounded-2xl border border-red-200 p-8 sm:p-10 text-center max-w-xl mx-auto">
              <AlertCircle className="w-8 h-8 text-[#EF233C] mx-auto mb-3" />
              <h3 className="text-lg font-bold text-[#071A2B]">
                Unable to load vehicle inventory
              </h3>
              <p className="text-sm text-gray-600 mt-1.5 leading-relaxed">
                {loadState.error || 'Please check your connection and try loading vehicles again.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  carService.getCars().catch(() => {});
                }}
                className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 bg-[#071A2B] hover:bg-[#0B2239] text-white text-xs sm:text-[13px] font-bold rounded-lg transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Loading</span>
              </button>
            </div>
          ) : latestCarsToDisplay.length === 0 ? (
            <div className="bg-white rounded-2xl border border-gray-200 p-8 sm:p-10 text-center max-w-xl mx-auto">
              <CarFront className="w-9 h-9 text-gray-400 mx-auto mb-3" />
              <h3 className="text-lg font-bold text-[#071A2B]">
                {quickFilter === 'all'
                  ? 'No published vehicles currently available'
                  : 'No published vehicles match this filter'}
              </h3>
              <p className="text-sm text-gray-600 mt-1.5 leading-relaxed">
                {quickFilter === 'all'
                  ? 'New verified inventory is published regularly. Try Car Hunt to request a specific car.'
                  : 'Reset your quick filter or search across all active vehicles.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                {quickFilter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => setQuickFilter('all')}
                    className="px-5 py-2.5 bg-[#071A2B] text-white text-xs sm:text-[13px] font-bold rounded-lg cursor-pointer"
                  >
                    Show All Available Cars
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('/car-hunt')}
                    className="px-5 py-2.5 bg-[#EF233C] text-white text-xs sm:text-[13px] font-bold rounded-lg cursor-pointer"
                  >
                    Request via Car Hunt
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-6">
              {latestCarsToDisplay.map((car) => (
                <VideoCarCard
                  key={car.id}
                  variant="marketplace"
                  car={car}
                  isFavorite={favorites.includes(car.id)}
                  onToggleFavorite={onToggleFavorite}
                  onSelectCar={onSelectCar}
                  onPlayVideo={onPlayVideo}
                  onInterested={onInterested}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 3. Popular Right Now (Max 5 compact strip) */}
      {popularCars.length > 0 && (
        <section className="py-12 sm:py-14 bg-white border-b border-gray-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
              <div className="space-y-1">
                <h2 className="text-2xl sm:text-[1.875rem] font-extrabold text-[#071A2B] tracking-tight leading-[1.2] font-display">
                  Popular right now
                </h2>
                <p className="text-sm sm:text-[15px] text-gray-600 leading-relaxed">
                  Actively viewed vehicles across verified Nigerian dealers.
                </p>
              </div>

              <button
                type="button"
                onClick={() => navigate('/cars?sort=views')}
                className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#EF233C] hover:text-[#071A2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer group"
              >
                <span>View more popular cars</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-4 lg:gap-5">
              {popularCars.map((car) => {
                const thumb =
                  (car.gallery_image_1_url || '').trim() ||
                  (car.gallery_image_2_url || '').trim() ||
                  getCarCardPrimaryImage(car);
                const loc = (car.location || car.state || 'Nigeria').split(',')[0].trim();
                return (
                  <button
                    key={car.id}
                    type="button"
                    onClick={() => onSelectCar(car)}
                    className="group text-left whitespace-normal bg-white rounded-xl border border-gray-200 overflow-hidden hover:border-[#071A2B] hover:shadow-md transition-all flex flex-col cursor-pointer"
                  >
                    <div className="aspect-[16/10] w-full bg-[#071A2B] overflow-hidden shrink-0">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={`${car.year} ${car.make} ${car.model} in ${loc}`}
                          width={400}
                          height={250}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-gray-400">
                          <CarFront className="w-7 h-7" />
                        </div>
                      )}
                    </div>
                    <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-2">
                      <div>
                        <div className="text-[15px] font-bold text-[#071A2B] group-hover:text-[#EF233C] transition-colors line-clamp-2 min-h-[2.6em] leading-[1.35]">
                          {car.title}
                        </div>
                        <div className="text-xs text-gray-500 mt-1 tabular-nums line-clamp-1">
                          {car.year} · {loc}
                        </div>
                      </div>
                      <div className="text-base sm:text-[17px] font-extrabold text-[#071A2B] tabular-nums font-display whitespace-nowrap pt-1">
                        {FORMAT_CURRENCY(car.price)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* 4. Browse by Brand & Browse by Body Type Side-by-Side */}
      <section className="py-12 sm:py-14 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            <div className="lg:col-span-6">
              <BrowseByBrand
                cars={eligibleCars}
                embedded
                onSelectBrand={(brandName) => {
                  navigate(buildCarsSearchUrl({ make: brandName }));
                }}
                onViewAllBrands={() => navigate('/cars')}
              />
            </div>

            <div className="lg:col-span-6">
              <BrowseByType
                cars={eligibleCars}
                embedded
                onSelectType={(type) => {
                  navigate(buildCarsSearchUrl({ bodyType: type }));
                }}
                onViewAll={() => navigate('/cars')}
              />
            </div>
          </div>
        </div>
      </section>

      {/* 5. Trust & Buyer Confidence */}
      <WhyManifold onNavigate={navigate} onOpenInquiry={onOpenGeneralInquiry} />

      {/* 6. How Buying Works (3 Steps) */}
      <HowItWorks onNavigate={navigate} onOpenInquiry={onOpenGeneralInquiry} />

      {/* 7. Video Reviews / Buying Guides (Lower on Page) */}
      <YouTubeSection
        onPlayMedia={onPlayMedia}
        onExploreReviews={() => navigate('/reviews')}
      />

      {/* 8. Car Hunt / Sell Your Car Distinction */}
      <CarHuntBanner
        variant="inline"
        onStartHunt={() => {
          navigate('/car-hunt');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onSellCar={() => {
          navigate('/sell-a-car');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onRegisterDealer={() => {
          navigate('/dealer/register');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      {/* 9. Final CTA Banner */}
      <section className="pb-14 pt-2 bg-[#F7F8FA]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-[#071A2B] rounded-2xl px-6 py-8 sm:px-10 sm:py-10 flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-md border border-white/10">
            <div className="space-y-1.5">
              <h2 className="text-2xl sm:text-[1.75rem] font-extrabold text-white tracking-tight leading-snug font-display">
                Ready to find your next car?
              </h2>
              <p className="text-sm sm:text-[15px] text-gray-300 max-w-xl leading-[1.6]">
                Explore verified vehicles from approved dealers, compare prices, and connect with
                confidence.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                navigate('/cars');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="h-11 px-6 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs sm:text-sm font-bold rounded-lg shadow transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Browse Cars Now</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>

          {/* 3-Paragraph SEO-Rich Marketplace Guide Summary */}
          <div className="mt-8 bg-white rounded-2xl border border-gray-200 px-6 py-7 sm:px-9 sm:py-8 space-y-4">
            <p className="text-sm sm:text-[15px] text-[#374151] leading-[1.75]">
              Buying a dependable vehicle starts with clear comparison across{' '}
              <a
                href="/cars-for-sale-in-nigeria"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/cars-for-sale-in-nigeria');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="font-semibold text-[#071A2B] underline decoration-gray-300 hover:text-[#EF233C] hover:decoration-[#EF233C] transition-colors"
              >
                cars for sale in Nigeria
              </a>{' '}
              from accountable, approved showrooms. MANIFOLD brings verified dealership stock in
              Lagos, Abuja, Port Harcourt, and other cities together so buyers can review model
              year, mileage, transmission, fuel type, and dealer details before booking a viewing
              or asking for inspection support.
            </p>
            <p className="text-sm sm:text-[15px] text-[#374151] leading-[1.75]">
              Whether comparing clean foreign-used{' '}
              <a
                href="/tokunbo-cars-in-nigeria"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/tokunbo-cars-in-nigeria');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="font-semibold text-[#071A2B] underline decoration-gray-300 hover:text-[#EF233C] hover:decoration-[#EF233C] transition-colors"
              >
                Tokunbo cars in Nigeria
              </a>{' '}
              against documented{' '}
              <a
                href="/used-cars-for-sale-in-nigeria"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/used-cars-for-sale-in-nigeria');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="font-semibold text-[#071A2B] underline decoration-gray-300 hover:text-[#EF233C] hover:decoration-[#EF233C] transition-colors"
              >
                used cars for sale
              </a>
              , understanding what shapes{' '}
              <a
                href="/car-prices-in-nigeria"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/car-prices-in-nigeria');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="font-semibold text-[#071A2B] underline decoration-gray-300 hover:text-[#EF233C] hover:decoration-[#EF233C] transition-colors"
              >
                Nigerian car prices
              </a>{' '}
              protects your budget. Explore fuel-saving commuters, popular{' '}
              <a
                href="/toyota-cars-in-nigeria"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/toyota-cars-in-nigeria');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="font-semibold text-[#071A2B] underline decoration-gray-300 hover:text-[#EF233C] hover:decoration-[#EF233C] transition-colors"
              >
                Toyota
              </a>
              , Honda, and Mercedes-Benz models, or spacious{' '}
              <a
                href="/suvs-for-sale-in-nigeria"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/suvs-for-sale-in-nigeria');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="font-semibold text-[#071A2B] underline decoration-gray-300 hover:text-[#EF233C] hover:decoration-[#EF233C] transition-colors"
              >
                SUVs suited to Nigerian roads
              </a>{' '}
              right inside our live marketplace.
            </p>
            <p className="text-sm sm:text-[15px] text-[#374151] leading-[1.75]">
              Every smooth purchase pairs clear digital discovery with thorough physical checks. Use
              MANIFOLD&apos;s{' '}
              <a
                href="/how-to-inspect-a-used-car-in-nigeria"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/how-to-inspect-a-used-car-in-nigeria');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="font-semibold text-[#071A2B] underline decoration-gray-300 hover:text-[#EF233C] hover:decoration-[#EF233C] transition-colors"
              >
                used-car inspection checklist
              </a>{' '}
              alongside VIN history verification, diagnostic OBD scanning, and{' '}
              <a
                href="/car-hunt"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/car-hunt');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="font-semibold text-[#071A2B] underline decoration-gray-300 hover:text-[#EF233C] hover:decoration-[#EF233C] transition-colors"
              >
                Car Hunt sourcing
              </a>{' '}
              to compare shortlisted cars fairly and drive away with genuine peace of mind.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
