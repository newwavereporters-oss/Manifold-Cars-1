import React, { useState, useEffect, useMemo } from 'react';
import { Search, ChevronDown, MapPin, SlidersHorizontal, Sparkles } from 'lucide-react';
import { BODY_TYPES, NIGERIAN_LOCATIONS } from '../data/brandsAndTypes';
import { BodyTypeCategory, Car, CarBrand } from '../types';
import { brandService } from '../services/brandService';
import { categoryService } from '../services/categoryService';
import { modelService } from '../services/modelService';

export interface HeroSearchFilters {
  make: string;
  model: string;
  location: string;
  minPrice: number | '';
  maxPrice: number | '';
  bodyType: string;
}

interface HeroSearchBoxProps {
  cars?: Car[];
  onSearch: (filters: HeroSearchFilters) => void;
  onOpenAdvancedSearch: () => void;
  navigate: (route: string) => void;
}

const BUDGET_OPTIONS = [
  { value: '', label: 'Any Budget', minPrice: '' as const, maxPrice: '' as const },
  { value: 'under-10m', label: 'Under ₦10m', minPrice: '' as const, maxPrice: 10000000 },
  { value: '10m-25m', label: '₦10m – ₦25m', minPrice: 10000000, maxPrice: 25000000 },
  { value: '25m-50m', label: '₦25m – ₦50m', minPrice: 25000000, maxPrice: 50000000 },
  { value: '50m-100m', label: '₦50m – ₦100m', minPrice: 50000000, maxPrice: 100000000 },
  { value: '100m-plus', label: '₦100m+', minPrice: 100000000, maxPrice: '' as const },
];

