import React, { useState, useEffect } from 'react';
import {
  X,
  Video,
  Play,
  AlertCircle,
  Save,
  Loader2,
  Eye,
  Image as ImageIcon,
} from 'lucide-react';
import { Car } from '../../types';
import {
  parseVideoBlogUrl,
  validateVideoThumbnailUrl,
  VIDEO_BLOG_CATEGORIES,
  type VideoBlogStatus,
} from '../../utils/videoBlog';
import type { VideoBlogCreateInput, VideoBlogPost } from '../../services/videoBlogService';

interface MediaVideoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (videoData: VideoBlogCreateInput, existingId?: string) => Promise<void>;
  cars: Car[];
  initialVideo?: VideoBlogPost | null;
}

function toLocalDateInputValue(isoString?: string | null): string {
  if (!isoString) return '';
  const ts = Date.parse(isoString);
  if (Number.isNaN(ts)) return '';
  const dt = new Date(ts);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const MediaVideoModal: React.FC<MediaVideoModalProps> = ({
  isOpen,
  onClose,
  onSave,
  cars,
  initialVideo,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>('Car Review');
  const [videoUrl, setVideoUrl] = useState('');
  const [customThumbnailUrl, setCustomThumbnailUrl] = useState('');
  const [carId, setCarId] = useState<string>('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<VideoBlogStatus>('published');
  const [publishedDate, setPublishedDate] = useState('');
  const [isFeatured, setIsFeatured] = useState(false);
  const [isPrimary, setIsPrimary] = useState(false);
  const [duration, setDuration] = useState('');
  const [presenter, setPresenter] = useState('MANIFOLD Editorial');

  const [showLiveEmbedPreview, setShowLiveEmbedPreview] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialVideo) {
      setTitle(initialVideo.title || '');
      setCategory(initialVideo.category || 'Car Review');
      setVideoUrl(initialVideo.video_url || '');
      // Only show customThumbnailUrl if it differs from provider default thumbnail
      const parsed = parseVideoBlogUrl(initialVideo.video_url);
      const isCustom =
        Boolean(initialVideo.thumbnail_url) &&
        initialVideo.thumbnail_url !== parsed?.defaultThumbnailUrl;
      setCustomThumbnailUrl(isCustom ? initialVideo.thumbnail_url : '');
      setCarId(initialVideo.car_id || '');
      setDescription(initialVideo.description || '');
      setStatus(initialVideo.status || 'draft');
      setPublishedDate(toLocalDateInputValue(initialVideo.published_at));
      setIsFeatured(Boolean(initialVideo.is_featured));
      setIsPrimary(Boolean(initialVideo.is_primary));
      setDuration(initialVideo.duration || '');
      setPresenter(initialVideo.presenter || 'MANIFOLD Editorial');
    } else {
      setTitle('');
      setCategory('Car Review');
      setVideoUrl('');
      setCustomThumbnailUrl('');
      setCarId('');
      setDescription('');
      setStatus('published');
      setPublishedDate(toLocalDateInputValue(new Date().toISOString()));
      setIsFeatured(false);
      setIsPrimary(false);
      setDuration('');
      setPresenter('MANIFOLD Editorial');
    }
    setShowLiveEmbedPreview(false);
    setValidationError(null);
  }, [initialVideo, isOpen]);

  const parsedVideo = React.useMemo(() => parseVideoBlogUrl(videoUrl), [videoUrl]);
  const validCustomThumb = React.useMemo(
    () => (customThumbnailUrl.trim() ? validateVideoThumbnailUrl(customThumbnailUrl) : null),
    [customThumbnailUrl]
  );

  const effectiveThumbnail = validCustomThumb || parsedVideo?.defaultThumbnailUrl || '';

  const handleCarSelect = (selectedId: string) => {
    setCarId(selectedId);
    const selectedCar = cars.find((c) => c.id === selectedId);
    if (selectedCar && !title.trim()) {
      setTitle(`${selectedCar.title} Review & Walkthrough`);
    }
  };

  const submitWithStatus = async (overrideStatus?: VideoBlogStatus) => {
    if (isSaving) return;
    setValidationError(null);

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 3) {
      setValidationError('Please enter a video title (at least 3 characters).');
      return;
    }

    if (!parsedVideo) {
      setValidationError(
        'Please enter a valid YouTube or Vimeo link (raw iframe HTML or unsupported links are not allowed).'
      );
      return;
    }

    const trimmedDesc = description.trim();
    if (trimmedDesc.length < 10) {
      setValidationError('Please write a short description of at least 10 characters.');
      return;
    }

    if (customThumbnailUrl.trim() && !validCustomThumb) {
      setValidationError('Custom thumbnail URL must be a valid public HTTPS image URL.');
      return;
    }

    const targetStatus = overrideStatus || status;
    const publishedAtIso =
      publishedDate.trim()
        ? new Date(`${publishedDate.trim()}T09:00:00Z`).toISOString()
        : targetStatus === 'published'
        ? initialVideo?.published_at || new Date().toISOString()
        : null;

    setIsSaving(true);
    try {
      await onSave(
        {
          title: trimmedTitle,
          video_url: parsedVideo.canonicalUrl,
          description: trimmedDesc,
          category: category || 'Car Review',
          thumbnail_url: validCustomThumb || null,
          status: targetStatus,
          published_at: publishedAtIso,
          is_featured: isFeatured,
          is_primary: Boolean(carId ? isPrimary : false),
          duration: duration.trim() || null,
          presenter: presenter.trim() || 'MANIFOLD Editorial',
          car_id: carId || null,
        },
        initialVideo?.id
      );
      setIsSaving(false);
      onClose();
    } catch (err: any) {
      setIsSaving(false);
      setValidationError(err?.message || 'Failed to save video post.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitWithStatus();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-gray-200 overflow-hidden animate-in fade-in duration-200 my-8">
        {/* Header */}
        <div className="bg-[#071A2B] px-6 py-5 text-white flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#EF233C] flex items-center justify-center text-white shadow">
              <Video className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm font-display tracking-wide">
                {initialVideo ? 'Edit Car Video Blog Post' : 'Add Car Video Blog Post'}
              </h3>
              <p className="text-[10px] text-gray-300 uppercase tracking-widest mt-0.5">
                Supports YouTube &amp; Vimeo Embeds
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 sm:p-7 space-y-5 max-h-[80vh] overflow-y-auto">
          {validationError && (
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 text-[#EF233C] shrink-0 mt-0.5" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Title & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                Video Title <span className="text-[#EF233C]">*</span>
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. 2022 Toyota Camry Buying Guide for Nigerian Buyers"
                className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:bg-white focus:border-[#071A2B] outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-10 px-2.5 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:bg-white focus:border-[#071A2B] outline-none"
              >
                {VIDEO_BLOG_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Video URL */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700">
                Video Link (YouTube or Vimeo) <span className="text-[#EF233C]">*</span>
              </label>
              {parsedVideo && (
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 uppercase">
                  ✓ Valid {parsedVideo.provider} ({parsedVideo.videoId})
                </span>
              )}
            </div>
            <input
              type="url"
              required
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=... or https://vimeo.com/..."
              className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:bg-white focus:border-[#071A2B] outline-none"
            />
          </div>

          {/* Live Embed / Thumbnail Preview */}
          {parsedVideo && (
            <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-gray-600">
                  Live Video Preview
                </span>
                <button
                  type="button"
                  onClick={() => setShowLiveEmbedPreview((p) => !p)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#EF233C] hover:underline cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{showLiveEmbedPreview ? 'Show Thumbnail' : 'Test Embedded Player'}</span>
                </button>
              </div>

              {showLiveEmbedPreview ? (
                <div className="aspect-video w-full bg-black rounded-lg overflow-hidden">
                  <iframe
                    src={parsedVideo.embedUrl}
                    title={title || 'Video preview'}
                    className="w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              ) : (
                <div className="flex gap-4 items-center">
                  <div className="relative aspect-video w-36 bg-black rounded-lg overflow-hidden shrink-0">
                    {effectiveThumbnail ? (
                      <img
                        src={effectiveThumbnail}
                        alt="Video thumbnail preview"
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-white/50">
                        <ImageIcon className="w-5 h-5" />
                      </div>
                    )}
                    <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                      <Play className="w-5 h-5 text-white fill-current" />
                    </div>
                  </div>
                  <div className="space-y-1 text-xs min-w-0">
                    <span className="inline-block text-[10px] font-extrabold uppercase px-1.5 py-0.5 bg-[#071A2B] text-white rounded">
                      {parsedVideo.provider}
                    </span>
                    <p className="font-bold text-gray-900 line-clamp-1">{title || 'Untitled Video'}</p>
                    <p className="text-[11px] text-gray-500 truncate">{parsedVideo.embedUrl}</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Short Description */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 mb-1.5">
              Short Description <span className="text-[#EF233C]">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Summarize what buyers learn from this video review, walkaround, or inspection guide..."
              className="w-full p-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:bg-white focus:border-[#071A2B] outline-none"
            />
          </div>

          {/* Custom Thumbnail URL (Optional) */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 mb-1.5">
              Custom Thumbnail URL (Optional HTTPS image)
            </label>
            <input
              type="url"
              value={customThumbnailUrl}
              onChange={(e) => setCustomThumbnailUrl(e.target.value)}
              placeholder="Leave blank to auto-use video thumbnail"
              className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:bg-white focus:border-[#071A2B] outline-none"
            />
          </div>

          {/* Publishing & Metadata */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-700 mb-1">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as VideoBlogStatus)}
                className="w-full h-9 px-2 bg-gray-50 border border-gray-200 rounded text-xs font-semibold"
              >
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-700 mb-1">
                Publish Date
              </label>
              <input
                type="date"
                value={publishedDate}
                onChange={(e) => setPublishedDate(e.target.value)}
                className="w-full h-9 px-2 bg-gray-50 border border-gray-200 rounded text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-700 mb-1">
                Duration
              </label>
              <input
                type="text"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                placeholder="e.g. 10:45"
                className="w-full h-9 px-2.5 bg-gray-50 border border-gray-200 rounded text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-700 mb-1">
                Presenter
              </label>
              <input
                type="text"
                value={presenter}
                onChange={(e) => setPresenter(e.target.value)}
                placeholder="MANIFOLD Editorial"
                className="w-full h-9 px-2.5 bg-gray-50 border border-gray-200 rounded text-xs"
              />
            </div>
          </div>

          {/* Optional Vehicle Walkaround Linkage */}
          <div className="p-4 bg-gray-50 rounded-xl border border-gray-200 space-y-2.5">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700">
              Vehicle Association (Optional — leave blank for Public Car Video Blog)
            </label>
            <select
              value={carId}
              onChange={(e) => handleCarSelect(e.target.value)}
              className="w-full h-9 px-3 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:border-[#071A2B] outline-none"
            >
              <option value="">Car Video Blog Post (No specific vehicle)</option>
              {cars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.year} {c.make} {c.model} — {c.location}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap items-center gap-5 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                  className="w-3.5 h-3.5 text-[#EF233C] rounded border-gray-300"
                />
                <span>Highlight as Featured</span>
              </label>

              {carId && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPrimary}
                    onChange={(e) => setIsPrimary(e.target.checked)}
                    className="w-3.5 h-3.5 text-[#EF233C] rounded border-gray-300"
                  />
                  <span>Primary Video for this Vehicle</span>
                </label>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="px-4 py-2 border border-gray-300 rounded-lg text-xs font-semibold text-gray-700 hover:bg-gray-100 transition cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="button"
              disabled={isSaving}
              onClick={() => void submitWithStatus('draft')}
              className="px-4 py-2 border border-[#071A2B] text-[#071A2B] hover:bg-gray-100 rounded-lg text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              Save Draft
            </button>

            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2 bg-[#EF233C] hover:bg-[#d91b32] text-white rounded-lg text-xs font-bold uppercase tracking-wider transition shadow flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{initialVideo ? 'Update Video' : status === 'published' ? 'Publish Video' : 'Save Video'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
