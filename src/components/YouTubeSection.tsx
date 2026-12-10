import React, { useEffect, useState } from 'react';
import { Play, ArrowRight, Video, Calendar } from 'lucide-react';
import { videoBlogService, type VideoBlogPost } from '../services/videoBlogService';

interface YouTubeSectionProps {
  onSelectVideo: (slug: string) => void;
  onViewAllVideos: () => void;
}

function formatPublishedDate(rawDate: string | null): string {
  if (!rawDate) return '';
  const ts = Date.parse(rawDate);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleDateString('en-NG', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const YouTubeSection: React.FC<YouTubeSectionProps> = ({
  onSelectVideo,
  onViewAllVideos,
}) => {
  const [videos, setVideos] = useState<VideoBlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);

    videoBlogService
      .getPublishedVideos({ limit: 3, signal: controller.signal })
      .then((res) => {
        setVideos(res.videos.slice(0, 3));
        setLoading(false);
      })
      .catch((err: any) => {
        if (err?.name === 'AbortError') return;
        setVideos([]);
        setLoadFailed(true);
        setLoading(false);
      });

    return () => controller.abort();
  }, []);

  return (
    <section
      aria-labelledby="home-video-blog-heading"
      className="py-14 sm:py-16 bg-white border-b border-gray-200"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div className="space-y-2 max-w-2xl">
            <span className="inline-block text-xs font-bold uppercase tracking-[0.18em] text-[#EF233C]">
              Insights &amp; Video Reviews
            </span>
            <h2
              id="home-video-blog-heading"
              className="text-2xl sm:text-[1.875rem] font-extrabold text-[#071A2B] tracking-tight font-display leading-[1.2]"
            >
              Car Video Blog
            </h2>
            <p className="text-sm sm:text-[15px] text-gray-600 leading-[1.6]">
              Car reviews, walkarounds and buying guides to help you make informed vehicle decisions.
            </p>
          </div>

          <button
            type="button"
            onClick={onViewAllVideos}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-gray-300 bg-white hover:border-[#071A2B] hover:text-[#EF233C] text-[13px] font-bold text-[#071A2B] transition-colors cursor-pointer whitespace-nowrap self-start md:self-auto group"
          >
            <span>View All Videos</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
          </button>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="rounded-xl border border-gray-200 bg-white overflow-hidden animate-pulse"
              >
                <div className="aspect-video w-full bg-gray-200" />
                <div className="p-5 space-y-2.5">
                  <div className="h-3 w-20 bg-gray-200 rounded" />
                  <div className="h-4 w-full bg-gray-200 rounded" />
                  <div className="h-3 w-4/5 bg-gray-100 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : videos.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-gray-300 bg-[#F7F8FA] px-6 py-10 text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-white border border-gray-200 flex items-center justify-center mx-auto text-[#071A2B] shadow-sm">
              <Video className="w-5 h-5 text-[#EF233C]" />
            </div>
            <h3 className="text-base font-bold text-[#071A2B]">
              {loadFailed ? 'Video Blog Temporarily Unavailable' : 'No Videos Published Yet'}
            </h3>
            <p className="text-sm text-gray-600 max-w-md mx-auto leading-relaxed">
              {loadFailed
                ? 'We could not load recent automotive videos right now. Check the full video blog page shortly.'
                : 'New automotive reviews, inspection walkthroughs, and Nigerian car buying guides published by our editorial team will appear here.'}
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={onViewAllVideos}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#EF233C] hover:underline cursor-pointer"
              >
                <span>Open Video Blog</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {videos.map((item) => {
              const dateLabel = formatPublishedDate(item.published_at || item.created_at);
              return (
                <a
                  key={item.id}
                  href={`/video-blog/${encodeURIComponent(item.slug)}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onSelectVideo(item.slug);
                  }}
                  className="group text-left whitespace-normal bg-white rounded-xl border border-gray-200 overflow-hidden hover:border-[#071A2B] hover:shadow-md transition-all duration-200 flex flex-col cursor-pointer"
                >
                  <div className="relative aspect-video w-full bg-[#071A2B] overflow-hidden shrink-0">
                    {item.thumbnail_url ? (
                      <img
                        src={item.thumbnail_url}
                        alt={`${item.title} — MANIFOLD Car Video Blog`}
                        width={480}
                        height={270}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-[#071A2B] text-white/40">
                        <Video className="w-10 h-10" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/25 group-hover:bg-black/15 transition-colors" />

                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-11 h-11 rounded-full bg-[#EF233C] text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </div>
                    </div>

                    {item.duration && (
                      <span className="absolute bottom-2.5 right-2.5 bg-black/80 text-white text-[11px] font-semibold px-2 py-0.5 rounded tabular-nums">
                        {item.duration}
                      </span>
                    )}
                  </div>

                  <div className="p-5 space-y-2 flex-1 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold uppercase tracking-wider text-[#EF233C]">
                          {item.category}
                        </span>
                        {dateLabel && (
                          <span className="text-gray-400 inline-flex items-center gap-1 tabular-nums">
                            <Calendar className="w-3 h-3" />
                            <span>{dateLabel}</span>
                          </span>
                        )}
                      </div>
                      <h3 className="text-[15px] font-bold text-[#071A2B] group-hover:text-[#EF233C] transition-colors line-clamp-2 leading-[1.4]">
                        {item.title}
                      </h3>
                      <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed">
                        {item.description}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-gray-100 flex items-center justify-between text-xs font-bold text-[#071A2B] group-hover:text-[#EF233C] transition-colors">
                      <span>Watch Video</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </div>
                </a>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
