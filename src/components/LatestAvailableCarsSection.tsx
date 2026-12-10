import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CarFront, RefreshCw } from 'lucide-react';
import { Car } from '../types';
import {
  carService,
  CarServiceLoadState,
  isPublicMarketplaceCar,
} from '../services/carService';
import { VideoCarCard } from './VideoCarCard';

interface LatestAvailableCarsSectionProps {
  cars: Car[];
  favorites: string[];
  onToggleFavorite: (carId: string) => void;
  onSelectCar: (car: Car) => void;
  onPlayVideo: (car: Car) => void;
  onInterested: (car: Car) => void;
  navigate: (route: string) => void;
  heading?: string;
  subheading?: string;
  browseHref?: string;
  browseLabel?: string;
  limit?: number;
}

export const LatestAvailableCarsSection: React.FC<LatestAvailableCarsSectionProps> = ({
  cars,
  favorites,
  onToggleFavorite,
  onSelectCar,
  onPlayVideo,
  onInterested,
  navigate,
  heading = 'Latest Available Vehicles on MANIFOLD',
  subheading = 'Browse verified live inventory currently available from approved dealerships across Nigeria.',
  browseHref = '/cars',
  browseLabel = 'Explore All Available Cars',
  limit = 10,
}) => {
  const [loadState, setLoadState] = useState<CarServiceLoadState>(() =>
    carService.getLoadState()
  );

  useEffect(() => {
    const unsub = carService.subscribeLoadState(setLoadState);
    if (!loadState.hasLoaded && !loadState.loading) {
      carService.getCars().catch(() => {
        // Error state captured by CarServiceLoadState
      });
    }
    return () => unsub();
  }, [loadState.hasLoaded, loadState.loading]);

  const latestAvailableCars = useMemo(() => {
    const publishedOnly = (cars || []).filter(isPublicMarketplaceCar);
    const sortedNewest = [...publishedOnly].sort((a, b) => {
      const timeA = Date.parse(a.created_at || '') || 0;
      const timeB = Date.parse(b.created_at || '') || 0;
      return timeB - timeA;
    });
    return sortedNewest.slice(0, Math.max(1, limit));
  }, [cars, limit]);

  const handleLinkNav = (e: React.MouseEvent, target: string) => {
    e.preventDefault();
    navigate(target);
  };

  return (
    <section
      aria-labelledby="latest-available-cars-heading"
      className="my-12 py-12 bg-[#F7F8FA] border-y border-gray-200"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#EF233C]">
              Live Marketplace Inventory
            </p>
            <h2
              id="latest-available-cars-heading"
              className="text-2xl sm:text-3xl font-extrabold text-[#071A2B] tracking-tight font-display"
            >
              {heading}
            </h2>
            <p className="text-sm sm:text-[15px] text-gray-600 leading-relaxed">
              {subheading}
            </p>
          </div>

          <a
            href={browseHref}
            onClick={(e) => handleLinkNav(e, browseHref)}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-[#071A2B] hover:text-[#EF233C] transition-colors shrink-0"
          >
            <span>{browseLabel}</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </a>
        </div>

        {/* Loading state on cold page loads */}
        {loadState.loading && latestAvailableCars.length === 0 ? (
          <div
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5"
            aria-label="Loading live vehicle listings"
          >
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="bg-white rounded-xl border border-gray-200 overflow-hidden animate-pulse"
              >
                <div className="aspect-[16/10] bg-gray-200" />
                <div className="p-4 space-y-3">
                  <div className="h-4 bg-gray-200 rounded w-3/4" />
                  <div className="h-3 bg-gray-100 rounded w-1/2" />
                  <div className="h-5 bg-gray-200 rounded w-2/3" />
                  <div className="h-9 bg-gray-100 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : loadState.error && latestAvailableCars.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 p-8 text-center space-y-3">
            <p className="text-sm font-semibold text-[#071A2B]">
              Unable to load live marketplace listings right now.
            </p>
            <p className="text-xs text-gray-500 max-w-md mx-auto">
              You can retry loading current dealership vehicles or visit the main marketplace directly.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => carService.getCars().catch(() => {})}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#071A2B] hover:bg-[#0F2942] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Live Inventory</span>
              </button>
              <a
                href="/cars"
                onClick={(e) => handleLinkNav(e, '/cars')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-gray-300 text-xs font-bold text-[#071A2B] hover:bg-gray-50 transition-colors"
              >
                <span>Open Marketplace</span>
              </a>
            </div>
          </div>
        ) : latestAvailableCars.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 p-8 text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-gray-100 text-[#071A2B] flex items-center justify-center mx-auto">
              <CarFront className="w-5 h-5" />
            </div>
            <p className="text-sm font-bold text-[#071A2B]">
              No active dealer vehicles are currently published.
            </p>
            <p className="text-xs text-gray-500 max-w-md mx-auto">
              Submit your exact car specification through MANIFOLD Car Hunt and approved dealers can
              respond with matching stock.
            </p>
            <div className="pt-1">
              <a
                href="/car-hunt"
                onClick={(e) => handleLinkNav(e, '/car-hunt')}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold transition-colors"
              >
                <span>Request via Car Hunt</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {latestAvailableCars.map((car) => (
                <VideoCarCard
                  key={car.id}
                  car={car}
                  variant="marketplace"
                  isFavorite={favorites.includes(car.id)}
                  onToggleFavorite={onToggleFavorite}
                  onSelectCar={onSelectCar}
                  onPlayVideo={onPlayVideo}
                  onInterested={onInterested}
                />
              ))}
            </div>

            <div className="mt-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-6 border-t border-gray-200">
              <p className="text-xs sm:text-[13px] text-gray-600">
                Showing {latestAvailableCars.length} latest published listing
                {latestAvailableCars.length === 1 ? '' : 's'} from approved dealerships on MANIFOLD.
              </p>
              <a
                href={browseHref}
                onClick={(e) => handleLinkNav(e, browseHref)}
                className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-[#071A2B] hover:bg-[#0F2942] text-white text-xs font-bold transition-colors self-start sm:self-auto"
              >
                <span>Browse All Available Vehicles</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </>
        )}
      </div>
    </section>
  );
};
