import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  CheckCircle,
  Play,
  Heart,
  Share2,
  Phone,
  PhoneCall,
  MessageCircle,
  Sparkles,
  FileCheck,
  ArrowLeft,
  Video,
  Image as ImageIcon,
  CarFront,
  ExternalLink,
  Loader2,
  AlertCircle,
  Lock,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  X,
} from 'lucide-react';
import { Car } from '../types';
import { FORMAT_CURRENCY, FORMAT_NUMBER } from '../utils/formatters';
import { VideoCarCard } from '../components/VideoCarCard';
import { PriceIntelligenceCard } from '../components/ai/PriceIntelligenceCard';
import { BargainWithAiModal } from '../components/BargainWithAiModal';
import {
  buyerEngagementService,
  BuyerEngagementApiError,
  RevealPhoneResponse,
  WhatsAppContactResponse,
} from '../services/buyerEngagementService';
import { getOrderedVehicleImages, resolveCarYouTubeVideoId } from '../utils/carMedia';
import { dealerService } from '../services/dealerService';
import { getDealerPermalinkSlug } from '../utils/dealerSlug';
import { WatermarkedVehicleImage } from '../components/WatermarkedVehicleImage';
import { getSupabaseConfig } from '../lib/supabase';
import { usePageSeo } from '../utils/seo';
import { buildVehicleDetailSeo } from '../utils/seoSchema';

interface CarDetailPageProps {
  car: Car;
  allCars: Car[];
  isFavorite: boolean;
  onToggleFavorite: (carId: string) => void;
  onInterested: (car: Car) => void;
  onPlayVideo: (car: Car) => void;
  onSelectCar: (car: Car) => void;
  onAskAi?: () => void;
  navigate: (route: string) => void;
}

