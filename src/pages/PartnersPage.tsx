import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Compass,
  Megaphone,
  Search,
  BarChart3,
  Gamepad2,
  Code2,
  Handshake,
  Car,
  Wrench,
  Shield,
  Cpu,
  Share2,
  Landmark,
  MessageSquare,
} from 'lucide-react';
import pavilionShowcaseImg from '../assets/images/world_dealership_pavilion_1791804008874.jpg';
import gwagonBannerImg from '../assets/images/dark_gwagon_dusk_banner_1791137913608.jpg';
import { EcosystemGrid } from '../components/EcosystemGrid';
import { PARTNERSHIP_WHATSAPP_URL } from '../constants/ecosystem';
import { usePageSeo } from '../utils/seo';
import { getStaticRouteSeo } from '../utils/seoSchema';

interface PartnersPageProps {
  navigate: (route: string) => void;
}

const DIFFERENTIATORS = [
  {
    number: '01',
    title: 'Connected Lifecycle Architecture',
    detail:
      'Instead of treating vehicle search as a single isolated transaction, MANIFOLD links discovery, ownership support, security integration, and ongoing automotive engagement in one place.',
  },
  {
    number: '02',
    title: 'Built Around Buyer & Driver Clarity',
    detail:
      'Structured vehicle presentation, video media, and guided enquiries help reduce friction between buyers, dealerships, and automotive service providers.',
  },
  {
    number: '03',
    title: 'Active Multi-Channel Touchpoints',
    detail:
      'Drivers interact with MANIFOLD both when actively researching a purchase and through interactive digital experiences that sustain long-term brand recall.',
  },
  {
    number: '04',
    title: 'Partner-Ready Integration Model',
    detail:
      'Dealerships, mechanic networks, tracking companies, and technology providers connect into shared customer intent rather than building fragmented demand channels alone.',
  },
  {
    number: '05',
    title: 'Mobile-First Digital Foundation',
    detail:
      'Engineered for responsive everyday access across Nigerian mobile networks while supporting deeper showroom and ecosystem workflows on desktop.',
  },
];

const ACQUISITION_PILLARS = [
  {
    id: 'paid',
    icon: Megaphone,
    title: 'Paid Advertising',
    description:
      'Targeted performance campaigns across search and social channels built to reach high-intent vehicle buyers, sellers, and drivers seeking trusted automotive support.',
    wide: false,
  },
  {
    id: 'organic',
    icon: Search,
    title: 'Organic Search & Content Marketing',
    description:
      'Structured vehicle pages, video walkarounds, and practical automotive guides designed to capture compounding search demand over time.',
    wide: false,
  },
  {
    id: 'game',
    icon: Gamepad2,
    title: 'Interactive Game-Based Acquisition',
    description:
      'Our 3D interactive driving experience introduces automotive enthusiasts to MANIFOLD organically, strengthening engagement and linking play directly to marketplace discovery.',
    wide: false,
  },
  {
    id: 'tech',
    icon: Code2,
    title: 'Technology & Development',
    description:
      'Focused full-stack product engineering emphasizing speed, intuitive discovery flows, and dependable technical integration for future ecosystem partners.',
    wide: false,
  },
  {
    id: 'expertise',
    icon: BarChart3,
    title: 'Digital Marketing Expertise',
    description:
      'Acquisition strategy is guided by a team with over 12 years of digital marketing experience across performance funnels, conversion optimization, and audience growth.',
    wide: true,
  },
];

const PARTNER_CATEGORIES = [
  {
    icon: Handshake,
    title: 'Strategic & Business Development Partners',
    description:
      'Organizations interested in co-developing commercial initiatives, regional expansion pathways, and shared automotive ecosystem reach.',
  },
  {
    icon: Car,
    title: 'Automotive Industry Partners',
    description:
      'Dealership groups, vehicle importers, fleet operators, and automotive distributors seeking structured buyer access and stronger digital showroom presence.',
  },
  {
    icon: Wrench,
    title: 'Mechanic & Automotive Service Networks',
    description:
      'Diagnostic centers, multi-brand workshops, and maintenance networks looking to connect with drivers across inspection, repair, and routine care.',
  },
  {
    icon: Shield,
    title: 'Vehicle Tracker & Security Companies',
    description:
      'GPS tracking, telematics, and vehicle security providers aligned around protecting vehicles and supporting connected driver confidence.',
  },
  {
    icon: Cpu,
    title: 'Technology & Infrastructure Partners',
    description:
      'Cloud, verification, telemetry, and digital payment infrastructure providers helping strengthen platform reliability and partner integrations.',
  },
  {
    icon: Share2,
    title: 'Marketing & Distribution Partners',
    description:
      'Automotive creators, media channels, and regional distribution collaborators who expand high-trust reach across key cities.',
  },
  {
    icon: Landmark,
    title: 'Investors & Strategic Supporters',
    description:
      'Long-term capital partners and ecosystem advisors interested in supporting MANIFOLD’s phased growth and infrastructure rollout.',
  },
];

