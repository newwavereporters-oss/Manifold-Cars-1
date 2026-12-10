import React, { useEffect, useState } from 'react';
import {
  Play,
  Search,
  Video,
  Calendar,
  ArrowRight,
  ChevronRight,
  CarFront,
  Loader2,
} from 'lucide-react';
import { videoBlogService, type VideoBlogPost } from '../services/videoBlogService';
import { VIDEO_BLOG_CATEGORIES } from '../utils/videoBlog';
import { usePageSeo } from '../utils/seo';
import { getStaticRouteSeo } from '../utils/seoSchema';

interface VideoBlogPageProps {
  navigate: (route: string) => void;
}

const PAGE_SIZE = 9;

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

export const VideoBlogPage: React.FC<VideoBlogPageProps> = ({ navigate }) => {
  usePageSeo(getStaticRouteSeo('/video-blog'));

  const [videos, setVideos] = useState<VideoBlogPost[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [categories, setCategories] = useState<string[]>([...VIDEO_BLOG_CATEGORIES]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

    videoBlogService
      .getPublishedVideos({
        limit: PAGE_SIZE,
        offset: 0,
        category: selectedCategory === 'All' ? undefined : selectedCategory,
        q: debouncedSearch || undefined,
        signal: controller.signal,
      })
      .then((res) => {
        setVideos(res.videos);
        setTotal(res.total);
        setHasMore(res.hasMore);
        if (res.categories.length > 0) {
          setCategories(res.categories);
        }
        setLoading(false);
      })
      .catch((err: any) => {
        if (err?.name === 'AbortError') return;
        setErrorMsg(err?.message || 'Unable to load Car Video Blog posts.');
        setVideos([]);
        setLoading(false);
      });

    return () => controller.abort();
  }, [selectedCategory, debouncedSearch]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await videoBlogService.getPublishedVideos({
        limit: PAGE_SIZE,
        offset: videos.length,
        category: selectedCategory === 'All' ? undefined : selectedCategory,
        q: debouncedSearch || undefined,
      });
      setVideos((prev) => {
        const existingIds = new Set(prev.map((v) => v.id));
        const nextItems = res.videos.filter((v) => !existingIds.has(v.id));
        return [...prev, ...nextItems];
      });
      setTotal(res.total);
      setHasMore(res.hasMore);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load more videos.');
    } finally {
      setLoadingMore(false);
    }
  };

  const categoryTabs = ['All', ...categories];

  return (
    <div className="min-h-screen bg-[#F7F8FA] pt-24 pb-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-gray-500 mb-5">
          <button
            type="button"
            onClick={() => navigate('/car-marketplace')}
            className="hover:text-[#071A2B] cursor-pointer"
          >
            Home
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-gray-400" />
          <span className="text-[#071A2B] font-semibold">Car Video Blog</span>
        </nav>

        {/* Hero Banner */}
        <div className="bg-[#071A2B] text-white rounded-2xl p-6 sm:p-10 mb-8 border border-white/10 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <span className="inline-block text-xs font-extrabold uppercase tracking-[0.2em] text-[#EF233C]">
              MANIFOLD AUTOMOTIVE JOURNAL
            </span>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-display leading-tight">
              Car Video Blog
            </h1>
            <p className="text-sm sm:text-base text-gray-300 leading-relaxed">
              Watch car reviews, vehicle walkarounds, buying guides and Nigerian ownership tips before choosing your next vehicle on MANIFOLD.
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('/cars')}
            className="inline-flex items-center justify-center gap-2 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs sm:text-sm font-bold px-5 py-3 rounded-lg shadow transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start lg:self-auto"
          >
            <CarFront className="w-4 h-4" />
            <span>Browse Verified Cars</span>
          </button>
        </div>

        {/* Search & Category Filters */}
        <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 mb-8 shadow-sm space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search reviews, SUVs, Toyota, walkarounds..."
                aria-label="Search video blog"
                className="w-full h-11 pl-10 pr-4 bg-[#F7F8FA] border border-gray-200 rounded-xl text-sm text-[#071A2B] placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#EF233C]/30 focus:border-[#EF233C]"
              />
            </div>

            <div className="text-xs font-semibold text-gray-500 tabular-nums">
              {loading ? 'Loading videos...' : `${total} published video${total === 1 ? '' : 's'}`}
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {categoryTabs.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#071A2B] text-white shadow-sm'
                      : 'bg-[#F7F8FA] border border-gray-200 text-gray-600 hover:bg-gray-100 hover:text-[#071A2B]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* Video Grid / States */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3, 4, 5, 6].map((idx) => (
              <div
                key={idx}
                className="bg-white rounded-xl border border-gray-200 overflow-hidden animate-pulse"
              >
                <div className="aspect-video w-full bg-gray-200" />
                <div className="p-5 space-y-3">
                  <div className="h-3 w-24 bg-gray-200 rounded" />
                  <div className="h-5 w-full bg-gray-200 rounded" />
                  <div className="h-3 w-5/6 bg-gray-100 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : errorMsg ? (
          <div className="bg-white rounded-2xl border border-red-200 p-10 text-center space-y-3">
            <Video className="w-9 h-9 text-[#EF233C] mx-auto" />
            <h2 className="text-lg font-bold text-[#071A2B]">Unable to Load Videos</h2>
            <p className="text-sm text-gray-600 max-w-md mx-auto">{errorMsg}</p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('All');
                setSearchInput('');
              }}
              className="px-4 py-2 bg-[#071A2B] text-white text-xs font-bold rounded-lg cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : videos.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center space-y-3 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-[#F7F8FA] border border-gray-200 flex items-center justify-center mx-auto">
              <Video className="w-5 h-5 text-[#EF233C]" />
            </div>
            <h2 className="text-lg font-bold text-[#071A2B]">
              {debouncedSearch || selectedCategory !== 'All'
                ? 'No Matching Videos Found'
                : 'No Published Videos Yet'}
            </h2>
            <p className="text-sm text-gray-600 max-w-md mx-auto leading-relaxed">
              {debouncedSearch || selectedCategory !== 'All'
                ? 'Try clearing your search or choosing another category to browse available automotive videos.'
                : 'Published car reviews, vehicle walkarounds, and buyer guides from the MANIFOLD editorial desk will appear here.'}
            </p>
            {(debouncedSearch || selectedCategory !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  setSearchInput('');
                }}
                className="px-4 py-2.5 bg-[#071A2B] text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                Show All Videos
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {videos.map((video) => {
                const dateLabel = formatPublishedDate(video.published_at || video.created_at);
                return (
                  <a
                    key={video.id}
                    href={`/video-blog/${encodeURIComponent(video.slug)}`}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(`/video-blog/${encodeURIComponent(video.slug)}`);
                    }}
                    className="group bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm hover:shadow-lg hover:border-[#071A2B] transition-all duration-200 flex flex-col cursor-pointer"
                  >
                    <div className="relative aspect-video w-full bg-[#071A2B] overflow-hidden shrink-0">
                      {video.thumbnail_url ? (
                        <img
                          src={video.thumbnail_url}
                          alt={video.title}
                          width={640}
                          height={360}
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
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />

                      <span className="absolute top-3 left-3 bg-[#EF233C] text-white text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded shadow">
                        {video.category}
                      </span>

                      {video.duration && (
                        <span className="absolute bottom-3 right-3 bg-black/80 text-white text-xs font-semibold px-2 py-0.5 rounded tabular-nums">
                          {video.duration}
                        </span>
                      )}

                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="w-12 h-12 rounded-full bg-[#EF233C]/95 group-hover:bg-[#EF233C] text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                          <Play className="w-5 h-5 fill-current ml-0.5" />
                        </div>
                      </div>
                    </div>

                    <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                      <div className="space-y-2">
                        <h2 className="text-base font-bold text-[#071A2B] group-hover:text-[#EF233C] transition-colors leading-snug line-clamp-2">
                          {video.title}
                        </h2>
                        <p className="text-xs sm:text-sm text-gray-600 leading-relaxed line-clamp-3">
                          {video.description}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-gray-100 flex items-center justify-between text-xs">
                        <span className="text-gray-500 inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-gray-400" />
                          <span>{dateLabel || 'Published'}</span>
                        </span>
                        <span className="text-[#EF233C] font-bold inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                          <span>Watch Video</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                  </a>
                );
              })}
            </div>

            {hasMore && (
              <div className="mt-10 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-[#071A2B] hover:bg-[#0B2239] disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow transition-colors cursor-pointer"
                >
                  {loadingMore ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Loading More...</span>
                    </>
                  ) : (
                    <span>Load More Videos</span>
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
