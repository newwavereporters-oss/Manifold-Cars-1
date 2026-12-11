import React, { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import { Car } from '../types';
import { FORMAT_NUMBER } from '../utils/formatters';
import { normalizeBodyTypeKey } from '../utils/listingFilters';

interface BrowseByTypeProps {
  onSelectType: (type: string) => void;
  onViewAll: () => void;
  cars?: Car[];
  embedded?: boolean;
}

const CORE_BODY_TYPES = ['SUV', 'Sedan', 'Pickup', 'Hatchback', 'Coupe', 'Van'] as const;

export const BrowseByType: React.FC<BrowseByTypeProps> = ({
  onSelectType,
  onViewAll,
  cars,
  embedded = false,
}) => {
  const displayTypes = useMemo(() => {
    const countsByType = new Map<string, number>();

    if (Array.isArray(cars)) {
      for (const car of cars) {
        const key = normalizeBodyTypeKey(car.body_type);
        if (!key) continue;
        countsByType.set(key, (countsByType.get(key) ?? 0) + 1);
      }
    }

    const baseList = embedded ? CORE_BODY_TYPES.slice(0, 5) : CORE_BODY_TYPES;
    return baseList.map((name) => ({
      name,
      liveCount: countsByType.get(normalizeBodyTypeKey(name)) ?? 0,
    }));
  }, [cars, embedded]);

  const renderSilhouette = (type: string) => {
    switch (type) {
      case 'SUV':
        return (
          <svg
            className="w-11 h-5 text-gray-700 group-hover:text-[#EF233C] transition-colors"
            viewBox="0 0 48 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M4 16h40M6 16l3-6h12l6 4h15v2H6z" />
            <circle cx="12" cy="17" r="3" />
            <circle cx="36" cy="17" r="3" />
          </svg>
        );
      case 'Sedan':
        return (
          <svg
            className="w-11 h-5 text-gray-700 group-hover:text-[#EF233C] transition-colors"
            viewBox="0 0 48 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M3 16h42M5 16l5-4h14l8 4h12v2H3z" />
            <circle cx="11" cy="17" r="3" />
            <circle cx="37" cy="17" r="3" />
          </svg>
        );
      case 'Hatchback':
        return (
          <svg
            className="w-11 h-5 text-gray-700 group-hover:text-[#EF233C] transition-colors"
            viewBox="0 0 48 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M4 16h40M6 16l4-5h14l4 5h14v2H4z" />
            <circle cx="12" cy="17" r="3" />
            <circle cx="34" cy="17" r="3" />
          </svg>
        );
      case 'Pickup':
        return (
          <svg
            className="w-11 h-5 text-gray-700 group-hover:text-[#EF233C] transition-colors"
            viewBox="0 0 48 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M4 16h40M6 16l3-6h14v6h20v2H4z" />
            <circle cx="12" cy="17" r="3" />
            <circle cx="36" cy="17" r="3" />
          </svg>
        );
      case 'Coupe':
        return (
          <svg
            className="w-11 h-5 text-gray-700 group-hover:text-[#EF233C] transition-colors"
            viewBox="0 0 48 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M4 16h40M6 16l6-5h12l8 5h12v2H4z" />
            <circle cx="12" cy="17" r="3" />
            <circle cx="36" cy="17" r="3" />
          </svg>
        );
      case 'Van':
      default:
        return (
          <svg
            className="w-11 h-5 text-gray-700 group-hover:text-[#EF233C] transition-colors"
            viewBox="0 0 48 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M4 16h40M5 16l2-8h22l9 8h6v2H4z" />
            <circle cx="11" cy="17" r="3" />
            <circle cx="35" cy="17" r="3" />
          </svg>
        );
    }
  };

  const content = (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h2 className="text-2xl sm:text-[1.75rem] font-extrabold text-[#071A2B] tracking-tight leading-[1.2] font-display">
            Browse by body type
          </h2>
          {!embedded && (
            <p className="text-sm sm:text-[15px] text-gray-600 mt-1.5 leading-relaxed">
              Find the right body style for the way you drive.
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={onViewAll}
          className="inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-bold text-[#EF233C] hover:text-[#071A2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer group"
        >
          <span>View all types</span>
          <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
        </button>
      </div>

      <div
        className={`grid gap-3 ${
          embedded ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
        }`}
      >
        {displayTypes.map((type) => (
          <button
            key={type.name}
            type="button"
            onClick={() => onSelectType(type.name)}
            className="flex flex-col items-center justify-center p-3.5 rounded-xl border border-gray-200 bg-white hover:border-[#071A2B] hover:shadow-sm transition-all duration-150 group text-center cursor-pointer min-h-[104px]"
          >
            <div className="h-10 flex items-center justify-center mb-2">
              {renderSilhouette(type.name)}
            </div>
            <span className="text-[13px] font-bold text-[#071A2B] group-hover:text-[#EF233C] transition-colors whitespace-nowrap">
              {type.name}
            </span>
            {Array.isArray(cars) && type.liveCount > 0 && (
              <span className="text-xs font-medium text-gray-500 mt-1 tabular-nums whitespace-nowrap">
                {FORMAT_NUMBER(type.liveCount)} {type.liveCount === 1 ? 'car' : 'cars'}
              </span>
            )}
          </button>
        ))}
      </div>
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
