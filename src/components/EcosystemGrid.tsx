import React from 'react';
import { ArrowRight, CarFront, Wrench, ShieldCheck, Gamepad2 } from 'lucide-react';
import { ECOSYSTEM_COMPONENTS, EcosystemComponentItem } from '../constants/ecosystem';

interface EcosystemGridProps {
  navigate: (route: string) => void;
  showActions?: boolean;
}

const ICON_MAP: Record<EcosystemComponentItem['id'], React.ComponentType<{ className?: string }>> = {
  marketplace: CarFront,
  mechanics: Wrench,
  security: ShieldCheck,
  game: Gamepad2,
};

export const EcosystemGrid: React.FC<EcosystemGridProps> = ({ navigate, showActions = true }) => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      {ECOSYSTEM_COMPONENTS.map((item) => {
        const Icon = ICON_MAP[item.id];
        return (
          <article
            key={item.id}
            className="bg-white rounded-xl border border-gray-200 p-6 sm:p-8 flex flex-col justify-between transition-colors hover:border-gray-300"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="w-11 h-11 rounded-lg bg-[#071A2B]/5 text-[#EF233C] flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <span className="text-xs font-extrabold tracking-[0.2em] text-gray-400 font-display tabular-nums">
                  {item.number}
                </span>
              </div>

              <h3 className="text-lg sm:text-xl font-extrabold text-[#071A2B] font-display tracking-tight">
                {item.title}
              </h3>

              <p className="text-sm text-gray-600 leading-relaxed">{item.summary}</p>
            </div>

            {showActions && item.route && item.ctaLabel && (
              <div className="pt-5 mt-6 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => navigate(item.route!)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#071A2B] hover:text-[#EF233C] transition-colors cursor-pointer whitespace-nowrap group"
                >
                  <span>{item.ctaLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </button>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
};
