import React from 'react';
import { HeroSearchBox, HeroSearchFilters } from './HeroSearchBox';
import { Car } from '../types';
import heroDealershipBanner from '../assets/images/hero_manifold_dealership_1791137893826.jpg';

interface HeroProps {
  cars?: Car[];
  onSearch: (filters: HeroSearchFilters) => void;
  onOpenAdvancedSearch: () => void;
  navigate: (route: string) => void;
}

const POPULAR_SEARCHES = [
  { label: 'Under ₦10m', route: '/cars?maxPrice=10000000' },
  { label: 'SUVs', route: '/cars?type=SUV' },
  { label: 'Automatic', route: '/cars?transmission=Automatic' },
  { label: 'Tokunbo', route: '/cars?condition=Foreign%20Used' },
  { label: 'Nigerian Used', route: '/cars?condition=Nigerian%20Used' },
  { label: 'New Arrivals', route: '/cars?sort=newest' },
];

export const Hero: React.FC<HeroProps> = ({
  cars = [],
  onSearch,
  onOpenAdvancedSearch,
  navigate,
}) => {
  return (
    <section className="relative bg-[#071A2B] pt-24 pb-10 sm:pt-28 sm:pb-12 lg:pt-32 lg:pb-14 overflow-hidden">
      {/* Crisp High-Contrast Automotive Hero Backdrop */}
      <div
        className="absolute inset-0 z-0 bg-[#071A2B]"
        style={{
          backgroundImage: `url(${heroDealershipBanner})`,
          backgroundPosition: 'center right',
          backgroundSize: 'cover',
          backgroundRepeat: 'no-repeat',
        }}
      >
        <img
          src={heroDealershipBanner}
          alt="Verified SUVs and luxury vehicles on display at a MANIFOLD partner dealership in Nigeria"
          width={1600}
          height={900}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          className="w-full h-full object-cover object-center brightness-90"
          onError={(e) => {
            const target = e.currentTarget;
            if (target.src !== '/assets/images/hero_manifold_dealership_1791137893826.jpg') {
              target.src = '/assets/images/hero_manifold_dealership_1791137893826.jpg';
            }
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#071A2B] via-[#071A2B]/88 to-[#071A2B]/40" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#071A2B] via-[#071A2B]/25 to-[#071A2B]/65" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 space-y-7 sm:space-y-8">
        {/* Focused Commercial Headline Block */}
        <div className="max-w-2xl space-y-4 pt-2">
          <p className="text-xs font-bold tracking-[0.2em] text-gray-200 uppercase">
            Nigeria&apos;s Verified Car Marketplace
          </p>

          <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-extrabold text-white tracking-[-0.025em] leading-[1.08] font-display">
            Find the right car.
            <br />
            <span className="text-[#EF233C]">With confidence.</span>
          </h1>

          <p className="text-sm sm:text-base lg:text-[1.0625rem] text-gray-200 font-normal max-w-xl leading-[1.6]">
            Verified cars for sale from trusted dealers across Nigeria. Search, compare transparent
            prices and connect with inspection support.
          </p>
        </div>

        {/* Prominent White Horizontal Search Bar */}
        <HeroSearchBox
          cars={cars}
          onSearch={onSearch}
          onOpenAdvancedSearch={onOpenAdvancedSearch}
          navigate={navigate}
        />

        {/* Compact Popular Search Shortcuts */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <span className="text-xs sm:text-[13px] font-semibold text-gray-200 mr-1">
            Popular searches:
          </span>
          {POPULAR_SEARCHES.map((shortcut) => (
            <button
              key={shortcut.label}
              type="button"
              onClick={() => navigate(shortcut.route)}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-[#EF233C] border border-white/15 hover:border-[#EF233C] text-xs sm:text-[13px] font-medium text-gray-100 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              {shortcut.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
};