export const HeroSearchBox: React.FC<HeroSearchBoxProps> = ({
  cars = [],
  onSearch,
  onOpenAdvancedSearch,
  navigate,
}) => {
  const [selectedMake, setSelectedMake] = useState<string>('');
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [selectedBudget, setSelectedBudget] = useState<string>('');
  const [selectedBodyType, setSelectedBodyType] = useState<string>('');
  const [selectedLocation, setSelectedLocation] = useState<string>('');

  const [brands, setBrands] = useState<CarBrand[]>(() =>
    brandService.getBrandsSync().filter((b) => b.is_active !== false)
  );
  const [bodyTypes, setBodyTypes] = useState<BodyTypeCategory[]>(() => {
    const syncTypes = categoryService.getBodyTypesSync().filter((t) => t.is_active !== false);
    return syncTypes.length > 0 ? syncTypes : (BODY_TYPES as unknown as BodyTypeCategory[]);
  });
  const [serviceModels, setServiceModels] = useState<string[]>([]);

  useEffect(() => {
    let mounted = true;
    brandService
      .getActiveBrands()
      .then((data) => {
        if (mounted && data.length > 0) setBrands(data);
      })
      .catch(() => {});
    categoryService
      .getActiveBodyTypes()
      .then((data) => {
        if (mounted && data.length > 0) setBodyTypes(data);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    if (!selectedMake) {
      setServiceModels([]);
      return;
    }
    const currentBrand = brands.find(
      (b) => b.name.toLowerCase() === selectedMake.toLowerCase()
    );
    modelService
      .getModelsByBrand(selectedMake)
      .then((list) => {
        if (mounted) {
          setServiceModels(list.length > 0 ? list : currentBrand?.popular_models || []);
        }
      })
      .catch(() => {
        if (mounted) {
          setServiceModels(currentBrand?.popular_models || []);
        }
      });
    return () => {
      mounted = false;
    };
  }, [selectedMake, brands]);

  const makeOptions = useMemo(() => {
    const map = new Map<string, string>();
    brands.forEach((b) => {
      if (b.name?.trim()) map.set(b.name.trim().toLowerCase(), b.name.trim());
    });
    cars.forEach((c) => {
      if (c.make?.trim()) map.set(c.make.trim().toLowerCase(), c.make.trim());
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [brands, cars]);

  const modelOptions = useMemo(() => {
    if (!selectedMake) return [];
    const map = new Map<string, string>();
    serviceModels.forEach((m) => {
      if (m?.trim()) map.set(m.trim().toLowerCase(), m.trim());
    });
    cars
      .filter((c) => c.make?.trim().toLowerCase() === selectedMake.trim().toLowerCase())
      .forEach((c) => {
        if (c.model?.trim()) map.set(c.model.trim().toLowerCase(), c.model.trim());
      });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [selectedMake, serviceModels, cars]);

  const locationOptions = useMemo(() => {
    const set = new Set<string>(
      NIGERIAN_LOCATIONS.filter((l) => l !== 'All Locations')
    );
    cars.forEach((c) => {
      const loc = (c.location || c.state || '').trim();
      if (loc) set.add(loc);
    });
    return Array.from(set);
  }, [cars]);

  const bodyTypeOptions = useMemo(() => {
    const map = new Map<string, string>();
    bodyTypes.forEach((bt) => {
      if (bt.name?.trim()) map.set(bt.name.trim().toLowerCase(), bt.name.trim());
    });
    cars.forEach((c) => {
      if (c.body_type?.trim()) map.set(c.body_type.trim().toLowerCase(), c.body_type.trim());
    });
    return Array.from(map.values());
  }, [bodyTypes, cars]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const budget = BUDGET_OPTIONS.find((b) => b.value === selectedBudget);
    onSearch({
      make: selectedMake,
      model: selectedModel,
      location: selectedLocation === 'All Locations' ? '' : selectedLocation,
      minPrice: budget?.minPrice ?? '',
      maxPrice: budget?.maxPrice ?? '',
      bodyType: selectedBodyType,
    });
  };

  return (
    <div className="w-full bg-white rounded-xl shadow-[0_20px_48px_rgba(7,26,43,0.32)] border border-gray-200/80 overflow-hidden">
      <form onSubmit={handleSubmit} className="p-4 sm:p-5 lg:p-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5 lg:gap-4 items-end">
          {/* Make */}
          <div className="lg:col-span-2 flex flex-col">
            <label
              htmlFor="hero-search-make"
              className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-2"
            >
              Make
            </label>
            <div className="relative">
              <select
                id="hero-search-make"
                value={selectedMake}
                onChange={(e) => {
                  setSelectedMake(e.target.value);
                  setSelectedModel('');
                }}
                className="w-full h-12 pl-3.5 pr-9 bg-gray-50 border border-gray-200 rounded-lg text-sm text-[#071A2B] font-medium focus:bg-white focus:border-[#071A2B] focus:ring-1 focus:ring-[#071A2B] outline-none transition appearance-none cursor-pointer"
              >
                <option value="">Any Make</option>
                {makeOptions.map((make) => (
                  <option key={make} value={make}>
                    {make}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-4 pointer-events-none" />
            </div>
          </div>

          {/* Model */}
          <div className="lg:col-span-2 flex flex-col">
            <label
              htmlFor="hero-search-model"
              className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-2"
            >
              Model
            </label>
            <div className="relative">
              <select
                id="hero-search-model"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                disabled={!selectedMake}
                className="w-full h-12 pl-3.5 pr-9 bg-gray-50 border border-gray-200 rounded-lg text-sm text-[#071A2B] font-medium focus:bg-white focus:border-[#071A2B] focus:ring-1 focus:ring-[#071A2B] outline-none transition appearance-none cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
              >
                <option value="">Any Model</option>
                {modelOptions.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-4 pointer-events-none" />
            </div>
          </div>

          {/* Budget / Price */}
          <div className="lg:col-span-2 flex flex-col">
            <label
              htmlFor="hero-search-budget"
              className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-2"
            >
              Budget
            </label>
            <div className="relative">
              <select
                id="hero-search-budget"
                value={selectedBudget}
                onChange={(e) => setSelectedBudget(e.target.value)}
                className="w-full h-12 pl-3.5 pr-9 bg-gray-50 border border-gray-200 rounded-lg text-sm text-[#071A2B] font-medium focus:bg-white focus:border-[#071A2B] focus:ring-1 focus:ring-[#071A2B] outline-none transition appearance-none cursor-pointer"
              >
                {BUDGET_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-4 pointer-events-none" />
            </div>
          </div>

          {/* Body Type */}
          <div className="lg:col-span-2 flex flex-col">
            <label
              htmlFor="hero-search-body-type"
              className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-2"
            >
              Body Type
            </label>
            <div className="relative">
              <select
                id="hero-search-body-type"
                value={selectedBodyType}
                onChange={(e) => setSelectedBodyType(e.target.value)}
                className="w-full h-12 pl-3.5 pr-9 bg-gray-50 border border-gray-200 rounded-lg text-sm text-[#071A2B] font-medium focus:bg-white focus:border-[#071A2B] focus:ring-1 focus:ring-[#071A2B] outline-none transition appearance-none cursor-pointer"
              >
                <option value="">Any Type</option>
                {bodyTypeOptions.map((bt) => (
                  <option key={bt} value={bt}>
                    {bt}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-4 pointer-events-none" />
            </div>
          </div>

          {/* Location */}
          <div className="lg:col-span-2 flex flex-col">
            <label
              htmlFor="hero-search-location"
              className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-2"
            >
              Location
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-[#EF233C] absolute left-3 top-4 pointer-events-none" />
              <select
                id="hero-search-location"
                value={selectedLocation}
                onChange={(e) => setSelectedLocation(e.target.value)}
                className="w-full h-12 pl-9 pr-9 bg-gray-50 border border-gray-200 rounded-lg text-sm text-[#071A2B] font-medium focus:bg-white focus:border-[#071A2B] focus:ring-1 focus:ring-[#071A2B] outline-none transition appearance-none cursor-pointer"
              >
                <option value="">Any Location</option>
                {locationOptions.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-4 pointer-events-none" />
            </div>
          </div>

          {/* Primary Red CTA */}
          <div className="sm:col-span-2 lg:col-span-2">
            <button
              type="submit"
              className="w-full h-12 px-4 bg-[#EF233C] hover:bg-[#d91b32] active:scale-[0.98] text-white text-xs sm:text-sm font-bold uppercase tracking-wider rounded-lg flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer whitespace-nowrap"
            >
              <Search className="w-4 h-4 shrink-0" />
              <span>Search Cars</span>
            </button>
          </div>
        </div>

        {/* Utility row inside search panel */}
        <div className="mt-4 pt-3.5 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-[13px]">
          <button
            type="button"
            onClick={onOpenAdvancedSearch}
            className="inline-flex items-center gap-2 text-gray-600 hover:text-[#071A2B] font-semibold transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#EF233C] shrink-0" />
            <span>More filters (Year, Mileage, Gearbox)</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/cars?ai=Tokunbo%20SUV%20under%2045M%20Lagos')}
            className="inline-flex items-center gap-2 text-[#071A2B] hover:text-[#EF233C] font-bold transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#EF233C] shrink-0" />
            <span>AI &amp; Voice Search →</span>
          </button>
        </div>
      </form>
    </div>
  );
};
