import React from 'react';
import { ShieldCheck, Building2, Wrench, Headphones } from 'lucide-react';

interface WhyManifoldProps {
  onNavigate?: (route: string) => void;
  onOpenInquiry?: () => void;
}

export const WhyManifold: React.FC<WhyManifoldProps> = ({ onNavigate, onOpenInquiry }) => {
  const pillars = [
    {
      icon: ShieldCheck,
      title: 'Verified Vehicles',
      description: 'Published listings undergo vehicle and specification verification.',
      onClick: () => onNavigate?.('/cars'),
    },
    {
      icon: Building2,
      title: 'Dealer Checks',
      description: 'Approved dealerships complete identity and business screening.',
      onClick: () => onNavigate?.('/dealers'),
    },
    {
      icon: Wrench,
      title: 'Inspection Support',
      description: 'Pre-purchase diagnostic and physical inspection guidance available.',
      onClick: () => onNavigate?.('/services'),
    },
    {
      icon: Headphones,
      title: 'Buyer Assistance',
      description: 'Direct support from shortlist comparison to dealer contact.',
      onClick: () => {
        if (onOpenInquiry) {
          onOpenInquiry();
        } else {
          onNavigate?.('/services');
        }
      },
    },
  ];

  return (
    <section className="py-10 sm:py-12 bg-white border-y border-gray-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-gray-200">
          {pillars.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.title}
                type="button"
                onClick={item.onClick}
                className="group flex items-start gap-4 py-5 sm:py-3 sm:px-6 first:sm:pl-0 last:sm:pr-0 text-left whitespace-normal hover:bg-gray-50/70 sm:hover:bg-transparent transition-colors cursor-pointer"
              >
                <div className="w-11 h-11 rounded-xl bg-red-50 border border-red-100 text-[#EF233C] flex items-center justify-center shrink-0 group-hover:bg-[#EF233C] group-hover:text-white transition-colors">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0 space-y-1">
                  <h3 className="text-[15px] font-bold text-[#071A2B] group-hover:text-[#EF233C] transition-colors leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-[13px] text-gray-600 leading-[1.55]">
                    {item.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
