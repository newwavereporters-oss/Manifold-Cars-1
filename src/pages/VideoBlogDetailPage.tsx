import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CarFront,
  ChevronRight,
  Clock,
  Loader2,
  Play,
  Share2,
  User,
  Video,
  Check,
} from 'lucide-react';
import { videoBlogService, type VideoBlogPost } from '../services/videoBlogService';
import { parseVideoBlogUrl } from '../utils/videoBlog';
import { usePageSeo } from '../utils/seo';
import { buildVideoBlogDetailSeo, getStaticRouteSeo } from '../utils/seoSchema';

interface VideoBlogDetailPageProps {
  slug: string;
  navigate: (route: string) => void;
}

function formatDate(rawDate: string | null): string {
  if (!rawDate) return '';
  const ts = Date.parse(rawDate);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleDateString('en-NG', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export const VideoBlogDetailPage: React.FC<VideoBlogDetailPageProps> = ({ slug, navigate }) => {
  const [video, setVideo] = useState<VideoBlogPost | null>(null);
  const [relatedVideos, setRelatedVideos] = useState<VideoBlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

    videoBlogService
      .getPublishedVideoBySlug(slug, controller.signal)
      .then((res) => {
        setVideo(res.video);
        setRelatedVideos(res.relatedVideos);
        setLoading(false);
      })
      .catch((err: any) => {
        if (err?.name === 'AbortError') return;
        setErrorMsg(err?.message || 'Unable to load video post.');
        setVideo(null);
        setLoading(false);
      });

    return () => controller.abort();
  }, [slug]);

  const seoMeta = React.useMemo(() => {
    if (video) {
      return buildVideoBlogDetailSeo(video);
    }
    if (!loading && !video) {
      return getStaticRouteSeo('/404');
    }
    return getStaticRouteSeo('/video-blog');
  }, [video, loading]);

  usePageSeo(seoMeta);

  const safeEmbed = React.useMemo(() => {
    if (!video) return null;
    const revalidated = parseVideoBlogUrl(video.video_url);
    return revalidated ? revalidated.embedUrl : null;
  }, [video]);

  const handleShare = async () => {
    const shareUrl = window.location.href;
    if (navigator.share && video) {
      try {
        await navigator.share({
          title: video.title,
          text: video.description,
          url: shareUrl,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] pt-32 pb-20 flex flex-col items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[#EF233C] mb-3" />
        <p className="text-xs uppercase tracking-widest font-bold text-gray-500">
          Loading Video...
        </p>
      </div>
    );
  }

  if (!video) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] pt-32 pb-20 px-4">
        <div className="max-w-lg mx-auto bg-white rounded-2xl border border-gray-200 p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-[#F7F8FA] flex items-center justify-center mx-auto">
            <Video className="w-6 h-6 text-[#EF233C]" />
          </div>
          <h1 className="text-xl font-bold text-[#071A2B]">
            {errorMsg ? 'Unable to Load Video' : 'Video Not Found'}
          </h1>
          <p className="text-sm text-gray-600 leading-relaxed">
            {errorMsg ||
              'This video post may have been unpublished, archived, or removed.'}
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate('/video-blog')}
              className="px-4 py-2.5 bg-[#071A2B] hover:bg-[#0B2239] text-white text-xs font-bold rounded-lg cursor-pointer"
            >
              Back to Video Blog
            </button>
            <button
              type="button"
              onClick={() => navigate('/cars')}
              className="px-4 py-2.5 border border-gray-300 bg-white hover:border-[#071A2B] text-[#071A2B] text-xs font-bold rounded-lg cursor-pointer"
            >
              Browse Cars
            </button>
          </div>
        </div>
      </div>
    );
  }

  const publishedDate = formatDate(video.published_at || video.created_at);

  return (
    <div className="min-h-screen bg-[#F7F8FA] pt-24 pb-20">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
          <button
            type="button"
            onClick={() => navigate('/car-marketplace')}
            className="hover:text-[#071A2B] cursor-pointer"
          >
            Home
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-gray-400" />
          <button
            type="button"
            onClick={() => navigate('/video-blog')}
            className="hover:text-[#071A2B] cursor-pointer"
          >
            Car Video Blog
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-gray-400" />
          <span className="text-[#071A2B] font-semibold line-clamp-1">{video.title}</span>
        </nav>

        {/* Main Video Article Card */}
        <article className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
          {/* Responsive 16:9 Safe Video Embed */}
          <div className="relative aspect-video w-full bg-[#071A2B]">
            {safeEmbed ? (
              <iframe
                src={safeEmbed}
                title={video.title}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-white p-6 text-center space-y-2">
                <Video className="w-10 h-10 text-[#EF233C]" />
                <p className="text-sm font-semibold">Video player unavailable for this source.</p>
              </div>
            )}
          </div>

          {/* Content & Metadata */}
          <div className="p-6 sm:p-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="inline-block bg-[#EF233C] text-white font-extrabold uppercase tracking-wider px-2.5 py-1 rounded">
                  {video.category}
                </span>
                {publishedDate && (
                  <span className="text-gray-500 inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-gray-400" />
                    <span>{publishedDate}</span>
                  </span>
                )}
                {video.duration && (
                  <span className="text-gray-500 inline-flex items-center gap-1.5 tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-gray-400" />
                    <span>{video.duration}</span>
                  </span>
                )}
                {video.presenter && (
                  <span className="text-gray-500 inline-flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-gray-400" />
                    <span>{video.presenter}</span>
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleShare()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 hover:border-[#071A2B] text-xs font-bold text-[#071A2B] transition-colors cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Link Copied</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share Video</span>
                  </>
                )}
              </button>
            </div>

            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#071A2B] tracking-tight font-display leading-snug">
              {video.title}
            </h1>

            <div className="text-sm sm:text-base text-gray-700 leading-[1.7] whitespace-pre-line">
              {video.description}
            </div>

            {/* Bottom Navigation & CTA */}
            <div className="pt-5 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => navigate('/video-blog')}
                className="inline-flex items-center gap-2 text-xs font-bold text-[#071A2B] hover:text-[#EF233C] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>All Video Blog Episodes</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/cars')}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold uppercase tracking-wider rounded-lg shadow transition-colors cursor-pointer"
              >
                <CarFront className="w-4 h-4" />
                <span>Explore Verified Vehicles</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </article>

        {/* Related Published Videos */}
        {relatedVideos.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-extrabold text-[#071A2B] font-display">
                More from Car Video Blog
              </h2>
              <button
                type="button"
                onClick={() => navigate('/video-blog')}
                className="text-xs font-bold text-[#EF233C] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>View All</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              {relatedVideos.map((rel) => (
                <a
                  key={rel.id}
                  href={`/video-blog/${encodeURIComponent(rel.slug)}`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/video-blog/${encodeURIComponent(rel.slug)}`);
                  }}
                  className="group bg-white rounded-xl border border-gray-200 overflow-hidden hover:border-[#071A2B] hover:shadow-md transition-all flex flex-col cursor-pointer"
                >
                  <div className="relative aspect-video bg-[#071A2B] overflow-hidden">
                    {rel.thumbnail_url && (
                      <img
                        src={rel.thumbnail_url}
                        alt={rel.title}
                        width={480}
                        height={270}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                      <div className="w-9 h-9 rounded-full bg-[#EF233C] text-white flex items-center justify-center shadow">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </div>
                    </div>
                  </div>
                  <div className="p-4 space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#EF233C]">
                      {rel.category}
                    </span>
                    <h3 className="text-sm font-bold text-[#071A2B] group-hover:text-[#EF233C] line-clamp-2 leading-snug">
                      {rel.title}
                    </h3>
                  </div>
                </a>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