export const PartnersPage: React.FC<PartnersPageProps> = ({ navigate }) => {
  usePageSeo(getStaticRouteSeo('/partners'));

  const scrollToEcosystem = () => {
    const el = document.getElementById('ecosystem');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#111827]">
      {/* Section A: Hero */}
      <section className="relative bg-[#071A2B] text-white pt-28 pb-16 sm:pt-32 sm:pb-20 lg:pt-36 lg:pb-24 overflow-hidden border-b border-white/10">
        <div className="absolute inset-0 z-0">
          <img
            src={gwagonBannerImg}
            alt="MANIFOLD Auto Ecosystem Partner Showcase"
            width={1600}
            height={900}
            loading="eager"
            decoding="async"
            className="w-full h-full object-cover object-center brightness-45"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#071A2B] via-[#071A2B]/90 to-[#071A2B]/70" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#071A2B] via-transparent to-[#071A2B]/50" />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-gray-400 mb-6">
            <button
              type="button"
              onClick={() => navigate('/car-marketplace')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Home
            </button>
            <span>/</span>
            <span className="text-gray-200 font-medium">Partnerships</span>
          </nav>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#EF233C]">
                MANIFOLD Auto Ecosystem · Strategic Partnerships
              </p>

              <h1 className="text-3xl sm:text-5xl lg:text-[3.25rem] font-extrabold text-white tracking-tight leading-[1.08] font-display text-balance">
                The Future of Automotive Services in Nigeria Is Connected.
              </h1>

              <p className="text-base sm:text-lg text-gray-200 leading-relaxed max-w-2xl">
                MANIFOLD is building a unified automotive platform that brings together vehicle
                discovery, mechanic networks, vehicle tracking and security, and interactive driving
                experiences. We are opening conversations with strategic partners and investors ready
                to shape this ecosystem with us.
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-3.5">
                <a
                  href={PARTNERSHIP_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs sm:text-sm font-bold uppercase tracking-wider px-5 sm:px-6 py-3.5 rounded-lg shadow-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Book a Partnership Meeting</span>
                  <ArrowUpRight className="w-4 h-4 shrink-0" />
                </a>

                <button
                  type="button"
                  onClick={scrollToEcosystem}
                  className="inline-flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 text-white border border-white/20 text-xs sm:text-sm font-bold uppercase tracking-wider px-5 sm:px-6 py-3.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Explore the MANIFOLD Ecosystem</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-xl overflow-hidden border border-white/15 bg-[#0B2239]/80 shadow-2xl">
                <div className="aspect-[16/10] w-full overflow-hidden">
                  <img
                    src={pavilionShowcaseImg}
                    alt="MANIFOLD Connected Automotive Showroom and Interactive Ecosystem"
                    width={960}
                    height={600}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-5 sm:p-6 space-y-2 border-t border-white/10">
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#EF233C]">
                    Four Connected Pillars
                  </p>
                  <p className="text-sm text-gray-200 leading-relaxed">
                    Marketplace discovery · Mechanic support · Vehicle security · Interactive 3D
                    engagement
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section B: The MANIFOLD Ecosystem */}
      <section id="ecosystem" className="py-16 sm:py-20 bg-[#F7F8FA] border-b border-gray-200 scroll-mt-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-3xl space-y-3">
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#EF233C]">
              Ecosystem Architecture
            </p>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-[#071A2B] tracking-tight font-display text-balance">
              The MANIFOLD Ecosystem
            </h2>
            <p className="text-sm sm:text-base text-gray-600 leading-relaxed">
              Four interconnected layers designed to serve drivers, dealers, service specialists, and
              ecosystem partners through a single platform.
            </p>
          </div>

          <EcosystemGrid navigate={navigate} />
        </div>
      </section>

      {/* Section C: Why MANIFOLD Is Different */}
      <section className="py-16 sm:py-20 bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#EF233C]">
                Ecosystem Advantage
              </p>
              <h2 className="text-2xl sm:text-4xl font-extrabold text-[#071A2B] tracking-tight font-display text-balance">
                Why MANIFOLD Is Different
              </h2>
              <p className="text-sm sm:text-base text-gray-600 leading-relaxed">
                Most automotive platforms stop at static classified listings. MANIFOLD connects the
                broader automotive journey so partners benefit from sustained user engagement rather
                than one-off clicks.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => navigate('/about')}
                  className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#071A2B] hover:text-[#EF233C] transition-colors cursor-pointer whitespace-nowrap group"
                >
                  <span>Read About Our Vision</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 divide-y divide-gray-200 border-t border-b border-gray-200">
              {DIFFERENTIATORS.map((item) => (
                <div key={item.number} className="py-5 sm:py-6 flex gap-4 sm:gap-6 items-start">
                  <span className="text-sm sm:text-base font-extrabold text-[#EF233C] font-display tabular-nums pt-0.5 shrink-0">
                    {item.number}
                  </span>
                  <div className="space-y-1.5">
                    <h3 className="text-base sm:text-lg font-extrabold text-[#071A2B] font-display">
                      {item.title}
                    </h3>
                    <p className="text-sm text-gray-600 leading-relaxed">{item.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section D: Our User Acquisition Strategy */}
      <section className="py-16 sm:py-20 bg-[#F7F8FA] border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-3xl space-y-3">
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#EF233C]">
              Growth Engine
            </p>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-[#071A2B] tracking-tight font-display text-balance">
              Our User Acquisition Strategy
            </h2>
            <p className="text-sm sm:text-base text-gray-600 leading-relaxed">
              Partner value depends on consistent, high-intent audience growth. Our acquisition
              model blends performance media, organic search, experienced digital leadership,
              interactive product discovery, and modern platform engineering.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {ACQUISITION_PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <article
                  key={pillar.id}
                  className={`rounded-xl border p-6 sm:p-7 space-y-3 ${
                    pillar.wide
                      ? 'md:col-span-2 lg:col-span-2 bg-[#071A2B] text-white border-[#071A2B]'
                      : 'bg-white text-[#111827] border-gray-200'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                      pillar.wide ? 'bg-white/10 text-[#EF233C]' : 'bg-[#071A2B]/5 text-[#EF233C]'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3
                    className={`text-lg font-extrabold font-display ${
                      pillar.wide ? 'text-white' : 'text-[#071A2B]'
                    }`}
                  >
                    {pillar.title}
                  </h3>
                  <p
                    className={`text-sm leading-relaxed ${
                      pillar.wide ? 'text-gray-200 max-w-2xl' : 'text-gray-600'
                    }`}
                  >
                    {pillar.description}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section E: Partnership Opportunities */}
      <section className="py-16 sm:py-20 bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-3xl space-y-3">
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#EF233C]">
              Who We Collaborate With
            </p>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-[#071A2B] tracking-tight font-display text-balance">
              Partnership Opportunities
            </h2>
            <p className="text-sm sm:text-base text-gray-600 leading-relaxed">
              We welcome exploratory partnership discussions across the following areas as we expand
              the MANIFOLD Auto Ecosystem.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {PARTNER_CATEGORIES.map((category, index) => {
              const Icon = category.icon;
              const isFullRow = index === PARTNER_CATEGORIES.length - 1;
              return (
                <article
                  key={category.title}
                  className={`bg-[#F7F8FA] rounded-xl border border-gray-200 p-6 space-y-3 ${
                    isFullRow ? 'md:col-span-2 lg:col-span-3' : ''
                  }`}
                >
                  <div className="w-10 h-10 rounded-lg bg-white border border-gray-200 text-[#EF233C] flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base sm:text-lg font-extrabold text-[#071A2B] font-display">
                    {category.title}
                  </h3>
                  <p
                    className={`text-sm text-gray-600 leading-relaxed ${
                      isFullRow ? 'max-w-3xl' : ''
                    }`}
                  >
                    {category.description}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section F: Investment and Participation */}
      <section className="py-16 sm:py-20 bg-[#F7F8FA] border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-white rounded-2xl border border-gray-200 p-8 sm:p-12 space-y-6">
            <div className="space-y-3 max-w-3xl">
              <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#EF233C]">
                Private Discussions
              </p>
              <h2 className="text-2xl sm:text-4xl font-extrabold text-[#071A2B] tracking-tight font-display text-balance">
                Let's Build the Automotive Future Together
              </h2>
              <p className="text-sm sm:text-base text-gray-600 leading-relaxed">
                Alongside operational and commercial partnerships, MANIFOLD is open to private
                conversations with investors and strategic supporters who share our long-term view
                of connected automotive services in Nigeria.
              </p>
              <p className="text-sm text-gray-600 leading-relaxed">
                All partnership and participation discussions take place directly in private
                meetings with our leadership and development team so structures, scope, and
                alignment can be evaluated transparently case by case.
              </p>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-4">
              <a
                href={PARTNERSHIP_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 bg-[#071A2B] hover:bg-[#0B2239] text-white text-xs sm:text-sm font-bold uppercase tracking-wider px-6 py-3.5 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-4 h-4 text-[#EF233C] shrink-0" />
                <span>Start a Private Discussion</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              </a>

              <button
                type="button"
                onClick={() => navigate('/about')}
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#071A2B] hover:text-[#EF233C] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Compass className="w-4 h-4 shrink-0" />
                <span>Explore About MANIFOLD</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section G: Final CTA */}
      <section className="py-16 sm:py-20 bg-[#071A2B] text-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
          <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#EF233C]">
            Connect With Leadership
          </p>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight font-display text-balance">
            Interested in Building With MANIFOLD?
          </h2>
          <p className="text-sm sm:text-base text-gray-300 max-w-2xl mx-auto leading-relaxed">
            Schedule an introductory conversation directly with our leadership and development team
            to discuss strategic partnerships, service integrations, or ecosystem support.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-4">
            <a
              href={PARTNERSHIP_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs sm:text-sm font-bold uppercase tracking-wider px-7 py-4 rounded-lg shadow-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span>Book a Partnership Meeting</span>
              <ArrowUpRight className="w-4 h-4 shrink-0" />
            </a>
          </div>
        </div>
      </section>
    </div>
  );
};
