import React, { Suspense, useState, useEffect } from 'react';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { SEO_HUB_SLUG_SET } from './data/seoHubMeta';
import { AdminGuard } from './components/AdminGuard';
import { DealerGuard } from './components/dealer/DealerGuard';
import { carService, isPublicMarketplaceCar } from './services/carService';
import { NotFoundView } from './components/NotFoundView';
import { ChunkErrorBoundary } from './components/ChunkErrorBoundary';
import { FloatingInstallButton } from './components/pwa/FloatingInstallButton';
import {
  normalizeBrowserLocation,
  parseManifoldRoute,
  ParsedRouteResult,
} from './utils/routing';
import {
  buildCarsSearchUrl,
  EMPTY_FILTER_STATE,
  ListingSortOption,
  parseListingSearchParams,
} from './utils/listingFilters';
import { engineAudio } from './utils/engineAudio';
import { musicLibrary } from './utils/musicLibraryService';
import { usePageSeo } from './utils/seo';
import { getStaticRouteSeo } from './utils/seoSchema';
import { Car, FilterState } from './types';
import { YouTubeMediaItem } from './data/brandsAndTypes';
import { Loader2, Sparkles } from 'lucide-react';

// Secondary public routes (lazy-loaded)
const ManifoldWorldPage = React.lazy(() =>
  import('./pages/ManifoldWorldPage').then((mod) => ({ default: mod.ManifoldWorldPage }))
);
const ListingsPage = React.lazy(() =>
  import('./pages/ListingsPage').then((mod) => ({ default: mod.ListingsPage }))
);
const CarDetailPage = React.lazy(() =>
  import('./pages/CarDetailPage').then((mod) => ({ default: mod.CarDetailPage }))
);
const DealersDirectoryPage = React.lazy(() =>
  import('./pages/DealersDirectoryPage').then((mod) => ({ default: mod.DealersDirectoryPage }))
);
const DealerStorefrontPage = React.lazy(() =>
  import('./pages/DealerStorefrontPage').then((mod) => ({ default: mod.DealerStorefrontPage }))
);
const CarHuntPage = React.lazy(() =>
  import('./pages/CarHuntPage').then((mod) => ({ default: mod.CarHuntPage }))
);
const ReviewsPage = React.lazy(() =>
  import('./pages/ReviewsPage').then((mod) => ({ default: mod.ReviewsPage }))
);
const VideoBlogPage = React.lazy(() =>
  import('./pages/VideoBlogPage').then((mod) => ({ default: mod.VideoBlogPage }))
);
const VideoBlogDetailPage = React.lazy(() =>
  import('./pages/VideoBlogDetailPage').then((mod) => ({ default: mod.VideoBlogDetailPage }))
);
const SellCarPage = React.lazy(() =>
  import('./pages/SellCarPage').then((mod) => ({ default: mod.SellCarPage }))
);
const ServicesPage = React.lazy(() =>
  import('./pages/ServicesPage').then((mod) => ({ default: mod.ServicesPage }))
);
const AboutPage = React.lazy(() =>
  import('./pages/AboutPage').then((mod) => ({ default: mod.AboutPage }))
);
const PartnersPage = React.lazy(() =>
  import('./pages/PartnersPage').then((mod) => ({ default: mod.PartnersPage }))
);
const SeoGuidePage = React.lazy(() =>
  import('./pages/SeoGuidePage').then((mod) => ({ default: mod.SeoGuidePage }))
);

// Public authentication & dealer onboarding routes (rendered OUTSIDE AdminGuard/DealerGuard)
const AdminLoginPage = React.lazy(() =>
  import('./pages/admin/AdminLoginPage').then((mod) => ({ default: mod.AdminLoginPage }))
);
const DealerSignInPage = React.lazy(() =>
  import('./pages/dealer/DealerSignInPage').then((mod) => ({ default: mod.DealerSignInPage }))
);
const DealerRegisterPage = React.lazy(() =>
  import('./pages/dealer/DealerRegisterPage').then((mod) => ({ default: mod.DealerRegisterPage }))
);
const DealerOfferPage = React.lazy(() =>
  import('./pages/dealer/DealerOfferPage').then((mod) => ({ default: mod.DealerOfferPage }))
);

