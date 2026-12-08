import React from 'react';
import { ArrowRight, Compass, Store } from 'lucide-react';
import gwagonBanner from '../assets/images/dark_gwagon_dusk_banner_1791137913608.jpg';

interface CarHuntBannerProps {
  onStartHunt: () => void;
  onSellCar?: () => void;
  onRegisterDealer?: () => void;
  variant?: 'inline' | 'hero-bottom';
}

export const CarHuntBanner: React.FC<CarHuntBannerProps> = ({
  onStartHunt,
  onSellCar,
  onRegisterDealer,
  variant = 'inline',
}) => {
  if (variant === 'inline') {
    return (
      <section className="py-12 bg-[#F7F8FA]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Car Hunt Buyer Sourcing */}
            <div className="lg:col-span-7 bg-[#0B2239] text-white rounded-2xl p-6 sm:p-8 border border-white/10 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-6">
              <div className="flex items-start gap-4">
                <div className="w-11 h-11 rounded-xl bg-[#EF233C]/20 border border-[#EF233C]/30 text-[#EF233C] flex items-center justify-center shrink-0 mt-0.5">
                  <Compass className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <span className="inline-block text-[11px] font-bold uppercase tracking-[0.18em] text-[#EF233C]">
                    MANIFOLD Car Hunt
                  </span>
                  <h3 className="text-xl sm:text-2xl font-bold text-white font-display leading-snug">
                    Can&apos;t find the car you&apos;re looking for?
                  </h3>
                  <p className="text-sm text-gray-300 max-w-md leading-[1.6]">
                    Tell us your preferred make, model, and budget. Our sourcing team locates verified
                    matches across partner dealerships.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onStartHunt}
                className="h-11 px-5 bg-[#EF233C] hover:bg-[#d91b32] text-white font-bold text-xs sm:text-[13px] uppercase tracking-wider rounded-lg shadow transition-all whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Request a Car</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>

            {/* Distinct Seller / Dealer Section */}
            <div className="lg:col-span-5 bg-white rounded-2xl p-6 sm:p-8 border border-gray-200 shadow-xs flex flex-col justify-between gap-5">
              <div className="flex items-start gap-4">
                <div className="w-11 h-11 rounded-xl bg-[#071A2B]/5 border border-gray-200 text-[#071A2B] flex items-center justify-center shrink-0 mt-0.5">
                  <Store className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <span className="inline-block text-[11px] font-bold uppercase tracking-[0.18em] text-gray-500">
                    For Sellers &amp; Dealerships
                  </span>
                  <h3 className="text-lg sm:text-xl font-bold text-[#071A2B] font-display leading-snug">
                    Sell a vehicle or join verified dealers
                  </h3>
                  <p className="text-sm text-gray-600 leading-[1.6]">
                    Reach active automotive buyers across Nigeria with transparent listings.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {onSellCar && (
                  <button
                    type="button"
                    onClick={onSellCar}
                    className="h-10 px-4 bg-[#071A2B] hover:bg-[#0B2239] text-white text-xs sm:text-[13px] font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Sell Your Car
                  </button>
                )}
                {onRegisterDealer && (
                  <button
                    type="button"
                    onClick={onRegisterDealer}
                    className="h-10 px-4 border border-gray-300 hover:border-[#071A2B] text-[#071A2B] text-xs sm:text-[13px] font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Become a Dealer
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="relative py-16 lg:py-20 bg-[#071A2B] text-white overflow-hidden">
      <div className="absolute inset-0 z-0 bg-[#071A2B]">
        <img
          src={gwagonBanner}
          alt="MANIFOLD Car Hunt Sourcing Concierge"
          width={1600}
          height={900}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover object-center filter brightness-50"
          onError={(e) => {
            const target = e.currentTarget;
            if (target.src !== '/assets/images/dark_gwagon_dusk_banner_1791137913608.jpg') {
              target.src = '/assets/images/dark_gwagon_dusk_banner_1791137913608.jpg';
            }
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#071A2B] via-[#071A2B]/85 to-transparent" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="max-w-2xl space-y-5">
          <h2 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight leading-tight font-display">
            Let <span className="text-[#EF233C]">MANIFOLD</span> Find The Right Car For You.
          </h2>

          <p className="text-sm sm:text-base text-gray-300 leading-relaxed">
            Tell us your budget, preferred make, model, and trim. Our specialists source and present
            verified options from trusted partner dealers.
          </p>

          <div className="pt-1">
            <button
              type="button"
              onClick={onStartHunt}
              className="inline-flex items-center gap-2 bg-[#EF233C] hover:bg-[#d91b32] text-white font-bold text-xs uppercase tracking-wider px-6 py-3.5 rounded-lg shadow-xl transition-all cursor-pointer"
            >
              <span>Request a Car</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
