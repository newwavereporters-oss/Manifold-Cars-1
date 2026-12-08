import React from 'react';
import { ArrowRight } from 'lucide-react';

interface HowItWorksProps {
  onNavigate?: (route: string) => void;
  onOpenInquiry?: () => void;
}

export const HowItWorks: React.FC<HowItWorksProps> = ({ onNavigate, onOpenInquiry }) => {
  const steps = [
    {
      number: '1',
      title: 'Search & Compare',
      description: 'Browse verified cars by brand, budget, body type, and condition.',
      onClick: () => onNavigate?.('/cars'),
    },
    {
      number: '2',
      title: 'Connect with a Dealer',
      description: 'Message dealers, reveal verified phone details, or negotiate directly.',
      onClick: () => onNavigate?.('/dealers'),
    },
    {
      number: '3',
      title: 'Verify & Buy',
      description: 'Schedule inspection support and complete your purchase with confidence.',
      onClick: () => (onOpenInquiry ? onOpenInquiry() : onNavigate?.('/services')),
    },
  ];

  return (
    <section className="py-12 sm:py-16 bg-[#F7F8FA] border-b border-gray-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Left Header */}
          <div className="lg:col-span-4 space-y-2.5">
            <span className="inline-block text-xs font-bold uppercase tracking-[0.18em] text-[#EF233C]">
              How MANIFOLD Works
            </span>
            <h2 className="text-2xl sm:text-[1.875rem] font-extrabold text-[#071A2B] tracking-tight font-display leading-[1.2]">
              Buy your next car in 3 simple steps
            </h2>
            <p className="text-sm sm:text-[15px] text-gray-600 leading-[1.6]">
              A straightforward, transparent path from vehicle discovery to handover.
            </p>
          </div>

          {/* Right Horizontal Steps */}
          <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-3 gap-5 lg:gap-6">
            {steps.map((step, idx) => (
              <div key={step.number} className="relative flex items-stretch gap-3">
                <button
                  type="button"
                  onClick={step.onClick}
                  className="group flex items-start gap-3.5 text-left whitespace-normal flex-1 p-5 rounded-xl bg-white border border-gray-200 hover:border-[#071A2B] hover:shadow-sm transition-all cursor-pointer"
                >
                  <span className="w-7 h-7 rounded-full bg-[#EF233C] text-white text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                    {step.number}
                  </span>
                  <div className="min-w-0 space-y-1.5">
                    <h3 className="text-[15px] font-bold text-[#071A2B] group-hover:text-[#EF233C] transition-colors leading-snug">
                      {step.title}
                    </h3>
                    <p className="text-[13px] text-gray-600 leading-[1.55]">{step.description}</p>
                  </div>
                </button>

                {idx < steps.length - 1 && (
                  <ArrowRight className="hidden md:block w-4 h-4 text-gray-300 shrink-0 self-center -mr-4" />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