// Protected Admin routes (rendered strictly INSIDE AdminGuard)
const AdminDashboardPage = React.lazy(() =>
  import('./pages/admin/AdminDashboardPage').then((mod) => ({ default: mod.AdminDashboardPage }))
);
const AdminEditCarPage = React.lazy(() =>
  import('./pages/admin/AdminEditCarPage').then((mod) => ({ default: mod.AdminEditCarPage }))
);

// Protected Dealer routes (rendered strictly INSIDE DealerGuard)
const DealerBusinessInfoPage = React.lazy(() =>
  import('./pages/dealer/DealerBusinessInfoPage').then((mod) => ({
    default: mod.DealerBusinessInfoPage,
  }))
);
const DealerOnboardingSuccessPage = React.lazy(() =>
  import('./pages/dealer/DealerOnboardingSuccessPage').then((mod) => ({
    default: mod.DealerOnboardingSuccessPage,
  }))
);
const DealerDashboardPage = React.lazy(() =>
  import('./pages/dealer/DealerDashboardPage').then((mod) => ({
    default: mod.DealerDashboardPage,
  }))
);
const DealerCarsPage = React.lazy(() =>
  import('./pages/dealer/DealerCarsPage').then((mod) => ({ default: mod.DealerCarsPage }))
);
const DealerAddCarPage = React.lazy(() =>
  import('./pages/dealer/DealerAddCarPage').then((mod) => ({ default: mod.DealerAddCarPage }))
);
const DealerEditCarPage = React.lazy(() =>
  import('./pages/dealer/DealerEditCarPage').then((mod) => ({ default: mod.DealerEditCarPage }))
);
const DealerEnquiriesPage = React.lazy(() =>
  import('./pages/dealer/DealerEnquiriesPage').then((mod) => ({
    default: mod.DealerEnquiriesPage,
  }))
);
const DealerBusinessProfilePage = React.lazy(() =>
  import('./pages/dealer/DealerBusinessProfilePage').then((mod) => ({
    default: mod.DealerBusinessProfilePage,
  }))
);
const DealerSubscriptionPlansPage = React.lazy(() =>
  import('./pages/dealer/DealerSubscriptionPlansPage').then((mod) => ({
    default: mod.DealerSubscriptionPlansPage,
  }))
);

// Conditional modals & AI concierge (lazy-loaded on demand)
const AdminLoginModal = React.lazy(() =>
  import('./components/AdminLoginModal').then((mod) => ({ default: mod.AdminLoginModal }))
);
const InquiryModal = React.lazy(() =>
  import('./components/InquiryModal').then((mod) => ({ default: mod.InquiryModal }))
);
const VideoPlayerModal = React.lazy(() =>
  import('./components/VideoPlayerModal').then((mod) => ({ default: mod.VideoPlayerModal }))
);
const FavoritesDrawer = React.lazy(() =>
  import('./components/FavoritesDrawer').then((mod) => ({ default: mod.FavoritesDrawer }))
);
const AdvancedSearchModal = React.lazy(() =>
  import('./components/AdvancedSearchModal').then((mod) => ({
    default: mod.AdvancedSearchModal,
  }))
);
const AiAutomotiveAssistant = React.lazy(() =>
  import('./components/ai/AiAutomotiveAssistant').then((mod) => ({
    default: mod.AiAutomotiveAssistant,
  }))
);

const RouteLoadingFallback: React.FC<{
  variant?: 'light' | 'dark';
  label?: string;
}> = ({ variant = 'light', label = 'Loading...' }) => {
  const isDark = variant === 'dark';
  return (
    <div
      className={`min-h-screen pt-32 pb-20 flex flex-col items-center justify-center ${
        isDark ? 'bg-[#071A2B] text-gray-300' : 'bg-[#F7F8FA] text-gray-500'
      }`}
    >
      <Loader2 className="w-8 h-8 animate-spin text-[#EF233C] mb-3" />
      <p className="text-xs uppercase tracking-widest font-bold">{label}</p>
    </div>
  );
};

