import React from 'react';
import { Play, ArrowRight } from 'lucide-react';
import { MEDIA_REVIEWS, YouTubeMediaItem } from '../data/brandsAndTypes';

interface YouTubeSectionProps {
  onPlayMedia: (item: YouTubeMediaItem) => void;
  onExploreReviews?: () => void;
}

export const YouTubeSection: React.FC<YouTubeSectionProps> = ({
  onPlayMedia,
  onExploreReviews,
}) => {
  const episodes = MEDIA_REVIEWS.slice(0, 3);

  return (
    <section className="py-12 sm:py-16 bg-white border-b border-gray-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Left Header */}
          <div className="lg:col-span-4 space-y-3">
            <span className="inline-block text-xs font-bold uppercase tracking-[0.18em] text-[#EF233C]">
              Insights &amp; Buying Guides
            </span>
            <h2 className="text-2xl sm:text-[1.875rem] font-extrabold text-[#071A2B] tracking-tight font-display leading-[1.2]">
              Watch before you buy
            </h2>
            <p className="text-sm sm:text-[15px] text-gray-600 leading-[1.6]">
              Independent reviews, inspection checklists, and real-world market comparisons before
              you commit.
            </p>
            {onExploreReviews && (
              <div className="pt-1.5">
                <button
                  type="button"
                  onClick={onExploreReviews}
                  className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#071A2B] hover:text-[#EF233C] transition-colors cursor-pointer group"
                >
                  <span>Explore all videos</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                </button>
              </div>
            )}
          </div>

          {/* Right 3 Video Cards */}
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-5">
            {episodes.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onPlayMedia(item)}
                className="group text-left whitespace-normal bg-white rounded-xl border border-gray-200 overflow-hidden hover:border-[#071A2B] hover:shadow-md transition-all duration-200 flex flex-col cursor-pointer"
              >
                <div className="relative aspect-video w-full bg-[#071A2B] overflow-hidden shrink-0">
                  <img
                    src={item.thumbnail_url}
                    alt={`${item.title} — MANIFOLD video guide`}
                    width={480}
                    height={270}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute inset-0 bg-black/25 group-hover:bg-black/15 transition-colors" />

                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="w-10 h-10 rounded-full bg-[#EF233C] text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </div>
                  </div>

                  <span className="absolute bottom-2 right-2 bg-black/80 text-white text-[11px] font-semibold px-2 py-0.5 rounded tabular-nums">
                    {item.duration}
                  </span>
                </div>

                <div className="p-4 space-y-1.5 flex-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#EF233C]">
                    {item.category}
                  </div>
                  <h3 className="text-sm font-bold text-[#071A2B] group-hover:text-[#EF233C] transition-colors line-clamp-2 leading-[1.4]">
                    {item.title}
                  </h3>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
