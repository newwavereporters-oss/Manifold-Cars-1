import React, { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Link2,
  Trash2,
  RefreshCw,
  Loader2,
  AlertCircle,
  Camera,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  Star,
  Plus,
} from 'lucide-react';
import {
  formatFileSizeKb,
  shouldShowTinyPngHint,
  TINYPNG_HINT_MESSAGE,
  TINYPNG_URL,
  VehicleImageErrorCode,
} from '../../utils/imageOptimizer';
import { MAX_VEHICLE_IMAGES } from '../../utils/carMedia';
import {
  deleteVehicleImageByUrl,
  importVehicleImageFromUrl,
  normalizeVehicleImageSlot,
  uploadVehicleImage,
} from '../../services/vehicleImageService';
import { WatermarkedVehicleImage } from '../WatermarkedVehicleImage';

interface DealerPhotoGalleryProps {
  dealerId: string;
  vehicleId: string;
  mode?: 'create' | 'edit';
  images: string[];
  onChangeImages: (nextImages: string[]) => void;
  maxImages?: number;
  disabled?: boolean;
}

export const DealerPhotoGallery: React.FC<DealerPhotoGalleryProps> = ({
  dealerId,
  vehicleId,
  mode = 'edit',
  images,
  onChangeImages,
  maxImages = MAX_VEHICLE_IMAGES,
  disabled = false,
}) => {
  const [showUrlImporter, setShowUrlImporter] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadingCount, setUploadingCount] = useState<{ current: number; total: number } | null>(null);
  const [replacingIndex, setReplacingIndex] = useState<number | null>(null);
  const [pendingUrl, setPendingUrl] = useState('');
  const [importingUrl, setImportingUrl] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<VehicleImageErrorCode | null>(null);
  const [sizeByUrl, setSizeByUrl] = useState<Record<string, number>>({});

  const multiFileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const imagesRef = useRef<string[]>(images);

  useEffect(() => {
    imagesRef.current = images;
  }, [images]);

  const commitImages = (nextImages: string[]) => {
    const cleaned = nextImages
      .map((u) => (typeof u === 'string' ? u.trim() : ''))
      .filter(Boolean)
      .slice(0, maxImages);
    imagesRef.current = cleaned;
    onChangeImages(cleaned);
  };

  const isBusy = disabled || uploadingCount !== null || importingUrl || replacingIndex !== null;
  const remaining = Math.max(0, maxImages - images.length);
  const atLimit = images.length >= maxImages;
  const showTinyPng = shouldShowTinyPngHint(errorCode);
  const primaryImage = images[0] || '';
  const secondaryImages = images.slice(1);

  const handleAddFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || isBusy) return;
    setDragging(false);
    setError(null);
    setErrorCode(null);

    const files = Array.from(fileList);
    const current = imagesRef.current;
    const availableSlots = maxImages - current.length;

    if (availableSlots <= 0) {
      setError(`Maximum of ${maxImages} images allowed per vehicle listing. Remove a photo first to add another.`);
      setErrorCode('MAX_IMAGES_EXCEEDED');
      if (multiFileInputRef.current) multiFileInputRef.current.value = '';
      return;
    }

    if (files.length > availableSlots) {
      setError(
        `Maximum of ${maxImages} images allowed per vehicle listing. You selected ${files.length} photos, but only ${availableSlots} slot${availableSlots === 1 ? '' : 's'} remain.`
      );
      setErrorCode('MAX_IMAGES_EXCEEDED');
      if (multiFileInputRef.current) multiFileInputRef.current.value = '';
      return;
    }

    setUploadingCount({ current: 0, total: files.length });

    try {
      for (let i = 0; i < files.length; i += 1) {
        setUploadingCount({ current: i + 1, total: files.length });
        const targetPosition = imagesRef.current.length + 1;
        const slot = normalizeVehicleImageSlot(undefined, targetPosition);

        const result = await uploadVehicleImage({
          file: files[i],
          dealerId,
          vehicleId,
          slot,
          position: targetPosition,
          mode,
        });

        setSizeByUrl((prev) => ({ ...prev, [result.publicUrl]: result.optimizedSizeBytes }));
        const nextList = [...imagesRef.current];
        if (!nextList.includes(result.publicUrl)) {
          nextList.push(result.publicUrl);
        }
        commitImages(nextList);
      }
    } catch (err: any) {
      const code = (err?.code || 'UPLOAD_FAILED') as VehicleImageErrorCode;
      setErrorCode(code);
      setError(
        code === 'IMAGE_TOO_LARGE_AFTER_COMPRESSION'
          ? TINYPNG_HINT_MESSAGE
          : err?.message || 'Unable to upload photo. Please try again.'
      );
    } finally {
      setUploadingCount(null);
      if (multiFileInputRef.current) multiFileInputRef.current.value = '';
    }
  };

  const handleImportExternalUrl = async () => {
    if (isBusy) return;
    setError(null);
    setErrorCode(null);

    if (atLimit) {
      setError(`Maximum of ${maxImages} images allowed per vehicle listing.`);
      setErrorCode('MAX_IMAGES_EXCEEDED');
      return;
    }

    const candidateUrl = pendingUrl.trim();
    if (!candidateUrl) {
      setError('Enter an HTTPS image URL to verify and import.');
      setErrorCode('UPLOAD_FAILED');
      return;
    }

    setImportingUrl(true);
    try {
      const targetPosition = imagesRef.current.length + 1;
      const slot = normalizeVehicleImageSlot(undefined, targetPosition);

      const result = await importVehicleImageFromUrl({
        url: candidateUrl,
        dealerId,
        vehicleId,
        slot,
        position: targetPosition,
        mode,
      });

      setSizeByUrl((prev) => ({ ...prev, [result.publicUrl]: result.optimizedSizeBytes }));
      const nextList = [...imagesRef.current];
      if (!nextList.includes(result.publicUrl)) {
        nextList.push(result.publicUrl);
      }
      commitImages(nextList);
      setPendingUrl('');
      setShowUrlImporter(false);
    } catch (err: any) {
      const code = (err?.code || 'UPLOAD_FAILED') as VehicleImageErrorCode;
      setErrorCode(code);
      setError(
        code === 'IMAGE_TOO_LARGE_AFTER_COMPRESSION'
          ? TINYPNG_HINT_MESSAGE
          : err?.message || 'Unable to verify or import this image URL.'
      );
    } finally {
      setImportingUrl(false);
    }
  };

  const handleReplaceAtIndex = async (idx: number, fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || isBusy) return;
    const file = fileList[0];
    const currentUrl = imagesRef.current[idx] || '';
    const position = idx + 1;
    const slot = normalizeVehicleImageSlot(undefined, position);

    setReplacingIndex(idx);
    setError(null);
    setErrorCode(null);

    try {
      const result = await uploadVehicleImage({
        file,
        dealerId,
        vehicleId,
        slot,
        position,
        mode,
        previousUrl: currentUrl,
      });

      setSizeByUrl((prev) => ({ ...prev, [result.publicUrl]: result.optimizedSizeBytes }));
      const nextList = [...imagesRef.current];
      nextList[idx] = result.publicUrl;
      commitImages(nextList);
    } catch (err: any) {
      const code = (err?.code || 'UPLOAD_FAILED') as VehicleImageErrorCode;
      setErrorCode(code);
      setError(
        code === 'IMAGE_TOO_LARGE_AFTER_COMPRESSION'
          ? TINYPNG_HINT_MESSAGE
          : err?.message || 'Unable to replace photo. Please try again.'
      );
    } finally {
      setReplacingIndex(null);
      const input = replaceInputRefs.current[idx];
      if (input) input.value = '';
    }
  };

  const handleRemoveAtIndex = async (idx: number) => {
    if (isBusy) return;
    const currentUrl = imagesRef.current[idx];
    const nextList = imagesRef.current.filter((_, itemIdx) => itemIdx !== idx);
    commitImages(nextList);
    setError(null);
    setErrorCode(null);

    if (currentUrl) {
      await deleteVehicleImageByUrl(currentUrl, {
        vehicleId,
        position: idx + 1,
      });
    }
  };

  const handleMove = (fromIdx: number, toIdx: number) => {
    if (isBusy) return;
    if (toIdx < 0 || toIdx >= imagesRef.current.length || fromIdx === toIdx) return;
    const nextList = [...imagesRef.current];
    const [moved] = nextList.splice(fromIdx, 1);
    nextList.splice(toIdx, 0, moved);
    commitImages(nextList);
  };

  const handleSetPrimary = (idx: number) => {
    if (idx <= 0 || isBusy) return;
    handleMove(idx, 0);
  };

  return (
    <div className="space-y-5">
      {/* Header guidance & subtle X of 8 counter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 max-w-xl">
          <p className="text-sm text-slate-700 leading-relaxed">
            Show buyers your vehicle from different angles. Add clear, high-quality photos to make your listing more attractive.
          </p>
          <p className="text-xs text-slate-500">
            The primary photo (#1) is displayed as your main marketplace cover image. Images are converted to WebP (&le; 100 KB).
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right">
            <span className="text-sm font-bold text-[#071A2B] tabular-nums block">
              {images.length} of {maxImages} photos
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {atLimit ? 'Gallery full' : `${remaining} available`}
            </span>
          </div>
          {!atLimit && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setShowUrlImporter((prev) => !prev)}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>{showUrlImporter ? 'Hide URL Import' : 'Import URL'}</span>
            </button>
          )}
        </div>
      </div>

      <input
        ref={multiFileInputRef}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        disabled={isBusy || atLimit}
        onChange={(e) => void handleAddFiles(e.target.files)}
        className="hidden"
        aria-label="Add vehicle photos"
      />

      {/* Optional Inline URL Importer */}
      {showUrlImporter && !atLimit && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
          <label className="block text-xs font-semibold text-slate-700">
            Import Image from URL (adds as Photo {Math.min(maxImages, images.length + 1)})
          </label>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="url"
              disabled={isBusy || atLimit}
              value={pendingUrl}
              onChange={(e) => {
                setPendingUrl(e.target.value);
                setError(null);
                setErrorCode(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleImportExternalUrl();
                }
              }}
              placeholder="https://example.com/vehicle-photo.jpg"
              className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#071A2B] disabled:opacity-50"
            />
            <button
              type="button"
              disabled={isBusy || atLimit || !pendingUrl.trim()}
              onClick={() => void handleImportExternalUrl()}
              className="h-10 px-4 rounded-lg bg-[#071A2B] hover:bg-[#0d2a44] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition cursor-pointer"
            >
              {importingUrl ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Importing...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verify &amp; Import</span>
                </>
              )}
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Images are fetched securely on MANIFOLD and converted to WebP (&le; 100 KB).
          </p>
        </div>
      )}

      {/* Upload Progress Banner */}
      {uploadingCount && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex items-center gap-3">
          <Loader2 className="w-4 h-4 animate-spin text-[#EF233C] shrink-0" />
          <div className="text-xs text-slate-700">
            <span className="font-semibold text-[#071A2B]">
              Optimizing photo {uploadingCount.current} of {uploadingCount.total}...
            </span>{' '}
            Converting to WebP (&le; 100 KB)
          </div>
        </div>
      )}

      {/* Error Message & Conditional TinyPNG Guidance */}
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs sm:text-sm text-red-700 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF233C]" />
          <div className="space-y-1 leading-relaxed">
            {showTinyPng ? (
              <p>
                Image is still too large to upload. You can reduce its size using{' '}
                <a
                  href={TINYPNG_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold underline text-[#EF233C] inline-flex items-center gap-0.5 hover:text-[#D90429]"
                >
                  <span>TinyPNG</span>
                  <ExternalLink className="w-3 h-3" />
                </a>{' '}
                and try again.
              </p>
            ) : (
              <p>{error}</p>
            )}
          </div>
        </div>
      )}

      {/* Hidden replace file inputs for active images */}
      {images.map((_, idx) => (
        <input
          key={`replace-input-${idx}`}
          ref={(el) => {
            replaceInputRefs.current[idx] = el;
          }}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
          disabled={isBusy}
          onChange={(e) => void handleReplaceAtIndex(idx, e.target.files)}
          className="hidden"
          aria-label={`Replace photo ${idx + 1}`}
        />
      ))}

      {/* Empty State: Single clean calm upload canvas (NO 8 empty boxes) */}
      {images.length === 0 ? (
        <div
          role="button"
          tabIndex={isBusy ? -1 : 0}
          onClick={() => {
            if (!isBusy) multiFileInputRef.current?.click();
          }}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !isBusy) {
              e.preventDefault();
              multiFileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!isBusy) void handleAddFiles(e.dataTransfer.files);
          }}
          className={`rounded-2xl border-2 border-dashed min-h-[220px] px-6 py-8 flex flex-col items-center justify-center text-center transition-colors ${
            dragging
              ? 'border-[#EF233C] bg-red-50/50 cursor-pointer'
              : 'border-slate-300 bg-slate-50/60 hover:border-[#071A2B] hover:bg-white cursor-pointer'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 text-slate-700 flex items-center justify-center mb-3">
            <Camera className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-[#071A2B]">
            Upload vehicle photos (up to {maxImages})
          </p>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            Drag and drop images here, or click to select multiple angles (front, rear, side, interior, dashboard, engine). Your first photo becomes the primary cover.
          </p>
          <span className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#071A2B] text-white text-xs font-semibold">
            <Upload className="w-3.5 h-3.5" />
            <span>Select Photos</span>
          </span>
        </div>
      ) : (
        /* Structured Responsive Gallery: 1 Prominent Primary Slot + Compact Secondary Strip */
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy && !atLimit) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!isBusy && !atLimit) void handleAddFiles(e.dataTransfer.files);
          }}
          className={`space-y-4 rounded-2xl transition-colors ${
            dragging ? 'ring-2 ring-[#EF233C]/40 bg-red-50/20 p-2 -m-2' : ''
          }`}
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Prominent Primary Image Position */}
            <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="relative aspect-[16/10] w-full bg-slate-100">
                <WatermarkedVehicleImage
                  src={primaryImage}
                  alt="Primary vehicle cover photo"
                  className="w-full h-full"
                  imgClassName="w-full h-full object-cover"
                  watermarkSize="md"
                />
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-[#071A2B]/90 text-white text-xs font-semibold">
                  Primary Listing Photo
                </span>

                {replacingIndex === 0 && (
                  <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center text-white gap-1.5">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span className="text-xs font-semibold">Replacing...</span>
                  </div>
                )}
              </div>

              <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100">
                <span className="text-xs font-medium text-emerald-700 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {sizeByUrl[primaryImage]
                      ? `WebP · ${formatFileSizeKb(sizeByUrl[primaryImage])}`
                      : 'Verified cover photo'}
                  </span>
                </span>

                <div className="flex items-center gap-1.5">
                  {images.length > 1 && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleMove(0, 1)}
                      title="Move to position 2"
                      className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => replaceInputRefs.current[0]?.click()}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Replace</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleRemoveAtIndex(0)}
                    aria-label="Remove photo 1"
                    className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50/70 hover:bg-red-100 text-[#EF233C] text-xs font-semibold inline-flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Smaller Thumbnail Grid + Subtle Add Photos Trigger */}
            <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-3 gap-3">
              {secondaryImages.map((url, offsetIdx) => {
                const idx = offsetIdx + 1;
                const isReplacing = replacingIndex === idx;
                const sizeBytes = sizeByUrl[url];

                return (
                  <div
                    key={`${url}-${idx}`}
                    className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col"
                  >
                    <div className="relative aspect-[4/3] w-full bg-slate-100">
                      <WatermarkedVehicleImage
                        src={url}
                        alt={`Vehicle photo ${idx + 1}`}
                        className="w-full h-full"
                        imgClassName="w-full h-full object-cover"
                        watermarkSize="sm"
                      />
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#071A2B]/80 text-white text-[11px] font-semibold tabular-nums">
                        #{idx + 1}
                      </span>

                      {isReplacing && (
                        <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center text-white gap-1">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span className="text-[11px] font-semibold">Updating...</span>
                        </div>
                      )}
                    </div>

                    <div className="p-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
                        <span className="truncate font-medium text-emerald-700">
                          {sizeBytes ? formatFileSizeKb(sizeBytes) : 'Verified'}
                        </span>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleMove(idx, idx - 1)}
                            title="Move earlier"
                            className="p-1 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-35 cursor-pointer"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || idx === images.length - 1}
                            onClick={() => handleMove(idx, idx + 1)}
                            title="Move later"
                            className="p-1 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-35 cursor-pointer"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSetPrimary(idx)}
                          title="Make primary cover"
                          className="flex-1 py-1 px-1.5 rounded border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Star className="w-3 h-3 text-amber-500" />
                          <span>Cover</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => replaceInputRefs.current[idx]?.click()}
                          title="Replace photo"
                          className="p-1.5 rounded border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRemoveAtIndex(idx)}
                          title="Remove photo"
                          aria-label={`Remove photo ${idx + 1}`}
                          className="p-1.5 rounded border border-red-200 bg-red-50/60 hover:bg-red-100 text-[#EF233C] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Subtle Single "Add photos" Tile (only if < 8) */}
              {!atLimit && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => multiFileInputRef.current?.click()}
                  className="aspect-[4/3] min-h-[120px] rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 hover:border-[#071A2B] hover:bg-white transition-colors flex flex-col items-center justify-center text-center p-3 gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-[#071A2B] flex items-center justify-center">
                    <Plus className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-semibold text-[#071A2B]">Add photos</span>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {remaining} {remaining === 1 ? 'slot' : 'slots'} left
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
