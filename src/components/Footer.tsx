import React from 'react';
import { Youtube, Instagram, Facebook, Twitter, Mail, MapPin } from 'lucide-react';
import { useRole } from '../context/RoleContext';
import { ManifoldBrandMark } from './ManifoldBrandMark';
import { SEO_HUB_GUIDES, SeoGuideCategory } from '../data/seoHubMeta';

interface FooterProps {
  navigate: (route: string) => void;
  onFilterBrand: (brandName: string) => void;
  onOpenInquiry?: () => void;
  onOpenAdminLogin?: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  navigate,
  onFilterBrand,
  onOpenInquiry,
  onOpenAdminLogin,
}) => {
  const { isGamePlayer, isDealerAccount } = useRole();

  const handleNav = (route: string) => {
    navigate(route);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="bg-[#071A2B] text-white border-t border-white/10 pt-14 pb-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10 pb-10 border-b border-white/10">
          {/* Brand Column */}
          <div className="lg:col-span-2 space-y-4">
            <button
              type="button"
              onClick={() => handleNav('/car-marketplace')}
              className="cursor-pointer inline-flex items-center gap-2.5 text-left"
            >
              <ManifoldBrandMark size="md" />
              <div className="flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="text-xl font-extrabold tracking-tight text-white font-display">
                    MANIFOLD
                  </span>
                  <span className="w-2 h-2 rounded-full bg-[#EF233C]" />
                </div>
                <span className="text-[10px] font-medium tracking-[0.22em] text-gray-400 uppercase mt-0.5">
                  FIND · VERIFY · DRIVE
                </span>
              </div>
            </button>

            <p className="text-sm text-gray-300 max-w-sm leading-[1.65]">
              Nigeria&apos;s verified automotive marketplace. Search approved dealer inventory,
              compare prices transparently, and buy with inspection support.
            </p>

            <div className="flex items-center gap-3 pt-1">
              <a
                href="https://www.youtube.com"
                target="_blank"
                rel="noopener noreferrer"
                className="w-9 h-9 rounded-full bg-white/5 hover:bg-[#EF233C] text-gray-300 hover:text-white flex items-center justify-center transition-colors"
                aria-label="MANIFOLD on YouTube"
              >
                <Youtube className="w-4 h-4" />
              </a>
              <a
                href="https://www.instagram.com"
                target="_blank"
                rel="noopener noreferrer"
                className="w-9 h-9 rounded-full bg-white/5 hover:bg-[#EF233C] text-gray-300 hover:text-white flex items-center justify-center transition-colors"
                aria-label="MANIFOLD on Instagram"
              >
                <Instagram className="w-4 h-4" />
              </a>
              <a
                href="https://www.facebook.com"
                target="_blank"
                rel="noopener noreferrer"
                className="w-9 h-9 rounded-full bg-white/5 hover:bg-[#EF233C] text-gray-300 hover:text-white flex items-center justify-center transition-colors"
                aria-label="MANIFOLD on Facebook"
              >
                <Facebook className="w-4 h-4" />
              </a>
              <a
                href="https://twitter.com"
                target="_blank"
                rel="noopener noreferrer"
                className="w-9 h-9 rounded-full bg-white/5 hover:bg-[#EF233C] text-gray-300 hover:text-white flex items-center justify-center transition-colors"
                aria-label="MANIFOLD on X"
              >
                <Twitter className="w-4 h-4" />
              </a>
            </div>

            <div className="pt-1 text-[13px] text-gray-300 space-y-2">
              <div className="flex items-center gap-2.5">
                <MapPin className="w-4 h-4 text-[#EF233C] shrink-0" />
                <span>Lekki Phase 1 &amp; Victoria Island, Lagos, Nigeria</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-[#EF233C] shrink-0" />
                <span>concierge@manifold.ng</span>
              </div>
            </div>
          </div>

          {/* Marketplace Column */}
          <div className="space-y-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">Marketplace</h4>
            <ul className="space-y-2.5 text-[13px] text-gray-300">
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/cars')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  Browse Cars
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/cars?featured=true')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  Featured Cars
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/cars?sort=views')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  Popular Cars
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/dealers')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  Verified Dealers
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/video-blog')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  Car Video Blog
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/reviews')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  Reviews &amp; Buying Guides
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/3d-world')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  MANIFOLD 3D World
                </button>
              </li>
            </ul>
          </div>

          {/* For Dealers & Sellers */}
          <div className="space-y-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">
              Dealers &amp; Sellers
            </h4>
            <ul className="space-y-2.5 text-[13px] text-gray-300">
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/sell-a-car')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  Sell a Car
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/car-hunt')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  Car Hunt Sourcing
                </button>
              </li>
              {!isGamePlayer && (
                <>
                  <li>
                    <button
                      type="button"
                      onClick={() => handleNav('/dealer/register')}
                      className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                    >
                      Dealer Registration
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() =>
                        handleNav(isDealerAccount ? '/dealer/dashboard' : '/dealer/sign-in')
                      }
                      className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                    >
                      {isDealerAccount ? 'Dealer Dashboard' : 'Dealer Login'}
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => handleNav('/dealer/subscription-plans')}
                      className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                    >
                      Subscription Plans
                    </button>
                  </li>
                </>
              )}
              <li>
                <button
                  type="button"
                  onClick={() => onFilterBrand('Toyota')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  Toyota Listings
                </button>
              </li>
            </ul>
          </div>

          {/* Company & Support */}
          <div className="space-y-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">
              Company &amp; Support
            </h4>
            <ul className="space-y-2.5 text-[13px] text-gray-300">
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/about')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  About MANIFOLD
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/partners')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  Partnerships
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/services')}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  Inspection &amp; Services
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenInquiry) {
                      onOpenInquiry();
                    } else {
                      handleNav('/services');
                    }
                  }}
                  className="hover:text-white transition-colors cursor-pointer text-left whitespace-normal"
                >
                  Buyer Concierge Support
                </button>
              </li>
              {!isGamePlayer && !isDealerAccount && (
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenAdminLogin) {
                        onOpenAdminLogin();
                      } else {
                        handleNav('/admin/login');
                      }
                    }}
                    className="text-gray-300 hover:text-white transition-colors cursor-pointer font-medium text-left whitespace-normal"
                    title="MANIFOLD Operational Portal"
                  >
                    Admin Sign In
                  </button>
                </li>
              )}
            </ul>
          </div>
        </div>

        {/* Dedicated SEO Content Hub Navigation Section */}
        <div
          aria-label="Automotive Buying Guides & Resources"
          className="py-8 border-b border-white/10 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">
              Nigerian Car Buying Guides &amp; Ownership Resources
            </h4>
            <span className="text-xs text-gray-400">
              Practical advice on pricing, models, inspections &amp; maintenance
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
            {(
              [
                'Buying & Pricing Guides',
                'Brands & Vehicle Types',
                'Inspections & Maintenance',
              ] as SeoGuideCategory[]
            ).map((category) => {
              const items = SEO_HUB_GUIDES.filter((g) => g.category === category);
              return (
                <div key={category} className="space-y-2.5">
                  <h5 className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    {category}
                  </h5>
                  <ul className="space-y-2 text-[13px] text-gray-300">
                    {items.map((guide) => (
                      <li key={guide.slug}>
                        <a
                          href={guide.slug}
                          onClick={(e) => {
                            e.preventDefault();
                            handleNav(guide.slug);
                          }}
                          className="hover:text-white transition-colors inline-block leading-snug"
                        >
                          {guide.shortTitle}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-7 flex flex-col sm:flex-row items-center justify-between text-[13px] text-gray-400 gap-3 text-center sm:text-left">
          <p>© 2026 MANIFOLD. All rights reserved.</p>
          <p className="text-gray-400">A Nigerian Automotive Marketplace</p>
        </div>
      </div>
    </footer>
  );
};
