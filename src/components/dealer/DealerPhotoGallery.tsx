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
  const [inputMode, setInputMode] = useState<'upload' | 'url'>('upload');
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
    <div className="space-y-4">
      {/* Header summary & upload mode switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-extrabold text-[#071A2B] tabular-nums">
              {images.length} / {maxImages} photos attached
            </span>
            <span className="text-[11px] font-semibold text-gray-500 tabular-nums">
              ({remaining} remaining)
            </span>
            {images.length === 0 && (
              <span className="text-[11px] font-bold text-[#EF233C]">
                · Photo 1 (Primary) required to publish
              </span>
            )}
          </div>
          <p className="text-[11px] text-gray-500">
            All photos are converted strictly to WebP and optimized under 100 KB on MANIFOLD. Drag or select multiple photos at once.
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-gray-100 border border-gray-200 p-0.5 shrink-0">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              setInputMode('upload');
              setError(null);
              setErrorCode(null);
            }}
            className={`px-3 py-1.5 rounded-md text-[11px] font-bold flex items-center gap-1.5 transition-colors ${
              inputMode === 'upload'
                ? 'bg-[#071A2B] text-white'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Photos</span>
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              setInputMode('url');
              setError(null);
              setErrorCode(null);
            }}
            className={`px-3 py-1.5 rounded-md text-[11px] font-bold flex items-center gap-1.5 transition-colors ${
              inputMode === 'url'
                ? 'bg-[#071A2B] text-white'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Import URL</span>
          </button>
        </div>
      </div>

      {/* Multi-file uploader / URL importer */}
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

      {inputMode === 'upload' ? (
        <div
          role="button"
          tabIndex={isBusy || atLimit ? -1 : 0}
          onClick={() => {
            if (!isBusy && !atLimit) {
              multiFileInputRef.current?.click();
            }
          }}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !isBusy && !atLimit) {
              e.preventDefault();
              multiFileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy && !atLimit) {
              setDragging(true);
            }
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!isBusy && !atLimit) {
              void handleAddFiles(e.dataTransfer.files);
            }
          }}
          className={`rounded-2xl border-2 border-dashed px-5 py-6 flex flex-col items-center justify-center text-center transition-colors ${
            atLimit
              ? 'border-gray-200 bg-gray-50 text-gray-400 cursor-not-allowed'
              : dragging
              ? 'border-[#EF233C] bg-red-50/70 cursor-pointer'
              : 'border-gray-300 bg-gray-50/50 hover:border-[#071A2B] hover:bg-white cursor-pointer'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          {uploadingCount ? (
            <>
              <Loader2 className="w-7 h-7 animate-spin text-[#EF233C] mb-2" />
              <p className="text-xs font-bold text-gray-900">
                Optimizing photo {uploadingCount.current} of {uploadingCount.total}...
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Converting strictly to WebP under 100 KB
              </p>
            </>
          ) : atLimit ? (
            <>
              <CheckCircle2 className="w-6 h-6 text-emerald-600 mb-1.5" />
              <p className="text-xs font-bold text-gray-700">
                Maximum of {maxImages} photos reached
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                You can reorder, replace, or remove any existing photo below.
              </p>
            </>
          ) : (
            <>
              <div className="w-10 h-10 rounded-full bg-white border border-gray-200 text-gray-700 flex items-center justify-center mb-2 shadow-xs">
                <Camera className="w-5 h-5" />
              </div>
              <p className="text-xs font-bold text-gray-900">
                Click to select or drag &amp; drop up to {remaining} more photo{remaining === 1 ? '' : 's'}
              </p>
              <p className="text-[11px] text-gray-500 mt-1">
                JPG, JPEG, PNG or WebP · Multi-select supported · Stored strictly as WebP (&le; 100 KB)
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 space-y-2">
          <label className="block text-[11px] font-bold text-gray-700">
            Import External Image URL (adds as Photo {Math.min(maxImages, images.length + 1)})
          </label>
          <div className="flex items-center gap-2">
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
              className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#EF233C]/20 disabled:opacity-50"
            />
            <button
              type="button"
              disabled={isBusy || atLimit || !pendingUrl.trim()}
              onClick={() => void handleImportExternalUrl()}
              className="px-3.5 py-2 rounded-xl bg-[#071A2B] hover:bg-[#0d2a44] disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition-colors"
            >
              {importingUrl ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Importing...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Import</span>
                </>
              )}
            </button>
          </div>
          <p className="text-[11px] text-gray-500">
            External images are downloaded server-side, converted strictly to WebP under 100 KB, and stored on MANIFOLD.
          </p>
        </div>
      )}

      {/* Error Message & Conditional TinyPNG Guidance */}
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700 flex items-start gap-2"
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

      {/* Ordered Photo Grid (1..8) */}
      {images.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {images.map((url, idx) => {
            const isPrimary = idx === 0;
            const isReplacing = replacingIndex === idx;
            const sizeBytes = sizeByUrl[url];

            return (
              <div
                key={`${url}-${idx}`}
                className={`rounded-2xl border bg-white p-3 flex flex-col gap-2.5 shadow-xs ${
                  isPrimary ? 'border-[#071A2B]/40 ring-1 ring-[#071A2B]/10' : 'border-gray-200'
                }`}
              >
                <input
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

                <div className="relative aspect-video w-full rounded-xl overflow-hidden border border-gray-200 bg-gray-100">
                  <WatermarkedVehicleImage
                    src={url}
                    alt={`Vehicle photo ${idx + 1}`}
                    className="w-full h-full"
                    imgClassName="w-full h-full object-cover"
                    watermarkSize="sm"
                  />
                  <span
                    className={`absolute top-2 left-2 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider shadow-xs ${
                      isPrimary
                        ? 'bg-[#EF233C] text-white'
                        : 'bg-[#071A2B]/85 text-white'
                    }`}
                  >
                    {isPrimary ? 'Primary · #1' : `Photo #${idx + 1}`}
                  </span>

                  {isReplacing && (
                    <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center text-white gap-1.5">
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span className="text-[11px] font-bold">Replacing...</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-emerald-700 font-semibold flex items-center gap-1 truncate">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {sizeBytes ? `WebP (${formatFileSizeKb(sizeBytes)})` : 'Verified'}
                    </span>
                  </span>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy || idx === 0}
                      onClick={() => handleMove(idx, idx - 1)}
                      title="Move earlier"
                      className="p-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-35 disabled:cursor-not-allowed"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || idx === images.length - 1}
                      onClick={() => handleMove(idx, idx + 1)}
                      title="Move later"
                      className="p-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-35 disabled:cursor-not-allowed"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-0.5">
                  {!isPrimary && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSetPrimary(idx)}
                      className="flex-1 px-2 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[10px] font-bold flex items-center justify-center gap-1"
                    >
                      <Star className="w-3 h-3" />
                      <span>Primary</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => replaceInputRefs.current[idx]?.click()}
                    className="flex-1 px-2 py-1.5 rounded-lg bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-800 text-[10px] font-bold flex items-center justify-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Replace</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleRemoveAtIndex(idx)}
                    className="px-2 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-[#EF233C] text-[10px] font-bold flex items-center justify-center"
                    title="Remove photo"
                    aria-label={`Remove photo ${idx + 1}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
