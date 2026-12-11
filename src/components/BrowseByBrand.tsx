import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { brandService } from '../services/brandService';
import { Car, CarBrand } from '../types';
import { FORMAT_NUMBER } from '../utils/formatters';

interface BrowseByBrandProps {
  onSelectBrand: (brandName: string) => void;
  onViewAllBrands: () => void;
  cars?: Car[];
  embedded?: boolean;
}

export const BrowseByBrand: React.FC<BrowseByBrandProps> = ({
  onSelectBrand,
  onViewAllBrands,
  cars,
  embedded = false,
}) => {
  const [brands, setBrands] = useState<CarBrand[]>(() =>
    brandService.getBrandsSync().filter((b) => b.is_active !== false)
  );
  const [loading, setLoading] = useState<boolean>(() => brandService.getBrandsSync().length === 0);

  useEffect(() => {
    let mounted = true;

    brandService
      .getActiveBrands()
      .then((data) => {
        if (mounted) {
          setBrands(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  const displayBrands = useMemo(() => {
    const liveCountByKey = new Map<string, { label: string; count: number }>();

    if (Array.isArray(cars)) {
      for (const car of cars) {
        const make = (car.make || '').trim();
        if (!make || make.toLowerCase() === 'vehicle') continue;
        const key = make.toLowerCase();
        const existing = liveCountByKey.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          liveCountByKey.set(key, { label: make, count: 1 });
        }
      }
    }

    const merged = new Map<
      string,
      { id: string; name: string; logo_url?: string; liveCount: number }
    >();

    for (const b of brands) {
      const name = (b.name || '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      merged.set(key, {
        id: b.id,
        name,
        logo_url: b.logo_url || undefined,
        liveCount: liveCountByKey.get(key)?.count ?? 0,
      });
    }

    for (const [key, entry] of liveCountByKey.entries()) {
      if (!merged.has(key)) {
        merged.set(key, {
          id: `live-brand-${key}`,
          name: entry.label,
          liveCount: entry.count,
        });
      }
    }

    const ordered = Array.from(merged.values()).sort((a, b) => {
      if (b.liveCount !== a.liveCount) return b.liveCount - a.liveCount;
      return a.name.localeCompare(b.name);
    });

    return ordered.slice(0, embedded ? 6 : 8);
  }, [brands, cars, embedded]);

  const content = (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h2 className="text-2xl sm:text-[1.75rem] font-extrabold text-[#071A2B] tracking-tight leading-[1.2] font-display">
            Browse by brand
          </h2>
          {!embedded && (
            <p className="text-sm sm:text-[15px] text-gray-600 mt-1.5 leading-relaxed">
              Explore vehicles from popular manufacturers listed on MANIFOLD.
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={onViewAllBrands}
          className="inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-bold text-[#EF233C] hover:text-[#071A2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer group"
        >
          <span>View all brands</span>
          <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
        </button>
      </div>

      {loading && displayBrands.length === 0 ? (
        <div
          className={`grid gap-3 ${
            embedded ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6' : 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-8'
          }`}
        >
          {Array.from({ length: embedded ? 6 : 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-26 rounded-xl border border-gray-100 bg-gray-50 animate-pulse"
            />
          ))}
        </div>
      ) : displayBrands.length === 0 ? (
        <div className="py-6 px-4 rounded-xl border border-dashed border-gray-200 text-center bg-gray-50/50">
          <p className="text-sm text-gray-500">No active vehicle brands available right now.</p>
        </div>
      ) : (
        <div
          className={`grid gap-3 ${
            embedded ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6' : 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-8'
          }`}
        >
          {displayBrands.map((brand) => (
            <button
              key={brand.id}
              type="button"
              onClick={() => onSelectBrand(brand.name)}
              className="flex flex-col items-center justify-center p-3.5 rounded-xl border border-gray-200 bg-white hover:border-[#071A2B] hover:shadow-sm transition-all duration-150 group text-center cursor-pointer min-h-[104px]"
            >
              <div className="w-10 h-10 rounded-full bg-gray-50 border border-gray-100 flex items-center justify-center mb-2 group-hover:border-[#EF233C]/40 group-hover:bg-red-50/40 transition-colors overflow-hidden">
                {brand.logo_url ? (
                  <img
                    src={brand.logo_url}
                    alt={`${brand.name} vehicles for sale`}
                    width={40}
                    height={40}
                    loading="lazy"
                    className="w-full h-full object-contain p-1.5"
                    onError={(ev) => {
                      ev.currentTarget.style.display = 'none';
                      const fallback = ev.currentTarget.nextElementSibling as HTMLElement | null;
                      if (fallback) fallback.style.display = 'inline';
                    }}
                  />
                ) : null}
                <span
                  style={{ display: brand.logo_url ? 'none' : 'inline' }}
                  className="font-extrabold text-sm text-[#071A2B] group-hover:text-[#EF233C] font-display"
                >
                  {brand.name.charAt(0)}
                </span>
              </div>

              <span className="text-[13px] font-bold text-[#071A2B] group-hover:text-[#EF233C] transition-colors line-clamp-1 whitespace-normal w-full">
                {brand.name}
              </span>

              {Array.isArray(cars) && brand.liveCount > 0 && (
                <span className="text-xs font-medium text-gray-500 mt-1 tabular-nums whitespace-nowrap">
                  {FORMAT_NUMBER(brand.liveCount)} {brand.liveCount === 1 ? 'car' : 'cars'}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </>
  );

  if (embedded) {
    return <div>{content}</div>;
  }

  return (
    <section className="py-12 bg-white border-b border-gray-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">{content}</div>
    </section>
  );
};
