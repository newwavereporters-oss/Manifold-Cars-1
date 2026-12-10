import React from 'react';
import { ArrowRight, CheckCircle2, Info } from 'lucide-react';
import { Car } from '../types';
import {
  getSeoGuideMetaBySlug,
  SEO_HUB_GUIDES,
  SeoGuideMeta,
} from '../data/seoHubMeta';
import {
  getSeoGuideContentBySlug,
  SeoArticleSection,
} from '../data/seoGuides';
import { usePageSeo } from '../utils/seo';
import { buildSeoGuideMetadata } from '../utils/seoSchema';
import { LatestAvailableCarsSection } from '../components/LatestAvailableCarsSection';

interface SeoGuidePageProps {
  slug: string;
  cars: Car[];
  favorites: string[];
  onToggleFavorite: (carId: string) => void;
  onSelectCar: (car: Car) => void;
  onPlayVideo: (car: Car) => void;
  onInterested: (car: Car) => void;
  navigate: (route: string) => void;
}

function formatReadableDate(isoDate: string): string {
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return isoDate;
  return new Date(parsed).toLocaleDateString('en-NG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export const SeoGuidePage: React.FC<SeoGuidePageProps> = ({
  slug,
  cars,
  favorites,
  onToggleFavorite,
  onSelectCar,
  onPlayVideo,
  onInterested,
  navigate,
}) => {
  const meta = getSeoGuideMetaBySlug(slug);
  const content = getSeoGuideContentBySlug(slug);

  const seoMetadata = React.useMemo(() => {
    if (meta) return buildSeoGuideMetadata(meta);
    return buildSeoGuideMetadata(SEO_HUB_GUIDES[0]);
  }, [meta]);

  usePageSeo(seoMetadata, Boolean(meta && content));

  if (!meta || !content) {
    return null;
  }

  const handleLinkClick = (e: React.MouseEvent, target: string) => {
    e.preventDefault();
    navigate(target);
  };

  const relatedGuides: SeoGuideMeta[] = meta.relatedSlugs
    .map((relSlug) => getSeoGuideMetaBySlug(relSlug))
    .filter((item): item is SeoGuideMeta => Boolean(item));

  const renderSection = (section: SeoArticleSection, idx: number) => (
    <section key={`${section.h2}-${idx}`} className="space-y-5">
      <h2 className="text-2xl sm:text-[1.75rem] font-extrabold text-[#071A2B] tracking-tight leading-snug font-display">
        {section.h2}
      </h2>

      <div className="space-y-4">
        {section.paragraphs.map((paragraph, pIdx) => (
          <p
            key={pIdx}
            className="text-base sm:text-[17px] text-[#374151] leading-[1.75]"
          >
            {paragraph}
          </p>
        ))}
      </div>

      {section.subsections && section.subsections.length > 0 && (
        <div className="space-y-6 pt-2">
          {section.subsections.map((sub, sIdx) => (
            <div key={sIdx} className="space-y-3">
              <h3 className="text-lg sm:text-xl font-bold text-[#071A2B] tracking-tight font-display">
                {sub.h3}
              </h3>
              <div className="space-y-3.5">
                {sub.paragraphs.map((p, spIdx) => (
                  <p
                    key={spIdx}
                    className="text-base sm:text-[17px] text-[#374151] leading-[1.75]"
                  >
                    {p}
                  </p>
                ))}
              </div>
              {sub.bullets && sub.bullets.length > 0 && (
                <ul className="space-y-2.5 pt-1">
                  {sub.bullets.map((bullet, bIdx) => (
                    <li
                      key={bIdx}
                      className="flex items-start gap-3 text-[15px] sm:text-base text-[#374151] leading-relaxed"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#EF233C] mt-2.5 shrink-0" />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}

      {section.bullets && section.bullets.length > 0 && (
        <ul className="space-y-3 pt-1">
          {section.bullets.map((bullet, bIdx) => (
            <li
              key={bIdx}
              className="flex items-start gap-3 text-[15px] sm:text-base text-[#374151] leading-relaxed"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#EF233C] mt-2.5 shrink-0" />
              <span>{bullet}</span>
            </li>
          ))}
        </ul>
      )}

      {section.checklist && (
        <div className="bg-[#F7F8FA] border border-gray-200 rounded-xl p-6 space-y-4 my-2">
          <h3 className="text-base sm:text-lg font-extrabold text-[#071A2B] font-display">
            {section.checklist.title}
          </h3>
          <ul className="space-y-3">
            {section.checklist.items.map((item, cIdx) => (
              <li
                key={cIdx}
                className="flex items-start gap-3 text-[15px] sm:text-base text-[#1F2937] leading-relaxed"
              >
                <CheckCircle2 className="w-4 h-4 text-[#071A2B] mt-1 shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {section.links && section.links.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 border-t border-gray-100">
          {section.links.map((link) => (
            <a
              key={link.href + link.label}
              href={link.href}
              onClick={(e) => handleLinkClick(e, link.href)}
              className="inline-flex items-center gap-1.5 text-sm font-bold text-[#071A2B] hover:text-[#EF233C] transition-colors"
            >
              <span>{link.label}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </a>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <article className="min-h-screen bg-white text-[#111827]">
      {/* Clean Editorial Header */}
      <header className="bg-[#071A2B] text-white pt-28 pb-14 sm:pt-32 sm:pb-16 border-b border-white/10">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-2 text-xs text-gray-300"
          >
            <a
              href="/car-marketplace"
              onClick={(e) => handleLinkClick(e, '/car-marketplace')}
              className="hover:text-white transition-colors"
            >
              Home
            </a>
            <span className="text-gray-500">/</span>
            <a
              href="/cars"
              onClick={(e) => handleLinkClick(e, '/cars')}
              className="hover:text-white transition-colors"
            >
              Marketplace
            </a>
            <span className="text-gray-500">/</span>
            <span className="text-gray-100 font-medium">{meta.shortTitle}</span>
          </nav>

          <div className="space-y-4">
            <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#EF233C]">
              {meta.category}
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-extrabold text-white tracking-tight leading-[1.12] font-display text-balance">
              {meta.h1}
            </h1>
            <p className="text-base sm:text-lg text-gray-200 leading-relaxed max-w-3xl">
              {meta.introSummary}
            </p>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs sm:text-[13px] text-gray-300">
            <span className="font-semibold text-white">{meta.author}</span>
            <span aria-hidden="true">·</span>
            <span>
              Published{' '}
              <time dateTime={meta.publishedDate}>
                {formatReadableDate(meta.publishedDate)}
              </time>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Last reviewed{' '}
              <time dateTime={meta.lastReviewedDate}>
                {formatReadableDate(meta.lastReviewedDate)}
              </time>
            </span>
            <span aria-hidden="true">·</span>
            <span>{meta.readTime}</span>
          </div>
        </div>
      </header>

      {/* First Half of Substantive Article Content */}
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-14 space-y-10">
        {content.beforeListingsSections.map((section, idx) => renderSection(section, idx))}
      </div>

      {/* Reusable Dynamic Latest 10 Available Listings Grid Positioned Mid-Article */}
      <LatestAvailableCarsSection
        cars={cars}
        favorites={favorites}
        onToggleFavorite={onToggleFavorite}
        onSelectCar={onSelectCar}
        onPlayVideo={onPlayVideo}
        onInterested={onInterested}
        navigate={navigate}
        heading={meta.listingsHeading}
        subheading={meta.listingsSubheading}
        browseHref={meta.browseHref}
        browseLabel={meta.browseLabel}
        limit={10}
      />

      {/* Second Half of Substantive Article Content */}
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pb-16 space-y-10">
        {content.afterListingsSections.map((section, idx) => renderSection(section, idx))}

        {/* Frequently Asked Questions */}
        {meta.faqs.length > 0 && (
          <section className="pt-8 border-t border-gray-200 space-y-6" aria-labelledby="faq-heading">
            <div className="space-y-1">
              <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#EF233C]">
                Common Buyer Questions
              </p>
              <h2
                id="faq-heading"
                className="text-2xl sm:text-[1.75rem] font-extrabold text-[#071A2B] tracking-tight font-display"
              >
                Frequently Asked Questions
              </h2>
            </div>

            <div className="divide-y divide-gray-200 border-y border-gray-200">
              {meta.faqs.map((faq, fIdx) => (
                <div key={fIdx} className="py-5 space-y-2">
                  <h3 className="text-base sm:text-lg font-bold text-[#071A2B] font-display">
                    {faq.question}
                  </h3>
                  <p className="text-[15px] sm:text-base text-[#374151] leading-[1.7]">
                    {faq.answer}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Responsible Advisory Notice */}
        <aside
          aria-label="Buyer and maintenance advisory"
          className="bg-[#F7F8FA] border border-gray-200 rounded-xl p-5 flex items-start gap-3.5"
        >
          <Info className="w-5 h-5 text-[#071A2B] mt-0.5 shrink-0" />
          <div className="text-[13px] sm:text-sm text-gray-600 leading-relaxed space-y-1">
            {meta.hasMechanicalDisclaimer ? (
              <p>
                <strong className="text-[#071A2B] font-semibold">Technical Note:</strong>{' '}
                This guide provides general educational vehicle ownership and inspection advice for
                Nigerian motorists. Mechanical, safety, and electrical symptoms vary by vehicle model
                and should always be verified by a qualified automotive technician using proper safety
                precautions and diagnostic equipment.
              </p>
            ) : (
              <p>
                <strong className="text-[#071A2B] font-semibold">Marketplace Note:</strong>{' '}
                Vehicle availability, specifications, and asking prices in Nigeria change frequently
                with currency conditions and individual car history. Always verify live listings,
                original customs/title papers, and an independent mechanical check before paying.
              </p>
            )}
          </div>
        </aside>

        {/* Closing Next-Step Marketplace CTA */}
        <section className="bg-[#071A2B] text-white rounded-2xl p-7 sm:p-9 space-y-5">
          <div className="space-y-2">
            <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight font-display">
              {content.closingHeading}
            </h2>
            <p className="text-sm sm:text-[15px] text-gray-300 leading-relaxed max-w-2xl">
              {content.closingSummary}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={meta.browseHref}
              onClick={(e) => handleLinkClick(e, meta.browseHref)}
              className="inline-flex items-center gap-2 h-11 px-6 rounded-lg bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs sm:text-sm font-bold transition-colors"
            >
              <span>{meta.browseLabel}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </a>
            <a
              href="/car-hunt"
              onClick={(e) => handleLinkClick(e, '/car-hunt')}
              className="inline-flex items-center gap-2 h-11 px-5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs sm:text-sm font-bold transition-colors"
            >
              <span>Request Car Hunt Sourcing</span>
            </a>
          </div>
        </section>

        {/* Related MANIFOLD Automotive Guides */}
        {relatedGuides.length > 0 && (
          <section className="pt-6 space-y-5" aria-labelledby="related-guides-heading">
            <h2
              id="related-guides-heading"
              className="text-xl sm:text-2xl font-extrabold text-[#071A2B] tracking-tight font-display"
            >
              Continue Reading on MANIFOLD
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {relatedGuides.map((rel) => (
                <a
                  key={rel.slug}
                  href={rel.slug}
                  onClick={(e) => handleLinkClick(e, rel.slug)}
                  className="group p-5 rounded-xl border border-gray-200 hover:border-gray-300 hover:shadow-sm bg-white transition-all flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#EF233C]">
                      {rel.category}
                    </p>
                    <h3 className="text-base font-bold text-[#071A2B] group-hover:text-[#EF233C] transition-colors leading-snug font-display">
                      {rel.shortTitle}
                    </h3>
                    <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed">
                      {rel.metaDescription}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#071A2B]">
                    <span>Read Guide</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </span>
                </a>
              ))}
            </div>
          </section>
        )}
      </div>
    </article>
  );
};