export function App() {
  const [routeState, setRouteState] = useState<ParsedRouteResult>(() => {
    const { cleanUrl } = normalizeBrowserLocation(
      window.location.pathname,
      window.location.search,
      window.location.hash
    );
    return parseManifoldRoute(cleanUrl);
  });
  const currentRoute = routeState.normalizedRoute;

  const [cars, setCars] = useState<Car[]>(() => carService.getCarsSync());
  const [selectedCarSlug, setSelectedCarSlug] = useState<string | null>(() => routeState.slug);
  const [editingCarId, setEditingCarId] = useState<string | null>(() => routeState.editingCarId);
  const [dealerEditingCarId, setDealerEditingCarId] = useState<string | null>(
    () => routeState.dealerEditingCarId
  );
  const [aiSearchQuery, setAiSearchQuery] = useState<string>(() =>
    routeState.normalizedRoute === '/cars'
      ? parseListingSearchParams(routeState.queryString || window.location.search).aiQuery
      : ''
  );
  const [listingSortBy, setListingSortBy] = useState<ListingSortOption>(() =>
    routeState.normalizedRoute === '/cars'
      ? parseListingSearchParams(routeState.queryString || window.location.search).sortBy
      : 'newest'
  );
  const [listingFeaturedOnly, setListingFeaturedOnly] = useState<boolean>(() =>
    routeState.normalizedRoute === '/cars'
      ? parseListingSearchParams(routeState.queryString || window.location.search).featuredOnly
      : false
  );
  const [assistantSignal, setAssistantSignal] = useState<number>(0);
  const [aiAssistantReady, setAiAssistantReady] = useState<boolean>(false);
  const [slugCar, setSlugCar] = useState<Car | null>(null);
  const [slugCarLoading, setSlugCarLoading] = useState(false);
  const [slugCarError, setSlugCarError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = carService.subscribe((updated) => {
      setCars(updated);
    });
    return () => unsub();
  }, []);

  // Ensure all 3D game engine and music audio stop immediately when leaving `/3d-world`
  useEffect(() => {
    if (currentRoute !== '/3d-world') {
      engineAudio.stop();
      musicLibrary.pause();
    }
  }, [currentRoute]);

  // Defer AI Concierge Assistant chunk until browser idle or explicit user trigger
  useEffect(() => {
    if (assistantSignal > 0) {
      setAiAssistantReady(true);
      return;
    }
    if (aiAssistantReady) return;

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(() => setAiAssistantReady(true), { timeout: 3000 });
      return () => win.cancelIdleCallback?.(idleId);
    }

    const timer = window.setTimeout(() => setAiAssistantReady(true), 2500);
    return () => window.clearTimeout(timer);
  }, [assistantSignal, aiAssistantReady]);

  const publicCars = React.useMemo(() => cars.filter(isPublicMarketplaceCar), [cars]);

  // Favorites state with localStorage persistence (harmless UI preference)
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('manifold_favorites');
      return saved ? JSON.parse(saved) : ['car-highlander-2021'];
    } catch {
      return ['car-highlander-2021'];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('manifold_favorites', JSON.stringify(favorites));
    } catch {
      // ignore
    }
  }, [favorites]);

  const toggleFavorite = (carId: string) => {
    setFavorites((prev) =>
      prev.includes(carId) ? prev.filter((id) => id !== carId) : [...prev, carId]
    );
  };

  // Filter state for search (hydrated cleanly from /cars query params on initial load)
  const [filters, setFilters] = useState<FilterState>(() =>
    routeState.normalizedRoute === '/cars'
      ? parseListingSearchParams(routeState.queryString || window.location.search).filters
      : { ...EMPTY_FILTER_STATE }
  );

  // Modals state
  const [inquiryModalOpen, setInquiryModalOpen] = useState(false);
  const [inquiryCar, setInquiryCar] = useState<Car | null>(null);
  const [isGeneralInquiry, setIsGeneralInquiry] = useState(false);

  const [videoModalOpen, setVideoModalOpen] = useState(false);
  const [videoCar, setVideoCar] = useState<Car | null>(null);
  const [customVideo, setCustomVideo] = useState<YouTubeMediaItem | null>(null);

  const [favoritesDrawerOpen, setFavoritesDrawerOpen] = useState(false);
  const [advancedSearchModalOpen, setAdvancedSearchModalOpen] = useState(false);
  const [adminLoginModalOpen, setAdminLoginModalOpen] = useState(false);

  // Sync URL query parameters and sub-route identifiers cleanly
  const parseRoute = (rawPathWithQuery: string) => {
    const parsed = parseManifoldRoute(rawPathWithQuery);
    setRouteState(parsed);
    setSelectedCarSlug(parsed.slug);
    setEditingCarId(parsed.editingCarId);
    setDealerEditingCarId(parsed.dealerEditingCarId);

    if (parsed.normalizedRoute === '/cars') {
      const parsedSearch = parseListingSearchParams(parsed.queryString || '');
      setFilters(parsedSearch.filters);
      setListingSortBy(parsedSearch.sortBy);
      setListingFeaturedOnly(parsedSearch.featuredOnly);
      setAiSearchQuery(parsedSearch.aiQuery);
    } else {
      setListingSortBy('newest');
      setListingFeaturedOnly(false);
      setAiSearchQuery('');
    }
  };

  // Client-side Navigation routing (strict History API, never writes hash URLs)
  const navigate = (path: string) => {
    const trimmed = (path || '/').trim();
    const withoutHash = trimmed.startsWith('/#/')
      ? trimmed.slice(2)
      : trimmed.startsWith('#/')
      ? trimmed.slice(1)
      : trimmed;
    const [rawPathname, rawSearch] = withoutHash.split('?');
    const { cleanUrl } = normalizeBrowserLocation(
      rawPathname || '/',
      rawSearch ? `?${rawSearch}` : '',
      ''
    );

    window.history.pushState({}, '', cleanUrl);
    parseRoute(cleanUrl);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const syncFromWindowLocation = () => {
      const { cleanUrl, changed } = normalizeBrowserLocation(
        window.location.pathname,
        window.location.search,
        window.location.hash
      );
      if (changed) {
        window.history.replaceState({}, '', cleanUrl);
      }
      parseRoute(cleanUrl);
    };

    window.addEventListener('popstate', syncFromWindowLocation);
    window.addEventListener('hashchange', syncFromWindowLocation);
    syncFromWindowLocation();
    return () => {
      window.removeEventListener('popstate', syncFromWindowLocation);
      window.removeEventListener('hashchange', syncFromWindowLocation);
    };
  }, []);

  // Live Vehicle Resolution for /cars/:slug (never falls back to unrelated car)
  useEffect(() => {
    if (!selectedCarSlug) {
      setSlugCar(null);
      setSlugCarLoading(false);
      setSlugCarError(null);
      return;
    }

    const foundInList = cars.find(
      (c) => c.slug === selectedCarSlug || c.id === selectedCarSlug
    );
    if (foundInList) {
      setSlugCar(foundInList);
      setSlugCarLoading(false);
      setSlugCarError(null);
    } else {
      setSlugCarLoading(true);
      setSlugCarError(null);
      carService
        .getCarBySlug(selectedCarSlug)
        .then((car) => {
          setSlugCar(car);
          setSlugCarLoading(false);
        })
        .catch((err: any) => {
          setSlugCar(null);
          setSlugCarError(err?.message || 'Unable to load requested vehicle.');
          setSlugCarLoading(false);
        });
    }
  }, [selectedCarSlug, cars]);

  // Action handlers
  const handleOpenInquiry = (car?: Car) => {
    if (car) {
      setInquiryCar(car);
      setIsGeneralInquiry(false);
    } else {
      setInquiryCar(null);
      setIsGeneralInquiry(true);
    }
    setInquiryModalOpen(true);
  };

  const handlePlayCarVideo = (car: Car) => {
    setVideoCar(car);
    setCustomVideo(null);
    setVideoModalOpen(true);
  };

  const handleSelectCar = (car: Car) => {
    setSelectedCarSlug(car.slug);
    navigate(`/cars/${car.slug}`);
  };

  const handleHeroSearch = (searchFilters: {
    make: string;
    model: string;
    location: string;
    minPrice: number | '';
    maxPrice: number | '';
    bodyType?: string;
  }) => {
    const nextFilters: FilterState = {
      ...EMPTY_FILTER_STATE,
      make: searchFilters.make,
      model: searchFilters.model,
      location: searchFilters.location,
      minPrice: searchFilters.minPrice,
      maxPrice: searchFilters.maxPrice,
      bodyType: searchFilters.bodyType || '',
    };
    setFilters(nextFilters);
    navigate(buildCarsSearchUrl(nextFilters));
  };

  const favoriteCars = publicCars.filter((c) => favorites.includes(c.id));

  // Strictly resolve requested vehicle; never fall back to cars[0]
  const activeCar = selectedCarSlug
    ? slugCar || cars.find((c) => c.slug === selectedCarSlug || c.id === selectedCarSlug) || null
    : null;

  const isMissingSlugCar =
    routeState.isKnownRoute &&
    currentRoute === '/cars/:slug' &&
    !activeCar &&
    !slugCarLoading;

  const shouldApplyAppLevelSeo =
    routeState.scope === 'admin' ||
    routeState.scope === 'dealer' ||
    !routeState.isKnownRoute ||
    isMissingSlugCar;

  const appLevelSeo = React.useMemo(() => {
    if (!routeState.isKnownRoute || isMissingSlugCar) {
      return getStaticRouteSeo('/404');
    }
    return getStaticRouteSeo(currentRoute, routeState.queryString);
  }, [routeState.isKnownRoute, isMissingSlugCar, currentRoute, routeState.queryString]);

  usePageSeo(appLevelSeo, shouldApplyAppLevelSeo);

  const renderDeferredAssistant = (surface: 'marketplace' | 'car_detail' | 'dealer_portal', sourceCars: Car[], focusedCar?: Car | null) => {
    if (!aiAssistantReady) {
      return (
        <button
          type="button"
          onClick={() => setAssistantSignal((s) => s + 1)}
          className="fixed bottom-5 right-5 z-40 px-4 py-3 rounded-full bg-[#071A2B] hover:bg-[#0B2239] text-white shadow-2xl border border-white/15 flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider transition transform hover:-translate-y-0.5 cursor-pointer"
          aria-label="Open MANIFOLD AI Automotive Assistant"
        >
          <Sparkles className="w-4 h-4 text-[#EF233C]" />
          <span>Ask MANIFOLD AI</span>
        </button>
      );
    }

    return (
      <ChunkErrorBoundary variant="inline" resetKey={currentRoute}>
        <Suspense fallback={null}>
          <AiAutomotiveAssistant
            surface={surface}
            focusedCar={focusedCar}
            allCars={sourceCars}
            navigate={navigate}
            onOpenInquiry={handleOpenInquiry}
            externalOpenSignal={assistantSignal}
          />
        </Suspense>
      </ChunkErrorBoundary>
    );
  };

  // Section 3: Public Admin Login Route (OUTSIDE AdminGuard)
  if (currentRoute === '/admin/login') {
    return (
      <div className="min-h-screen bg-[#071A2B]">
        <ChunkErrorBoundary variant="dark" resetKey={currentRoute}>
          <Suspense fallback={<RouteLoadingFallback variant="dark" label="Loading Admin Portal..." />}>
            <AdminLoginPage navigate={navigate} />
          </Suspense>
        </ChunkErrorBoundary>
      </div>
    );
  }

  // Protected Admin Routes (STRICTLY INSIDE AdminGuard)
  if (routeState.scope === 'admin') {
    return (
      <AdminGuard navigate={navigate}>
        <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
          <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Admin Workspace..." />}>
            {!routeState.isKnownRoute ? (
              <div className="min-h-screen bg-[#F7F8FA]">
                <NotFoundView path={currentRoute} navigate={navigate} scope="admin" />
              </div>
            ) : currentRoute === '/admin/cars/:id/edit' && editingCarId ? (
              <div className="min-h-screen bg-[#F7F8FA]">
                <AdminEditCarPage carId={editingCarId} navigate={navigate} />
              </div>
            ) : (
              <div className="min-h-screen bg-[#F7F8FA]">
                <AdminDashboardPage navigate={navigate} activeRoute={currentRoute} />
              </div>
            )}
          </Suspense>
        </ChunkErrorBoundary>
      </AdminGuard>
    );
  }

  // Section 3: Dealer Portal Routes
  if (routeState.scope === 'dealer') {
    const isAuthDealerSubPage =
      currentRoute !== '/dealer/sign-in' &&
      currentRoute !== '/dealer/register' &&
      currentRoute !== '/dealer/offer';

    return (
      <>
        {currentRoute === '/dealer/sign-in' ? (
          <ChunkErrorBoundary variant="dark" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="dark" label="Loading Dealer Sign In..." />}>
              <DealerSignInPage navigate={navigate} />
            </Suspense>
          </ChunkErrorBoundary>
        ) : currentRoute === '/dealer/register' ? (
          <ChunkErrorBoundary variant="dark" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="dark" label="Loading Dealer Registration..." />}>
              <DealerRegisterPage navigate={navigate} />
            </Suspense>
          </ChunkErrorBoundary>
        ) : currentRoute === '/dealer/offer' ? (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Dealer Program..." />}>
              <DealerOfferPage navigate={navigate} />
            </Suspense>
          </ChunkErrorBoundary>
        ) : (
          <DealerGuard navigate={navigate} currentRoute={currentRoute}>
            <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
              <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Dealer Workspace..." />}>
                {!routeState.isKnownRoute ? (
                  <NotFoundView path={currentRoute} navigate={navigate} scope="dealer" />
                ) : currentRoute === '/dealer/business-information' ? (
                  <DealerBusinessInfoPage navigate={navigate} />
                ) : currentRoute === '/dealer/enquiries' ? (
                  <DealerEnquiriesPage navigate={navigate} />
                ) : currentRoute === '/dealer/business-profile' || currentRoute === '/dealer/profile' ? (
                  <DealerBusinessProfilePage navigate={navigate} />
                ) : currentRoute === '/dealer/onboarding-success' ? (
                  <DealerOnboardingSuccessPage navigate={navigate} />
                ) : currentRoute === '/dealer/cars/new' ? (
                  <DealerAddCarPage navigate={navigate} />
                ) : currentRoute === '/dealer/cars/:id/edit' && dealerEditingCarId ? (
                  <DealerEditCarPage carId={dealerEditingCarId} navigate={navigate} />
                ) : currentRoute === '/dealer/cars' ? (
                  <DealerCarsPage navigate={navigate} />
                ) : currentRoute === '/dealer/subscription' || currentRoute === '/dealer/subscription-plans' ? (
                  <DealerSubscriptionPlansPage navigate={navigate} />
                ) : (
                  <DealerDashboardPage navigate={navigate} />
                )}
              </Suspense>
            </ChunkErrorBoundary>
          </DealerGuard>
        )}
        {isAuthDealerSubPage && routeState.isKnownRoute && renderDeferredAssistant('dealer_portal', cars)}
      </>
    );
  }

  return (
    <div className="flex flex-col min-h-screen text-[#111827]">
      {/* Sticky Header with Signature Lockup & Brand Actions */}
      <Header
        currentRoute={currentRoute}
        navigate={navigate}
        favoritesCount={favorites.length}
        onOpenFavorites={() => setFavoritesDrawerOpen(true)}
        onOpenInquiry={() => handleOpenInquiry()}
        onOpenSearch={() => setAdvancedSearchModalOpen(true)}
        onOpenAdminLogin={() => setAdminLoginModalOpen(true)}
      />

      {/* Main View Router */}
      <main className="flex-1">
        {!routeState.isKnownRoute && (
          <NotFoundView path={currentRoute} navigate={navigate} scope="public" />
        )}

        {routeState.isKnownRoute && currentRoute === '/3d-world' && (
          <ChunkErrorBoundary variant="dark" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="dark" label="Entering MANIFOLD 3D World..." />}>
              <ManifoldWorldPage
                cars={cars}
                navigate={navigate}
                onSelectCar={handleSelectCar}
                onPlayVideo={handlePlayCarVideo}
                onInterested={(car) => handleOpenInquiry(car)}
              />
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {routeState.isKnownRoute &&
          (currentRoute === '/' || currentRoute === '/car-marketplace' || currentRoute === '/marketplace') && (
            <HomePage
              cars={publicCars}
              favorites={favorites}
              onToggleFavorite={toggleFavorite}
              onSelectCar={handleSelectCar}
              onPlayVideo={handlePlayCarVideo}
              onInterested={(car) => handleOpenInquiry(car)}
              onOpenGeneralInquiry={() => handleOpenInquiry()}
              onSearch={handleHeroSearch}
              onOpenAdvancedSearch={() => setAdvancedSearchModalOpen(true)}
              navigate={navigate}
            />
          )}

        {routeState.isKnownRoute && currentRoute === '/cars' && (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Marketplace..." />}>
              <ListingsPage
                key={`cars-${routeState.queryString}`}
                cars={publicCars}
                favorites={favorites}
                onToggleFavorite={toggleFavorite}
                onSelectCar={handleSelectCar}
                onPlayVideo={handlePlayCarVideo}
                onInterested={(car) => handleOpenInquiry(car)}
                navigate={navigate}
                initialFilters={filters}
                initialSortBy={listingSortBy}
                initialFeaturedOnly={listingFeaturedOnly}
                initialAiQuery={aiSearchQuery}
              />
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {routeState.isKnownRoute && currentRoute === '/cars/:slug' && (
          slugCarLoading ? (
            <div className="min-h-screen bg-[#F7F8FA] pt-32 pb-20 flex flex-col items-center justify-center">
              <Loader2 className="w-8 h-8 animate-spin text-[#EF233C] mb-3" />
              <p className="text-xs uppercase tracking-widest font-bold text-gray-500">
                Loading Verified Vehicle...
              </p>
            </div>
          ) : activeCar ? (
            <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
              <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Verified Vehicle..." />}>
                <CarDetailPage
                  car={activeCar}
                  allCars={publicCars}
                  isFavorite={favorites.includes(activeCar.id)}
                  onToggleFavorite={toggleFavorite}
                  onInterested={(car) => handleOpenInquiry(car)}
                  onPlayVideo={handlePlayCarVideo}
                  onSelectCar={handleSelectCar}
                  onAskAi={() => setAssistantSignal((s) => s + 1)}
                  navigate={navigate}
                />
              </Suspense>
            </ChunkErrorBoundary>
          ) : (
            <div className="min-h-screen bg-[#F7F8FA] pt-32 pb-20 text-center px-4">
              <h2 className="text-xl font-bold text-gray-900 mb-2">
                {slugCarError ? 'Unable to Load Vehicle' : 'Vehicle Not Found'}
              </h2>
              <p className="text-xs text-gray-500 mb-4 max-w-md mx-auto">
                {slugCarError
                  ? slugCarError
                  : 'The requested vehicle record could not be found in the live MANIFOLD inventory.'}
              </p>
              <button
                onClick={() => navigate('/cars')}
                className="px-4 py-2 bg-[#071A2B] text-white text-xs font-bold uppercase rounded-lg"
              >
                Browse All Vehicles
              </button>
            </div>
          )
        )}

        {routeState.isKnownRoute && currentRoute === '/dealers' && (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Verified Dealers..." />}>
              <DealersDirectoryPage cars={publicCars} navigate={navigate} />
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {routeState.isKnownRoute &&
          (currentRoute === '/dealers/:dealerSlug' || currentRoute === '/:dealerSlug') &&
          routeState.dealerSlug && (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Dealer Storefront..." />}>
              <DealerStorefrontPage
                dealerSlug={routeState.dealerSlug}
                cars={publicCars}
                favorites={favorites}
                onToggleFavorite={toggleFavorite}
                onSelectCar={handleSelectCar}
                onPlayVideo={handlePlayCarVideo}
                onInterested={(car) => handleOpenInquiry(car)}
                navigate={navigate}
              />
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {routeState.isKnownRoute && currentRoute === '/car-hunt' && (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Car Hunt..." />}>
              <CarHuntPage navigate={navigate} />
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {routeState.isKnownRoute && currentRoute === '/reviews' && (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Reviews..." />}>
              <ReviewsPage
                cars={publicCars}
                onSelectCar={handleSelectCar}
                navigate={navigate}
              />
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {routeState.isKnownRoute && currentRoute === '/video-blog' && (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Car Video Blog..." />}>
              <VideoBlogPage navigate={navigate} />
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {routeState.isKnownRoute && currentRoute === '/video-blog/:slug' && routeState.slug && (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Video Story..." />}>
              <VideoBlogDetailPage slug={routeState.slug} navigate={navigate} />
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {routeState.isKnownRoute && currentRoute === '/sell-a-car' && (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Sell Your Car..." />}>
              <SellCarPage navigate={navigate} />
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {routeState.isKnownRoute && currentRoute === '/services' && (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Concierge Services..." />}>
              <ServicesPage navigate={navigate} onOpenInquiry={() => handleOpenInquiry()} />
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {routeState.isKnownRoute && currentRoute === '/about' && (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading About MANIFOLD..." />}>
              <AboutPage navigate={navigate} onOpenInquiry={() => handleOpenInquiry()} />
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {routeState.isKnownRoute && currentRoute === '/partners' && (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Dealer Partners..." />}>
              <PartnersPage navigate={navigate} />
            </Suspense>
          </ChunkErrorBoundary>
        )}

        {routeState.isKnownRoute && SEO_HUB_SLUG_SET.has(currentRoute) && (
          <ChunkErrorBoundary variant="light" resetKey={currentRoute}>
            <Suspense fallback={<RouteLoadingFallback variant="light" label="Loading Automotive Guide..." />}>
              <SeoGuidePage
                slug={currentRoute}
                cars={publicCars}
                favorites={favorites}
                onToggleFavorite={toggleFavorite}
                onSelectCar={handleSelectCar}
                onPlayVideo={handlePlayCarVideo}
                onInterested={(car) => handleOpenInquiry(car)}
                navigate={navigate}
              />
            </Suspense>
          </ChunkErrorBoundary>
        )}
      </main>

      {/* Floating Install MANIFOLD CTA (Public Marketplace Surfaces, excludes /3d-world, Admin & Dealer) */}
      {currentRoute !== '/3d-world' && routeState.isKnownRoute && (
        <FloatingInstallButton />
      )}

      {/* AI Automotive Concierge Assistant (Non-3D Public Marketplace Surfaces) */}
      {currentRoute !== '/3d-world' &&
        routeState.isKnownRoute &&
        renderDeferredAssistant(
          currentRoute === '/cars/:slug' ? 'car_detail' : 'marketplace',
          publicCars,
          currentRoute === '/cars/:slug' ? activeCar : null
        )}

      {/* Global Footer (Rendered on non-3D world pages for full viewport gaming experience) */}
      {currentRoute !== '/3d-world' && (
        <Footer
          navigate={navigate}
          onFilterBrand={(brand) => {
            navigate(buildCarsSearchUrl({ make: brand }));
          }}
          onOpenInquiry={() => handleOpenInquiry()}
          onOpenAdminLogin={() => setAdminLoginModalOpen(true)}
        />
      )}

      {/* Admin Sign In Modal */}
      {adminLoginModalOpen && (
        <ChunkErrorBoundary variant="inline" resetKey="admin-login-modal">
          <Suspense fallback={null}>
            <AdminLoginModal
              isOpen={adminLoginModalOpen}
              onClose={() => setAdminLoginModalOpen(false)}
              onSuccessNavigate={(route) => navigate(route)}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}

      {/* Inquiry Concierge Modal */}
      {inquiryModalOpen && (
        <ChunkErrorBoundary variant="inline" resetKey="inquiry-modal">
          <Suspense fallback={null}>
            <InquiryModal
              isOpen={inquiryModalOpen}
              onClose={() => setInquiryModalOpen(false)}
              car={inquiryCar}
              generalInquiry={isGeneralInquiry}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}

      {/* Video Walkaround Player Modal */}
      {videoModalOpen && (
        <ChunkErrorBoundary variant="inline" resetKey="video-modal">
          <Suspense fallback={null}>
            <VideoPlayerModal
              isOpen={videoModalOpen}
              onClose={() => setVideoModalOpen(false)}
              car={videoCar}
              customVideo={customVideo}
              onInterested={(car) => handleOpenInquiry(car)}
              onViewDetails={(car) => handleSelectCar(car)}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}

      {/* Saved Vehicles Drawer */}
      {favoritesDrawerOpen && (
        <ChunkErrorBoundary variant="inline" resetKey="favorites-drawer">
          <Suspense fallback={null}>
            <FavoritesDrawer
              isOpen={favoritesDrawerOpen}
              onClose={() => setFavoritesDrawerOpen(false)}
              favorites={favoriteCars}
              onRemoveFavorite={toggleFavorite}
              onSelectCar={handleSelectCar}
              onInterested={(car) => handleOpenInquiry(car)}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}

      {/* Advanced Filter Modal */}
      {advancedSearchModalOpen && (
        <ChunkErrorBoundary variant="inline" resetKey="advanced-search-modal">
          <Suspense fallback={null}>
            <AdvancedSearchModal
              isOpen={advancedSearchModalOpen}
              onClose={() => setAdvancedSearchModalOpen(false)}
              filters={filters}
              onFilterChange={(key, value) => setFilters((prev) => ({ ...prev, [key]: value }))}
              onResetFilters={() => setFilters({ ...EMPTY_FILTER_STATE })}
              totalMatchingCars={publicCars.length}
              onApply={() => navigate(buildCarsSearchUrl(filters))}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}
    </div>
  );
}

export default App;
