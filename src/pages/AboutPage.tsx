import React from 'react';
import { ArrowRight, ArrowUpRight, Link2, Smartphone, Gamepad2 } from 'lucide-react';
import heroDealershipBanner from '../assets/images/hero_manifold_dealership_1791137893826.jpg';
import { EcosystemGrid } from '../components/EcosystemGrid';
import { PARTNERSHIP_WHATSAPP_URL } from '../constants/ecosystem';
import { usePageSeo } from '../utils/seo';

interface AboutPageProps {
  navigate: (route: string) => void;
  onOpenInquiry?: () => void;
}

const APPROACH_PRINCIPLES = [
  {
    icon: Link2,
    title: 'Connectivity',
    description:
      'Bringing together vehicle discovery, service networks, security integration, and interactive engagement so drivers and industry partners do not have to rely on disconnected tools.',
  },
  {
    icon: Smartphone,
    title: 'Accessibility',
    description:
      'Designing clear mobile-first browsing, structured vehicle details, and straightforward enquiry flows built for everyday buyers, dealers, and service providers.',
  },
  {
    icon: Gamepad2,
    title: 'Engagement',
    description:
      'Using video walkarounds and interactive 3D driving experiences to keep automotive discovery engaging, memorable, and informative beyond a standard listing page.',
  },
];

export const AboutPage: React.FC<AboutPageProps> = ({ navigate }) => {
  usePageSeo({
    title: 'About MANIFOLD | A Connected Automotive Ecosystem',
    description:
      'Discover MANIFOLD Auto Ecosystem and our vision to connect vehicle buyers, sellers, automotive service providers, vehicle security, and interactive driving experiences.',
  });

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#111827]">
      {/* Section A: About MANIFOLD */}
      <section className="relative bg-[#071A2B] text-white pt-28 pb-16 sm:pt-32 sm:pb-20 overflow-hidden border-b border-white/10">
        <div className="absolute inset-0 z-0">
          <img
            src={heroDealershipBanner}
            alt="MANIFOLD Automotive Showroom"
            className="w-full h-full object-cover object-center brightness-40"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#071A2B] via-[#071A2B]/90 to-[#071A2B]/75" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#071A2B] via-transparent to-[#071A2B]/45" />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 space-y-6">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-gray-400">
            <button
              type="button"
              onClick={() => navigate('/car-marketplace')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Home
            </button>
            <span>/</span>
            <span className="text-gray-200 font-medium">About MANIFOLD</span>
          </nav>

          <div className="max-w-3xl space-y-5">
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#EF233C]">
              About MANIFOLD · Find · Verify · Drive
            </p>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] font-display text-balance">
              A Connected Automotive Ecosystem Built for the Way We Move
            </h1>
            <p className="text-base sm:text-lg text-gray-200 leading-relaxed">
              Car ownership and automotive trade involve far more than a single listing. MANIFOLD is
              focused on connecting vehicle buyers, sellers, dealerships, service providers, and
              interactive automotive experiences inside one cohesive platform tailored for Nigeria.
            </p>
          </div>
        </div>
      </section>

      {/* Section B: Our Vision */}
      <section className="py-16 sm:py-20 bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            <div className="lg:col-span-4 space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#EF233C]">
                Long-Term Direction
              </p>
              <h2 className="text-2xl sm:text-4xl font-extrabold text-[#071A2B] tracking-tight font-display">
                Our Vision
              </h2>
            </div>

            <div className="lg:col-span-8 space-y-4">
              <p className="text-base sm:text-lg text-[#071A2B] font-medium leading-relaxed">
                To make automotive discovery, maintenance coordination, vehicle protection, and brand
                engagement more connected, transparent, and dependable across Nigeria.
              </p>
              <p className="text-sm sm:text-base text-gray-600 leading-relaxed">
                From the moment someone explores a vehicle to everyday ownership support and future
                upgrades, our goal is to replace fragmented guesswork with a structured digital
                ecosystem where buyers, drivers, dealerships, and automotive partners all thrive.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section C: What We Are Building */}
      <section className="py-16 sm:py-20 bg-[#F7F8FA] border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-3xl space-y-3">
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#EF233C]">
              Ecosystem Pillars
            </p>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-[#071A2B] tracking-tight font-display">
              What We Are Building
            </h2>
            <p className="text-sm sm:text-base text-gray-600 leading-relaxed">
              Four core pillars anchor the MANIFOLD Auto Ecosystem, designed to work together across
              discovery, ownership support, security, and interactive engagement.
            </p>
          </div>

          <EcosystemGrid navigate={navigate} />
        </div>
      </section>

      {/* Section D: Our Approach */}
      <section className="py-16 sm:py-20 bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-3xl space-y-3">
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#EF233C]">
              Operating Principles
            </p>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-[#071A2B] tracking-tight font-display">
              Our Approach
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {APPROACH_PRINCIPLES.map((principle) => {
              const Icon = principle.icon;
              return (
                <article
                  key={principle.title}
                  className="bg-[#F7F8FA] rounded-xl border border-gray-200 p-6 sm:p-8 space-y-4"
                >
                  <div className="w-11 h-11 rounded-lg bg-white border border-gray-200 text-[#EF233C] flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-lg font-extrabold text-[#071A2B] font-display">
                    {principle.title}
                  </h3>
                  <p className="text-sm text-gray-600 leading-relaxed">{principle.description}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section E: Closing CTA */}
      <section className="py-16 sm:py-20 bg-[#071A2B] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-white/15 bg-[#0B2239]/80 p-6 sm:p-10 xl:p-12 grid grid-cols-1 lg:grid-cols-[minmax(0,45%)_minmax(0,1fr)] gap-8 lg:gap-10 xl:gap-12 items-center">
            <div className="min-w-0 space-y-3.5">
              <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#EF233C]">
                Next Step
              </p>
              <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-[1.12] font-display text-balance max-w-[550px]">
                Explore the MANIFOLD Ecosystem
              </h2>
              <p className="text-sm sm:text-base text-gray-300 leading-relaxed max-w-[460px]">
                Discover partnership opportunities, browse vehicles on the marketplace, or explore
                our automotive services and 3D world experience.
              </p>
            </div>

            <div className="min-w-0 flex flex-col items-stretch sm:items-start lg:items-end gap-4">
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center lg:justify-end gap-3 w-full">
                <button
                  type="button"
                  onClick={() => navigate('/partners')}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs sm:text-sm font-bold uppercase tracking-wider px-6 py-3.5 rounded-lg shadow-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Explore Partnerships</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/car-marketplace')}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 text-white border border-white/20 text-xs sm:text-sm font-bold uppercase tracking-wider px-5 py-3.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Browse Marketplace</span>
                </button>
              </div>

              <a
                href={PARTNERSHIP_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto inline-flex items-center justify-center sm:justify-start gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-200 hover:text-white px-2 py-2 transition-colors whitespace-nowrap"
              >
                <span>Book Partnership Meeting</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