export const CarDetailPage: React.FC<CarDetailPageProps> = ({
  car,
  allCars,
  isFavorite,
  onToggleFavorite,
  onInterested,
  onPlayVideo,
  onSelectCar,
  onAskAi,
  navigate,
}) => {
  const seoMetadata = React.useMemo(
    () => buildVehicleDetailSeo(car, getSupabaseConfig().url || null),
    [car]
  );
  usePageSeo(seoMetadata);

  const videoId = resolveCarYouTubeVideoId(car);
  const hasVideo = Boolean(videoId);
  const galleryImages = React.useMemo(() => getOrderedVehicleImages(car), [car]);
  const hasAnyPhoto = galleryImages.length > 0;

  type ActiveMediaState = { type: 'video' } | { type: 'photo'; index: number };

  const getDefaultMedia = (): ActiveMediaState => {
    if (hasVideo) return { type: 'video' };
    if (galleryImages.length > 0) return { type: 'photo', index: 0 };
    return { type: 'video' };
  };

  const isSold = String(car.status || '').trim().toUpperCase() === 'SOLD';

  const [activeMedia, setActiveMedia] = useState<ActiveMediaState>(getDefaultMedia);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [videoPlaybackFailed, setVideoPlaybackFailed] = useState(false);
  const [failedIndices, setFailedIndices] = useState<Set<number>>(() => new Set());

  // Buyer Engagement Actions State
  const [phoneRevealLoading, setPhoneRevealLoading] = useState(false);
  const [phoneRevealResult, setPhoneRevealResult] = useState<RevealPhoneResponse | null>(null);
  const [phoneRevealError, setPhoneRevealError] = useState<string | null>(null);

  const [whatsappLoading, setWhatsappLoading] = useState(false);
  const [whatsappResult, setWhatsappResult] = useState<WhatsAppContactResponse | null>(null);
  const [whatsappError, setWhatsappError] = useState<string | null>(null);

  const [bargainModalOpen, setBargainModalOpen] = useState(false);

  useEffect(() => {
    setActiveMedia(getDefaultMedia());
    setLightboxIndex(null);
    setVideoPlaybackFailed(false);
    setFailedIndices(new Set());
    setPhoneRevealResult(null);
    setPhoneRevealError(null);
    setWhatsappResult(null);
    setWhatsappError(null);
    setBargainModalOpen(false);
  }, [car.id]);

  useEffect(() => {
    if (lightboxIndex === null || galleryImages.length === 0) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIndex(null);
      } else if (e.key === 'ArrowLeft' && galleryImages.length > 1) {
        e.preventDefault();
        setLightboxIndex((prev) =>
          prev === null ? 0 : (prev - 1 + galleryImages.length) % galleryImages.length
        );
      } else if (e.key === 'ArrowRight' && galleryImages.length > 1) {
        e.preventDefault();
        setLightboxIndex((prev) => (prev === null ? 0 : (prev + 1) % galleryImages.length));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxIndex, galleryImages.length]);

  const activePhotoIndex =
    activeMedia.type === 'photo'
      ? Math.min(Math.max(0, activeMedia.index), Math.max(0, galleryImages.length - 1))
      : 0;
  const activePhotoUrl = galleryImages[activePhotoIndex] || '';

  const stepActivePhoto = (delta: number) => {
    if (galleryImages.length === 0) return;
    const baseIndex = activeMedia.type === 'photo' ? activeMedia.index : 0;
    const nextIndex = (baseIndex + delta + galleryImages.length) % galleryImages.length;
    setActiveMedia({ type: 'photo', index: nextIndex });
  };

  const stepLightboxPhoto = (delta: number) => {
    if (galleryImages.length === 0 || lightboxIndex === null) return;
    setLightboxIndex((lightboxIndex + delta + galleryImages.length) % galleryImages.length);
  };

  const handleRevealPhone = async () => {
    if (isSold || phoneRevealLoading) return;
    setPhoneRevealLoading(true);
    setPhoneRevealError(null);
    try {
const result = await buyerEngagementService.revealDealerPhone(
  car.id,
  car.dealer.name
);
      setPhoneRevealResult(result);
    } catch (err: any) {
      setPhoneRevealError(
        err instanceof BuyerEngagementApiError
          ? err.message
          : err?.message || 'Unable to reveal dealership phone number right now.'
      );
    } finally {
      setPhoneRevealLoading(false);
    }
  };

  const handleWhatsAppContact = async () => {
    if (isSold || whatsappLoading) return;
    setWhatsappLoading(true);
    setWhatsappError(null);
    try {
      const listingUrl = typeof window !== 'undefined' ? window.location.href : undefined;
      const result = await buyerEngagementService.requestDealerWhatsApp(
        car.slug || car.id,
        listingUrl
      );
      setWhatsappResult(result);
      if (result.available && result.whatsappUrl && typeof document !== 'undefined') {
        const link = document.createElement('a');
        link.href = result.whatsappUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    } catch (err: any) {
      setWhatsappError(
        err instanceof BuyerEngagementApiError
          ? err.message
          : err?.message || 'Unable to open WhatsApp chat right now.'
      );
    } finally {
      setWhatsappLoading(false);
    }
  };

  const [dealerPermalinkSlug, setDealerPermalinkSlug] = useState<string>(() =>
    getDealerPermalinkSlug(
      { id: car.dealer.id, name: car.dealer.name },
      dealerService.getPublicDealersSync()
    )
  );

  useEffect(() => {
    let mounted = true;
    const syncList = dealerService.getPublicDealersSync();
    if (syncList.length > 0) {
      setDealerPermalinkSlug(
        getDealerPermalinkSlug({ id: car.dealer.id, name: car.dealer.name }, syncList)
      );
    } else {
      dealerService
        .getPublicDealers()
        .then((list) => {
          if (mounted) {
            setDealerPermalinkSlug(
              getDealerPermalinkSlug({ id: car.dealer.id, name: car.dealer.name }, list)
            );
          }
        })
        .catch(() => {});
    }
    return () => {
      mounted = false;
    };
  }, [car.dealer.id, car.dealer.name]);

  const handleShare = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2500);
    }
  };

  const similarCars = allCars
    .filter((c) => c.id !== car.id && (c.body_type === car.body_type || c.make === car.make))
    .slice(0, 3);

  const specsList = [
    { label: 'Year', value: car.year.toString() },
    { label: 'Make', value: car.make },
    { label: 'Model', value: car.model },
    { label: 'Trim', value: car.trim },
    { label: 'Body Type', value: car.body_type },
    { label: 'Condition', value: car.condition },
    { label: 'Mileage', value: `${FORMAT_NUMBER(car.mileage)} km` },
    { label: 'Transmission', value: car.transmission },
    { label: 'Fuel Type', value: car.fuel_type },
    { label: 'Drive Type', value: car.drive_type },
    { label: 'Engine', value: car.engine },
    { label: 'Exterior Color', value: car.exterior_color },
    { label: 'Interior Color', value: car.interior_color },
    { label: 'Seats', value: `${car.seats} Seats` },
    { label: 'Doors', value: `${car.doors} Doors` },
    { label: 'Location', value: car.location },
  ].filter((item) => Boolean(item.value && String(item.value).trim()));

  return (
    <div className="min-h-screen bg-[#F7F8FA] pt-24 pb-24 md:pb-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Breadcrumb Navigation */}
        <div className="flex items-center gap-2 text-xs text-gray-500 mb-3 overflow-x-auto whitespace-nowrap pb-1">
          <button onClick={() => navigate('/')} className="hover:text-gray-900 shrink-0 cursor-pointer">
            Home
          </button>
          <span className="shrink-0">/</span>
          <button onClick={() => navigate('/cars')} className="hover:text-gray-900 shrink-0 cursor-pointer">
            Cars
          </button>
          {car.body_type && (
            <>
              <span className="shrink-0">/</span>
              <button
                onClick={() => navigate(`/cars?type=${encodeURIComponent(car.body_type)}`)}
                className="hover:text-gray-900 shrink-0 cursor-pointer"
              >
                {car.body_type}
              </button>
            </>
          )}
          <span className="shrink-0">/</span>
          <button
            onClick={() => navigate(`/cars?make=${encodeURIComponent(car.make)}`)}
            className="hover:text-gray-900 shrink-0 cursor-pointer"
          >
            {car.make}
          </button>
          <span className="shrink-0">/</span>
          <span className="text-gray-900 font-medium truncate max-w-[200px] sm:max-w-xs">
            {car.title}
          </span>
        </div>

        {/* Back Link */}
        <button
          type="button"
          onClick={() => navigate('/cars')}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-[#EF233C] mb-5 transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to All Vehicles</span>
        </button>

        {/* Top Title & Price Block */}
        <div className="bg-white rounded-xl p-4 sm:p-6 border border-gray-200 shadow-sm mb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              {isSold && (
                <span className="inline-flex items-center gap-1 bg-[#EF233C] text-white text-xs font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded">
                  SOLD
                </span>
              )}
              <span className="text-xs font-bold uppercase tracking-wider text-[#EF233C]">
                {car.condition}
              </span>
              <span className="text-gray-300">·</span>
              <span className="text-xs font-bold text-[#071A2B] tabular-nums">{car.year}</span>
              {car.trim && (
                <>
                  <span className="text-gray-300">·</span>
                  <span className="text-xs font-semibold text-gray-600">{car.trim}</span>
                </>
              )}
              <span className="text-gray-300">·</span>
              <span className="text-xs font-medium text-gray-500">{car.location}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#071A2B] tracking-tight font-display break-words">
              {car.title}
            </h1>

            <div className="flex items-center gap-2 text-xs text-gray-500 mt-2 font-medium flex-wrap">
              <span>{car.transmission}</span>
              <span className="text-gray-300">·</span>
              <span>{car.fuel_type}</span>
              <span className="text-gray-300">·</span>
              <span className="tabular-nums">{FORMAT_NUMBER(car.mileage)} km</span>
              <span className="text-gray-300">·</span>
              <span>{car.drive_type}</span>
            </div>
          </div>

          <div className="flex flex-col md:items-end pt-3 md:pt-0 border-t md:border-t-0 border-gray-100">
            <div className="flex items-center gap-2.5 flex-wrap md:justify-end">
              {isSold && (
                <span className="bg-red-50 text-[#EF233C] border border-red-200 text-xs font-extrabold uppercase tracking-wider px-2.5 py-1 rounded">
                  Vehicle Sold
                </span>
              )}
              <span className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#071A2B] tabular-nums font-display whitespace-nowrap">
                {FORMAT_CURRENCY(car.price)}
              </span>
            </div>
            {car.original_price && (
              <span className="text-xs text-gray-400 line-through tabular-nums mt-0.5 whitespace-nowrap">
                Was {FORMAT_CURRENCY(car.original_price)}
              </span>
            )}
            <div className="flex items-center gap-2 mt-3">
              <button
                type="button"
                onClick={() => onToggleFavorite(car.id)}
                className={`h-10 sm:h-9 px-3.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap cursor-pointer ${
                  isFavorite
                    ? 'bg-red-50 text-[#EF233C] border-red-200'
                    : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current' : ''}`} />
                <span>{isFavorite ? 'Saved' : 'Save'}</span>
              </button>

              <button
                type="button"
                onClick={handleShare}
                className="h-10 sm:h-9 px-3.5 rounded-lg border bg-gray-50 hover:bg-gray-100 text-gray-600 border-gray-200 text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{copiedShare ? 'Link Copied!' : 'Share'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* SIGNATURE MANIFOLD MEDIA HIERARCHY:
            1. PRIMARY VIDEO FIRST (16:9 dominant embed/player)
            2. UP TO 8 GALLERY IMAGES SECOND WITH THUMBNAIL STRIP & LIGHTBOX
        */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-10">
          {/* Main Media Viewer (Col 8) */}
          <div className="lg:col-span-8 bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm flex flex-col">
            <div className="relative aspect-video w-full bg-[#071A2B]">
              {activeMedia.type === 'video' ? (
                hasVideo && !videoPlaybackFailed ? (
                  <iframe
                    src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=0&rel=0`}
                    title={car.video.video_title || car.title}
                    className="w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    onError={() => setVideoPlaybackFailed(true)}
                  />
                ) : (
                  <div className="w-full h-full relative flex flex-col items-center justify-center text-white p-6 text-center">
                    {hasAnyPhoto && (
                      <WatermarkedVehicleImage
                        src={galleryImages[0]}
                        alt={car.title}
                        className="absolute inset-0 w-full h-full opacity-25"
                        imgClassName="w-full h-full object-cover"
                        watermarkSize="lg"
                      />
                    )}
                    <div className="relative z-10 max-w-md space-y-2.5 bg-[#071A2B]/85 backdrop-blur-sm p-5 rounded-2xl border border-white/15">
                      <Video className="w-7 h-7 text-[#EF233C] mx-auto" />
                      <p className="text-sm font-bold text-white">
                        {videoPlaybackFailed ? 'Video playback unavailable' : 'Video loading...'}
                      </p>
                      <p className="text-xs text-gray-300 leading-relaxed">
                        {videoPlaybackFailed
                          ? 'The embedded video could not load in this view. You can inspect vehicle photos or request a fresh walkaround via Concierge.'
                          : 'A walkaround video has not been attached to this listing yet. Browse all available photos and full specifications below.'}
                      </p>
                      {hasAnyPhoto && (
                        <button
                          type="button"
                          onClick={() => setActiveMedia({ type: 'photo', index: 0 })}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold uppercase tracking-wider rounded-lg transition cursor-pointer"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>View Vehicle Photos ({galleryImages.length})</span>
                        </button>
                      )}
                    </div>
                  </div>
                )
              ) : activePhotoUrl && !failedIndices.has(activePhotoIndex) ? (
                <>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setLightboxIndex(activePhotoIndex)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setLightboxIndex(activePhotoIndex);
                      }
                    }}
                    className="w-full h-full cursor-zoom-in relative group"
                    aria-label={`Open full-size photo ${activePhotoIndex + 1} of ${galleryImages.length}`}
                  >
                    <WatermarkedVehicleImage
                      src={activePhotoUrl}
                      alt={`${car.year} ${car.make} ${car.model} photo ${activePhotoIndex + 1}`}
                      width={1200}
                      height={675}
                      loading="eager"
                      fetchPriority="high"
                      className="w-full h-full"
                      imgClassName="w-full h-full object-cover"
                      watermarkSize="lg"
                      onError={() =>
                        setFailedIndices((prev) => {
                          const next = new Set(prev);
                          next.add(activePhotoIndex);
                          return next;
                        })
                      }
                    />
                  </div>

                  {galleryImages.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          stepActivePhoto(-1);
                        }}
                        aria-label="Previous vehicle photo"
                        className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center shadow-lg transition cursor-pointer z-10"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          stepActivePhoto(1);
                        }}
                        aria-label="Next vehicle photo"
                        className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center shadow-lg transition cursor-pointer z-10"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    </>
                  )}

                  <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2">
                    <span className="bg-[#071A2B]/85 text-white text-[11px] font-bold px-2.5 py-1 rounded-md tabular-nums">
                      {activePhotoIndex + 1} / {galleryImages.length}
                      {activePhotoIndex === 0 ? ' · Primary' : ''}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxIndex(activePhotoIndex);
                    }}
                    className="absolute bottom-3 right-3 z-10 bg-black/70 hover:bg-black/90 text-white text-[11px] font-bold px-2.5 py-1 rounded-md inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Enlarge</span>
                  </button>
                </>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-gray-300 p-6 text-center">
                  <CarFront className="w-10 h-10 text-gray-400 mb-2" />
                  <span className="text-xs font-semibold">Vehicle preview photo unavailable</span>
                </div>
              )}
            </div>

            {/* Media Controls Bar */}
            <div className="p-3 bg-gray-50 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-0.5">
                <button
                  type="button"
                  onClick={() => setActiveMedia({ type: 'video' })}
                  className={`h-10 flex items-center gap-2 px-3.5 rounded-lg text-xs font-bold uppercase tracking-wider transition cursor-pointer whitespace-nowrap shrink-0 ${
                    activeMedia.type === 'video'
                      ? 'bg-[#EF233C] text-white shadow'
                      : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  {hasVideo ? (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Video Review ({car.video.video_duration || '12:00'})</span>
                    </>
                  ) : (
                    <>
                      <Video className="w-3.5 h-3.5" />
                      <span>Video loading...</span>
                    </>
                  )}
                </button>

                {hasAnyPhoto && (
                  <button
                    type="button"
                    onClick={() => setActiveMedia({ type: 'photo', index: activeMedia.type === 'photo' ? activePhotoIndex : 0 })}
                    className={`h-10 flex items-center gap-2 px-3.5 rounded-lg text-xs font-bold uppercase tracking-wider transition cursor-pointer whitespace-nowrap shrink-0 ${
                      activeMedia.type === 'photo'
                        ? 'bg-[#071A2B] text-white shadow'
                        : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span className="tabular-nums">
                      Photos ({galleryImages.length})
                    </span>
                  </button>
                )}
              </div>

              {activeMedia.type === 'photo' && activePhotoUrl && !failedIndices.has(activePhotoIndex) && (
                <button
                  type="button"
                  onClick={() => setLightboxIndex(activePhotoIndex)}
                  className="text-xs font-bold text-[#071A2B] hover:text-[#EF233C] flex items-center gap-1.5 cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Enlarge Full Resolution</span>
                </button>
              )}
            </div>

            {/* Thumbnail Gallery Strip (1..8 Photos) */}
            {hasAnyPhoto && (
              <div className="p-3 bg-white border-t border-gray-100 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {galleryImages.map((imgUrl, idx) => {
                  const isActive = activeMedia.type === 'photo' && activePhotoIndex === idx;
                  return (
                    <button
                      key={`${imgUrl}-${idx}`}
                      type="button"
                      onClick={() => setActiveMedia({ type: 'photo', index: idx })}
                      className={`relative aspect-video rounded-lg overflow-hidden border transition group bg-gray-100 text-left cursor-pointer ${
                        isActive
                          ? 'border-[#EF233C] ring-2 ring-[#EF233C]/40 shadow-sm'
                          : 'border-gray-200 hover:border-[#071A2B]'
                      }`}
                    >
                      <WatermarkedVehicleImage
                        src={imgUrl}
                        alt={`${car.title} photo ${idx + 1}`}
                        className="w-full h-full"
                        imgClassName="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        watermarkSize="sm"
                      />
                      <span
                        className={`absolute bottom-1.5 left-1.5 text-white text-[9px] font-bold px-1.5 py-0.5 rounded pointer-events-none tabular-nums ${
                          idx === 0 ? 'bg-[#EF233C]/90' : 'bg-[#071A2B]/85'
                        }`}
                      >
                        {idx === 0 ? 'Primary · #1' : `Photo ${idx + 1}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Concierge Action Box & Verification (Col 4 — 2-col side-by-side on tablet md) */}
          <div className="lg:col-span-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-5 items-start">
            {/* MANIFOLD Verification Badge Card */}
            <div className="bg-white rounded-xl p-5 border border-emerald-200 shadow-sm space-y-3 h-full">
              <div className="flex items-center gap-2 pb-2 border-b border-gray-100">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                <span className="font-extrabold text-xs uppercase tracking-wider text-[#071A2B]">
                  MANIFOLD VERIFIED VEHICLE
                </span>
              </div>

              <p className="text-xs text-gray-500 leading-relaxed">
                This vehicle has been physically inspected by our automotive audit team. Verified
                information:
              </p>

              <ul className="space-y-2 text-xs text-gray-700">
                <li className="flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Dealer partner vetted & registered</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Vehicle physically inspected on lot</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {hasVideo
                      ? 'Full video walkaround recorded'
                      : 'Video walkaround upload pending'}
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Price confirmed & customs documents audited</span>
                </li>
              </ul>

              <div className="pt-2 text-[11px] text-gray-400 border-t border-gray-100 flex items-center justify-between">
                <span>Verified: {car.verification.verified_date}</span>
                <span className="font-semibold text-emerald-700 tabular-nums">
                  Audit Score: {car.verification.inspection_score}/100
                </span>
              </div>
            </div>

            {/* Direct Dealer Contact & AI Bargaining Card */}
            <div className="bg-[#071A2B] text-white rounded-xl p-5 sm:p-6 shadow-xl space-y-4 h-full">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#EF233C]">
                    BUYER ACTIONS
                  </span>
                  {isSold && (
                    <span className="inline-flex items-center gap-1 bg-[#EF233C] text-white text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded">
                      <Lock className="w-3 h-3" />
                      <span>SOLD</span>
                    </span>
                  )}
                </div>
                <h3 className="text-lg font-bold font-display text-white">
                  {isSold ? 'This Vehicle Has Been Sold' : 'Connect Directly or Negotiate'}
                </h3>
                <p className="text-xs text-gray-300 leading-relaxed">
                  Listed by{' '}
                  <button
                    type="button"
                    onClick={() => navigate(`/dealers/${dealerPermalinkSlug}`)}
                    className="inline-flex items-center gap-1 font-bold text-white underline decoration-[#EF233C]/70 hover:text-[#EF233C] transition cursor-pointer whitespace-normal text-left"
                  >
                    <span>{car.dealer.name}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </button>
                  . Reveal the dealer phone number, message on WhatsApp, or start an AI price
                  negotiation directly on MANIFOLD.
                </p>
              </div>

              {isSold && (
                <div className="p-3 rounded-lg bg-red-500/15 border border-red-400/30 text-xs text-red-100 leading-relaxed">
                  This listing is marked <strong>SOLD</strong>. Phone reveal, WhatsApp contact,
                  offers, and enquiries are disabled.
                </div>
              )}

              {/* THREE PRIMARY BUYER ENGAGEMENT ACTIONS */}
              <div className="pt-1 space-y-2.5">
                {/* ACTION 1: REVEAL PHONE NUMBER */}
                <button
                  type="button"
                  disabled={isSold || phoneRevealLoading}
                  onClick={handleRevealPhone}
                  className="w-full min-h-[44px] px-4 py-2.5 bg-[#EF233C] hover:bg-[#d91b32] disabled:bg-white/10 disabled:text-gray-400 disabled:cursor-not-allowed text-white text-xs font-bold uppercase tracking-wider rounded-lg shadow transition flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  {phoneRevealLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>Revealing Number...</span>
                    </>
                  ) : (
                    <>
                      <Phone className="w-4 h-4 shrink-0" />
                      <span>{isSold ? 'Phone Unavailable (Sold)' : 'Reveal Phone Number'}</span>
                    </>
                  )}
                </button>

                {phoneRevealResult && (
                  <div
                    className={`p-3 rounded-lg border text-xs space-y-2 ${
                      phoneRevealResult.available
                        ? 'bg-white/10 border-white/20 text-white'
                        : 'bg-amber-500/15 border-amber-400/30 text-amber-100'
                    }`}
                  >
                    {phoneRevealResult.available && phoneRevealResult.phoneDisplay ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-gray-300 truncate">
                            {phoneRevealResult.dealerName}
                          </span>
                          <span className="font-extrabold text-sm tabular-nums text-white whitespace-nowrap">
                            {phoneRevealResult.phoneDisplay}
                          </span>
                        </div>
                        {phoneRevealResult.telHref && (
                          <a
                            href={phoneRevealResult.telHref}
                            className="w-full min-h-[44px] px-3 py-2 bg-white text-[#071A2B] hover:bg-gray-100 text-xs font-extrabold uppercase tracking-wider rounded-lg transition flex items-center justify-center gap-2"
                          >
                            <PhoneCall className="w-4 h-4 text-[#EF233C]" />
                            <span>Call {phoneRevealResult.phoneDisplay}</span>
                          </a>
                        )}
                      </>
                    ) : (
                      <p className="leading-relaxed">{phoneRevealResult.reason}</p>
                    )}
                  </div>
                )}

                {phoneRevealError && (
                  <div className="p-3 rounded-lg bg-red-500/15 border border-red-400/30 text-xs text-red-100 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-[#EF233C] shrink-0 mt-0.5" />
                    <span>{phoneRevealError}</span>
                  </div>
                )}

                {/* ACTION 2: CHAT ON WHATSAPP */}
                <button
                  type="button"
                  disabled={isSold || whatsappLoading}
                  onClick={handleWhatsAppContact}
                  className="w-full min-h-[44px] px-4 py-2.5 bg-[#047857] hover:bg-[#065F46] disabled:bg-white/10 disabled:text-gray-400 disabled:cursor-not-allowed text-white text-xs font-bold uppercase tracking-wider rounded-lg shadow transition flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  {whatsappLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>Preparing WhatsApp...</span>
                    </>
                  ) : (
                    <>
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>Chat on WhatsApp</span>
                    </>
                  )}
                </button>

                {whatsappResult && (
                  <div
                    className={`p-3 rounded-lg border text-xs space-y-2 ${
                      whatsappResult.available
                        ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-50'
                        : 'bg-amber-500/15 border-amber-400/30 text-amber-100'
                    }`}
                  >
                    {whatsappResult.available && whatsappResult.whatsappUrl ? (
                      <a
                        href={whatsappResult.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full min-h-[40px] px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition flex items-center justify-center gap-2"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open WhatsApp Chat ({whatsappResult.dealerName})</span>
                      </a>
                    ) : (
                      <p className="leading-relaxed">{whatsappResult.reason}</p>
                    )}
                  </div>
                )}

                {whatsappError && (
                  <div className="p-3 rounded-lg bg-red-500/15 border border-red-400/30 text-xs text-red-100 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-[#EF233C] shrink-0 mt-0.5" />
                    <span>{whatsappError}</span>
                  </div>
                )}

                {/* ACTION 3: BARGAIN WITH AI */}
                <button
                  type="button"
                  disabled={isSold}
                  onClick={() => setBargainModalOpen(true)}
                  className="w-full min-h-[44px] px-4 py-2.5 bg-white/12 hover:bg-white/20 disabled:bg-white/5 disabled:text-gray-500 disabled:cursor-not-allowed text-white text-xs font-bold uppercase tracking-wider rounded-lg border border-white/25 transition flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 shrink-0 text-amber-300" />
                  <span>Bargain with AI</span>
                </button>
              </div>

              {/* Secondary Concierge Inspection / Research Option */}
              <div className="pt-3 border-t border-white/10 space-y-2">
                <button
                  type="button"
                  disabled={isSold}
                  onClick={() => onInterested(car)}
                  className="w-full min-h-[40px] px-3 py-2 bg-white/5 hover:bg-white/15 disabled:opacity-40 disabled:cursor-not-allowed text-gray-200 text-xs font-semibold rounded-lg border border-white/10 transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                  <span>Request Concierge Inspection</span>
                </button>

                {onAskAi && (
                  <button
                    type="button"
                    onClick={onAskAi}
                    className="w-full text-[11px] font-semibold text-gray-300 hover:text-white transition text-center py-1 cursor-pointer"
                  >
                    Ask general AI vehicle advisor →
                  </button>
                )}
              </div>

              <div className="pt-2 border-t border-white/10 text-[11px] text-gray-300 space-y-1">
                <div className="flex items-center gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Direct owning-dealer contact &amp; tracked offers</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Escrow &amp; custody inspection options available</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Vehicle Specifications Grid */}
        <div className="bg-white rounded-xl border border-gray-200 p-4 sm:p-6 shadow-sm mb-8 sm:mb-10">
          <div className="flex items-center gap-2 pb-4 mb-5 border-b border-gray-200">
            <FileCheck className="w-5 h-5 text-[#EF233C]" />
            <h2 className="text-base font-extrabold uppercase tracking-wider text-[#071A2B]">
              Vehicle Specifications
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            {specsList.map((item, idx) => (
              <div key={idx} className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                <span className="text-[10px] font-bold uppercase text-gray-500 block">
                  {item.label}
                </span>
                <span className="text-xs sm:text-sm font-semibold text-[#071A2B] mt-0.5 block break-words">
                  {item.value}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Description & Features */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-12">
          {/* Description */}
          <div className="lg:col-span-7 bg-white rounded-xl border border-gray-200 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-extrabold uppercase tracking-wider text-[#071A2B]">
              MANIFOLD Overview
            </h3>
            <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-line">
              {car.description}
            </p>
          </div>

          {/* Key Features */}
          <div className="lg:col-span-5 bg-white rounded-xl border border-gray-200 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-extrabold uppercase tracking-wider text-[#071A2B]">
              Installed Equipment & Features
            </h3>
            <ul className="space-y-2">
              {car.features.map((feat, idx) => (
                <li key={idx} className="flex items-start gap-2 text-xs text-gray-700">
                  <CheckCircle className="w-4 h-4 text-[#EF233C] shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Fair Market Price Intelligence Benchmark */}
        <div className="mb-12">
          <PriceIntelligenceCard
            mode="buyer"
            carId={car.id}
            make={car.make}
            model={car.model}
            year={car.year}
            trim={car.trim}
            condition={car.condition}
            mileage={car.mileage}
            location={car.location}
            askingPrice={car.price}
          />
        </div>

        {/* Similar Vehicles */}
        {similarCars.length > 0 && (
          <div className="space-y-6 pt-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#EF233C]">
                  Recommendations
                </span>
                <h3 className="text-xl sm:text-2xl font-bold font-display text-[#071A2B] uppercase">
                  Similar Verified Cars
                </h3>
              </div>
              <button
                onClick={() => navigate('/cars')}
                className="text-xs font-bold text-[#071A2B] hover:text-[#EF233C] uppercase tracking-wider"
              >
                View all →
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {similarCars.map((simCar) => (
                <VideoCarCard
                  key={simCar.id}
                  car={simCar}
                  isFavorite={false}
                  onToggleFavorite={onToggleFavorite}
                  onSelectCar={onSelectCar}
                  onPlayVideo={onPlayVideo}
                  onInterested={onInterested}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Sticky Mobile Bottom CTA Bar (compact <= 64px) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-gray-200 px-3 py-2 flex items-center justify-between gap-2 shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {isSold ? (
              <span className="bg-[#EF233C] text-white text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded">
                SOLD
              </span>
            ) : (
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 truncate">
                {car.condition}
              </span>
            )}
          </div>
          <span className="text-sm font-black text-[#071A2B] tabular-nums font-display truncate block">
            {FORMAT_CURRENCY(car.price)}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isSold || phoneRevealLoading}
            onClick={handleRevealPhone}
            className="min-h-[40px] px-2.5 bg-[#EF233C] hover:bg-[#d91b32] disabled:bg-gray-200 disabled:text-gray-400 text-white text-[11px] font-bold uppercase rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>{isSold ? 'Sold' : 'Phone'}</span>
          </button>
          <button
            type="button"
            disabled={isSold || whatsappLoading}
            onClick={handleWhatsAppContact}
            className="min-h-[40px] px-2.5 bg-[#047857] hover:bg-[#065F46] disabled:bg-gray-200 disabled:text-gray-400 text-white text-[11px] font-bold uppercase rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>WhatsApp</span>
          </button>
          <button
            type="button"
            disabled={isSold}
            onClick={() => setBargainModalOpen(true)}
            className="min-h-[40px] px-2.5 bg-[#071A2B] hover:bg-[#0B2239] disabled:bg-gray-200 disabled:text-gray-400 text-white text-[11px] font-bold uppercase rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>Bargain</span>
          </button>
        </div>
      </div>

      {/* Bargain With AI Modal */}
      <BargainWithAiModal
        isOpen={bargainModalOpen}
        car={car}
        onClose={() => setBargainModalOpen(false)}
      />

      {/* Interactive Lightbox Modal for Gallery Images (1..8) */}
      {lightboxIndex !== null && galleryImages[lightboxIndex] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${car.title} Photo ${lightboxIndex + 1} of ${galleryImages.length}`}
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative max-w-5xl w-full max-h-[92vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="bg-[#EF233C] text-white text-[11px] font-extrabold px-2.5 py-1 rounded tabular-nums shrink-0">
                  Photo {lightboxIndex + 1} of {galleryImages.length}
                </span>
                <p className="text-white text-xs font-semibold truncate">
                  {car.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                className="text-white hover:text-gray-200 text-xs font-bold uppercase tracking-wider py-2 px-3.5 bg-white/15 hover:bg-white/25 rounded-lg cursor-pointer shrink-0 inline-flex items-center gap-1.5"
              >
                <X className="w-4 h-4" />
                <span>Close</span>
              </button>
            </div>

            <div className="relative w-full flex items-center justify-center">
              {galleryImages.length > 1 && (
                <button
                  type="button"
                  onClick={() => stepLightboxPhoto(-1)}
                  aria-label="Previous photo"
                  className="absolute left-2 sm:left-4 z-10 w-11 h-11 rounded-full bg-black/70 hover:bg-black/90 text-white border border-white/20 flex items-center justify-center shadow-xl cursor-pointer"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
              )}

              <WatermarkedVehicleImage
                src={galleryImages[lightboxIndex]}
                alt={`${car.title} - Photo ${lightboxIndex + 1}`}
                className="max-w-full max-h-[76vh] rounded-lg shadow-2xl border border-white/15 bg-black"
                imgClassName="max-w-full max-h-[76vh] object-contain"
                watermarkSize="lg"
                loading="eager"
              />

              {galleryImages.length > 1 && (
                <button
                  type="button"
                  onClick={() => stepLightboxPhoto(1)}
                  aria-label="Next photo"
                  className="absolute right-2 sm:right-4 z-10 w-11 h-11 rounded-full bg-black/70 hover:bg-black/90 text-white border border-white/20 flex items-center justify-center shadow-xl cursor-pointer"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              )}
            </div>

            {galleryImages.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1 px-2">
                {galleryImages.map((thumbUrl, idx) => (
                  <button
                    key={`lb-${thumbUrl}-${idx}`}
                    type="button"
                    onClick={() => setLightboxIndex(idx)}
                    className={`w-16 h-11 rounded-md overflow-hidden border transition shrink-0 cursor-pointer ${
                      idx === lightboxIndex
                        ? 'border-[#EF233C] ring-2 ring-[#EF233C]'
                        : 'border-white/25 opacity-60 hover:opacity-100'
                    }`}
                    aria-label={`View photo ${idx + 1}`}
                  >
                    <img
                      src={thumbUrl}
                      alt={`${car.title} thumbnail ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
