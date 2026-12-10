import React, { useState, useEffect, useRef, useCallback } from 'react';
import { DealerLayout } from '../../components/dealer/DealerLayout';
import { useDealerAuth } from '../../context/DealerAuthContext';
import {
  dealerVehicleService,
  DealerCarFormInput,
  DealerCarRecord,
} from '../../services/dealerVehicleService';
import {
  CAR_LISTING_TOTAL_STEPS,
  CarListingDraftPayload,
  DraftAutosaveState,
  cleanupCarListingDraftAfterPublish,
  createCarListingAutosaveController,
  getOrCreateStableDraftId,
  loadAndReconcileListingDraft,
} from '../../services/carListingDraftService';
import {
  DraftAutosaveStatusBadge,
  DraftAutosaveStatusBar,
} from '../../components/dealer/DraftAutosaveStatusBar';
import { brandService } from '../../services/brandService';
import { modelService } from '../../services/modelService';
import { categoryService } from '../../services/categoryService';
import { carService } from '../../services/carService';
import { extractYouTubeVideoId } from '../../utils/youtube';
import { buildVehicleModelTitle, generateUuid, getOrderedVehicleImages, normalizeVehicleCondition } from '../../utils/carMedia';
import { DealerVideoMarketingNotice } from '../../components/dealer/DealerVideoMarketingNotice';
import { DealerPhotoGallery } from '../../components/dealer/DealerPhotoGallery';
import {
  CarFront,
  Video,
  Image as ImageIcon,
  DollarSign,
  MapPin,
  FileText,
  Save,
  Send,
  Loader2,
  AlertCircle,
  ArrowLeft,
  ShieldAlert,
  TrendingUp,
  Lock,
  CreditCard,
  AlertTriangle,
} from 'lucide-react';
import { CarBrand, BodyTypeCategory } from '../../types';
import { commissionService, CommissionCalculationResult } from '../../services/commissionService';
import { resolveDealerApprovalState } from '../../services/dealerOnboardingService';
import {
  DealerSubscriptionOverview,
  subscriptionService,
} from '../../services/subscriptionService';
import { PriceIntelligenceCard } from '../../components/ai/PriceIntelligenceCard';
import { DealerListingAiPanel } from '../../components/ai/DealerListingAiPanel';

interface DealerEditCarPageProps {
  carId: string;
  navigate: (route: string) => void;
}

export const DealerEditCarPage: React.FC<DealerEditCarPageProps> = ({ carId, navigate }) => {
  const { user, dealerAccount } = useDealerAuth();
  const resolvedApproval = resolveDealerApprovalState(
    dealerAccount?.accountStatus,
    dealerAccount?.isVerified,
    dealerAccount?.dealerStatus
  );
  const approvalStatus = dealerAccount?.approvalStatus ?? resolvedApproval.approvalStatus;
  const currentDealerStatus = dealerAccount?.dealerStatus ?? resolvedApproval.dealerStatus;
  const isApproved =
    currentDealerStatus === 'approved' && (dealerAccount?.isApproved ?? resolvedApproval.isApproved);

  const [loading, setLoading] = useState(true);
  const [unauthorized, setUnauthorized] = useState(false);
  const [originalCar, setOriginalCar] = useState<DealerCarRecord | null>(null);

  // Dynamic Options
  const [brands, setBrands] = useState<CarBrand[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [bodyTypes, setBodyTypes] = useState<BodyTypeCategory[]>([]);
  const [loadingBrands, setLoadingBrands] = useState(true);
  const [loadingTypes, setLoadingTypes] = useState(true);
  const [loadingModels, setLoadingModels] = useState(false);
  const [brandsError, setBrandsError] = useState<string | null>(null);
  const [typesError, setTypesError] = useState<string | null>(null);
  const modelRequestSeqRef = React.useRef(0);

  // Form State
  const [brandId, setBrandId] = useState('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [trim, setTrim] = useState('');
  const [year, setYear] = useState<number>(2021);
  const [typeId, setTypeId] = useState('');
  const [bodyType, setBodyType] = useState('');
  const [condition, setCondition] = useState('Foreign Used');
  const [mileage, setMileage] = useState<string>('0');
  const [fuelType, setFuelType] = useState('Petrol');
  const [transmission, setTransmission] = useState('Automatic');
  const [driveType, setDriveType] = useState('AWD');
  const [engine, setEngine] = useState('');
  const [horsepower, setHorsepower] = useState('');
  const [exteriorColor, setExteriorColor] = useState('Metallic Black');
  const [interiorColor, setInteriorColor] = useState('Black Leather');
  const [seats, setSeats] = useState(5);
  const [doors, setDoors] = useState(4);

  // Pricing
  const [price, setPrice] = useState('');
  const [previousPrice, setPreviousPrice] = useState('');
  const [minimumPrice, setMinimumPrice] = useState('');

  // Location
  const [location, setLocation] = useState('Lagos');
  const [state, setState] = useState('Lagos');

  // Description
  const [description, setDescription] = useState('');

  // Video-First (YouTube)
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [youtubeTitle, setYoutubeTitle] = useState('');
  const [derivedVideoId, setDerivedVideoId] = useState('');

  // Vehicle Photo Gallery (up to 8 photos)
  const [images, setImages] = useState<string[]>([]);

  // Submission & Autosave State
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitLimitReached, setSubmitLimitReached] = useState(false);
  const [subscriptionOverview, setSubscriptionOverview] =
    useState<DealerSubscriptionOverview | null>(null);
  const [priceCalc, setPriceCalc] = useState<CommissionCalculationResult | null>(null);
  const [restoredNotice, setRestoredNotice] = useState<string | null>(null);
  const [autosaveState, setAutosaveState] = useState<DraftAutosaveState>({
    status: 'idle',
    lastSavedAt: null,
    errorMessage: null,
    isOfflinePending: false,
    pendingRetryCount: 0,
  });

  const submitLockRef = useRef(false);
  const draftIdRef = useRef<string>(
    user?.id ? getOrCreateStableDraftId({ userId: user.id, sourceCarId: carId }) : generateUuid()
  );
  const hasHydratedDraftRef = useRef(false);
  const skipNextAutoScheduleRef = useRef(true);
  const isPublishingRef = useRef(false);
  const sectionRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const autosaveControllerRef = useRef(
    createCarListingAutosaveController({
      debounceMs: 800,
      onStateChange: (next) => setAutosaveState(next),
    })
  );

  const buildDraftPayload = useCallback(
    (): CarListingDraftPayload => ({
      brandId,
      make,
      model,
      trim,
      year,
      typeId,
      bodyType,
      condition,
      mileage,
      fuelType,
      transmission,
      driveType,
      engine,
      horsepower,
      exteriorColor,
      interiorColor,
      seats,
      doors,
      price,
      previousPrice,
      minimumPrice,
      location,
      state,
      description,
      youtubeUrl,
      youtubeTitle,
      image1Url: images[0] || '',
      image2Url: images[1] || '',
      images,
    }),
    [
      brandId,
      make,
      model,
      trim,
      year,
      typeId,
      bodyType,
      condition,
      mileage,
      fuelType,
      transmission,
      driveType,
      engine,
      horsepower,
      exteriorColor,
      interiorColor,
      seats,
      doors,
      price,
      previousPrice,
      minimumPrice,
      location,
      state,
      description,
      youtubeUrl,
      youtubeTitle,
      images,
    ]
  );

  const latestSnapshotRef = useRef({
    userId: user?.id || '',
    dealerId: dealerAccount?.dealerId || null,
    currentStep,
    payload: buildDraftPayload(),
  });

  latestSnapshotRef.current = {
    userId: user?.id || '',
    dealerId: dealerAccount?.dealerId || null,
    currentStep,
    payload: buildDraftPayload(),
  };

  useEffect(() => {
    const controller = autosaveControllerRef.current;
    return () => {
      const snap = latestSnapshotRef.current;
      if (hasHydratedDraftRef.current && !isPublishingRef.current && snap.userId) {
        void controller.flushNow({
          draftId: draftIdRef.current,
          userId: snap.userId,
          dealerId: snap.dealerId,
          sourceCarId: carId,
          currentStep: snap.currentStep,
          payload: snap.payload,
        });
      }
      controller.dispose();
    };
  }, [carId]);

  useEffect(() => {
    let mounted = true;
    if (dealerAccount?.dealerId) {
      subscriptionService
        .getDealerSubscription()
        .then((data) => {
          if (mounted) setSubscriptionOverview(data);
        })
        .catch(() => {});
    }
    return () => {
      mounted = false;
    };
  }, [dealerAccount?.dealerId]);

  useEffect(() => {
    let mounted = true;
    const cleanNum = Number(price.replace(/[^0-9.]/g, '')) || 0;
    if (cleanNum > 0) {
      commissionService.calculateCommission(cleanNum).then((res) => {
        if (mounted) setPriceCalc(res);
      });
    } else {
      setPriceCalc(null);
    }
    return () => {
      mounted = false;
    };
  }, [price]);

  const reloadDropdownOptions = React.useCallback(
    async (carFallback?: DealerCarRecord | null) => {
      setLoadingBrands(true);
      setLoadingTypes(true);
      setBrandsError(null);
      setTypesError(null);

      const [brandsResult, typesResult] = await Promise.allSettled([
        brandService.getActiveBrands(),
        categoryService.getActiveBodyTypes(),
      ]);

      const refCar = carFallback ?? originalCar;

      if (brandsResult.status === 'fulfilled') {
        const activeBrands = brandsResult.value;
        setBrands(activeBrands);
        if (refCar) {
          const matchedBrand =
            (refCar.brand_id ? activeBrands.find((br) => br.id === refCar.brand_id) : undefined) ||
            activeBrands.find((br) => br.name.toLowerCase() === refCar.make.toLowerCase());
          if (matchedBrand) {
            setBrandId(matchedBrand.id);
            setMake(matchedBrand.name);
          } else if (refCar.brand_id) {
            setBrandId(refCar.brand_id);
          }
        }
      } else {
        console.error('[DealerEditCarPage] Brand / Make load failed:', brandsResult.reason);
        setBrands([]);
        setBrandsError('Unable to load vehicle brands. Please retry.');
      }
      setLoadingBrands(false);

      if (typesResult.status === 'fulfilled') {
        const activeTypes = typesResult.value;
        setBodyTypes(activeTypes);
        if (refCar) {
          const matchedType =
            (refCar.type_id ? activeTypes.find((ty) => ty.id === refCar.type_id) : undefined) ||
            activeTypes.find((ty) => ty.name.toLowerCase() === refCar.body_type.toLowerCase());
          if (matchedType) {
            setTypeId(matchedType.id);
            setBodyType(matchedType.name);
          } else if (refCar.type_id) {
            setTypeId(refCar.type_id);
          }
        }
      } else {
        console.error('[DealerEditCarPage] Vehicle Type load failed:', typesResult.reason);
        setBodyTypes([]);
        setTypesError('Unable to load vehicle types. Please retry.');
      }
      setLoadingTypes(false);
    },
    [originalCar]
  );

  // Load car and options independently
  useEffect(() => {
    let mounted = true;
    async function loadCarAndMetadata() {
      if (!dealerAccount?.dealerId) return;

      setLoading(true);
      setLoadingBrands(true);
      setLoadingTypes(true);
      setBrandsError(null);
      setTypesError(null);

      try {
        const [carResult, brandsResult, typesResult] = await Promise.allSettled([
          dealerVehicleService.getDealerCarById(carId, dealerAccount.dealerId),
          brandService.getActiveBrands(),
          categoryService.getActiveBodyTypes(),
        ]);

        if (!mounted) return;

        const car = carResult.status === 'fulfilled' ? carResult.value : null;
        if (carResult.status === 'rejected') {
          console.error('[DealerEditCarPage] Failed to load vehicle record:', carResult.reason);
        }

        if (!car) {
          setUnauthorized(true);
          setLoading(false);
          setLoadingBrands(false);
          setLoadingTypes(false);
          return;
        }

        setOriginalCar(car);
        hasHydratedDraftRef.current = false;
        skipNextAutoScheduleRef.current = true;

        const baselinePayload: CarListingDraftPayload = {
          brandId: car.brand_id || '',
          make: car.make,
          model: car.model,
          trim: car.trim || '',
          year: car.year,
          typeId: car.type_id || '',
          bodyType: car.body_type,
          condition: normalizeVehicleCondition(car.condition),
          mileage: String(car.mileage),
          fuelType: car.fuel_type,
          transmission: car.transmission,
          driveType: car.drive_type,
          engine: car.engine || '',
          horsepower: car.horsepower ? String(car.horsepower) : '',
          exteriorColor: car.exterior_color,
          interiorColor: car.interior_color,
          seats: car.seats || 5,
          doors: car.doors || 4,
          price: car.price ? car.price.toLocaleString() : '',
          previousPrice: car.previous_price ? car.previous_price.toLocaleString() : '',
          minimumPrice: car.minimum_price ? car.minimum_price.toLocaleString() : '',
          location: car.location,
          state: car.state,
          description: car.description,
          youtubeUrl: car.youtube_url || '',
          youtubeTitle: '',
          image1Url: car.gallery_image_1_url || '',
          image2Url: car.gallery_image_2_url || '',
          images: getOrderedVehicleImages(car),
        };

        const authUserId = latestSnapshotRef.current.userId || user?.id;
        const draftResult = authUserId
          ? await loadAndReconcileListingDraft({
              userId: authUserId,
              sourceCarId: carId,
              baselineCarUpdatedAt: car.updated_at,
            })
          : null;

        if (!mounted) return;

        const restoredDraft = draftResult?.draft ?? null;
        if (draftResult?.draftId) {
          draftIdRef.current = draftResult.draftId;
        }

        const effectivePayload = restoredDraft ? restoredDraft.payload : baselinePayload;
        const effectiveStep = restoredDraft ? restoredDraft.currentStep : 1;

        // Populate form fields (either restored draft edits or persisted car baseline)
        setBrandId(effectivePayload.brandId || '');
        setMake(effectivePayload.make);
        setModel(effectivePayload.model);
        setTrim(effectivePayload.trim || '');
        setYear(effectivePayload.year);
        setTypeId(effectivePayload.typeId || '');
        setBodyType(effectivePayload.bodyType);
        setCondition(normalizeVehicleCondition(effectivePayload.condition));
        setMileage(effectivePayload.mileage);
        setFuelType(effectivePayload.fuelType);
        setTransmission(effectivePayload.transmission);
        setDriveType(effectivePayload.driveType);
        setEngine(effectivePayload.engine || '');
        setHorsepower(effectivePayload.horsepower || '');
        setExteriorColor(effectivePayload.exteriorColor);
        setInteriorColor(effectivePayload.interiorColor);
        setSeats(effectivePayload.seats || 5);
        setDoors(effectivePayload.doors || 4);
        setPrice(effectivePayload.price);
        setPreviousPrice(effectivePayload.previousPrice);
        setMinimumPrice(effectivePayload.minimumPrice || '');
        setLocation(effectivePayload.location);
        setState(effectivePayload.state);
        setDescription(effectivePayload.description);
        setYoutubeUrl(effectivePayload.youtubeUrl || '');
        setYoutubeTitle(effectivePayload.youtubeTitle || '');
        const restoredImages =
          Array.isArray(effectivePayload.images) && effectivePayload.images.length > 0
            ? effectivePayload.images
            : [effectivePayload.image1Url, effectivePayload.image2Url].filter(
                (u): u is string => Boolean(u && u.trim())
              );
        setImages(restoredImages);
        setCurrentStep(effectiveStep);

        let resolvedBrandId = effectivePayload.brandId || '';
        const resolvedMake = effectivePayload.make || car.make;
        if (brandsResult.status === 'fulfilled') {
          const activeBrands = brandsResult.value;
          setBrands(activeBrands);
          const matchedBrand =
            (effectivePayload.brandId
              ? activeBrands.find((br) => br.id === effectivePayload.brandId)
              : undefined) ||
            activeBrands.find((br) => br.name.toLowerCase() === resolvedMake.toLowerCase());
          if (matchedBrand) {
            setBrandId(matchedBrand.id);
            setMake(matchedBrand.name);
            resolvedBrandId = matchedBrand.id;
          }
        } else {
          console.error('[DealerEditCarPage] Brand / Make load failed:', brandsResult.reason);
          setBrands([]);
          setBrandsError('Unable to load vehicle brands. Please retry.');
        }
        setLoadingBrands(false);

        if (typesResult.status === 'fulfilled') {
          const activeTypes = typesResult.value;
          setBodyTypes(activeTypes);
          const resolvedBodyType = effectivePayload.bodyType || car.body_type;
          const matchedType =
            (effectivePayload.typeId
              ? activeTypes.find((ty) => ty.id === effectivePayload.typeId)
              : undefined) ||
            activeTypes.find((ty) => ty.name.toLowerCase() === resolvedBodyType.toLowerCase());
          if (matchedType) {
            setTypeId(matchedType.id);
            setBodyType(matchedType.name);
          }
        } else {
          console.error('[DealerEditCarPage] Vehicle Type load failed:', typesResult.reason);
          setBodyTypes([]);
          setTypesError('Unable to load vehicle types. Please retry.');
        }
        setLoadingTypes(false);

        if (restoredDraft && authUserId) {
          autosaveControllerRef.current.seedSavedHash(
            effectiveStep,
            restoredDraft.payload,
            draftResult?.needsBackgroundSync ? null : restoredDraft.updatedAt
          );
          setRestoredNotice(
            `Unsaved edits restored (Step ${effectiveStep} of ${CAR_LISTING_TOTAL_STEPS}).`
          );
          if (draftResult?.needsBackgroundSync) {
            void autosaveControllerRef.current.flushNow({
              draftId: draftIdRef.current,
              userId: authUserId,
              dealerId: dealerAccount.dealerId,
              sourceCarId: carId,
              currentStep: effectiveStep,
              payload: restoredDraft.payload,
            });
          }
        } else {
          autosaveControllerRef.current.seedSavedHash(1, baselinePayload, null);
        }

        hasHydratedDraftRef.current = true;
        setLoading(false);

        // Load models for resolved make
        setLoadingModels(true);
        const modelList = await modelService.getModelsByBrand(resolvedMake, resolvedBrandId || undefined);
        if (mounted) {
          setModels(modelList);
          setLoadingModels(false);
        }
      } catch (e) {
        console.error('[DealerEditCarPage] Unexpected error loading vehicle for editing:', e);
        if (mounted) {
          setUnauthorized(true);
          setLoading(false);
          setLoadingBrands(false);
          setLoadingTypes(false);
          setLoadingModels(false);
        }
      }
    }

    loadCarAndMetadata();
    return () => {
      mounted = false;
    };
  }, [carId, dealerAccount?.dealerId]);

  // Debounced autosave whenever any listing field changes
  useEffect(() => {
    if (!hasHydratedDraftRef.current || !user?.id || isPublishingRef.current) return;
    if (skipNextAutoScheduleRef.current) {
      skipNextAutoScheduleRef.current = false;
      return;
    }

    autosaveControllerRef.current.scheduleSave({
      draftId: draftIdRef.current,
      userId: user.id,
      dealerId: dealerAccount?.dealerId || null,
      sourceCarId: carId,
      currentStep,
      payload: buildDraftPayload(),
    });
  }, [user?.id, dealerAccount?.dealerId, carId, currentStep, buildDraftPayload]);

  // Immediate flush when uploaded gallery URLs change after initial hydration
  const prevMediaUrlsRef = useRef<{ hydrated: boolean; serialized: string }>({
    hydrated: false,
    serialized: '',
  });
  useEffect(() => {
    const serialized = images.join('|');
    if (!hasHydratedDraftRef.current || !user?.id || isPublishingRef.current) {
      prevMediaUrlsRef.current = { hydrated: false, serialized };
      return;
    }
    if (!prevMediaUrlsRef.current.hydrated) {
      prevMediaUrlsRef.current = { hydrated: true, serialized };
      return;
    }
    if (prevMediaUrlsRef.current.serialized !== serialized) {
      prevMediaUrlsRef.current = { hydrated: true, serialized };
      void autosaveControllerRef.current.flushNow({
        draftId: draftIdRef.current,
        userId: user.id,
        dealerId: dealerAccount?.dealerId || null,
        sourceCarId: carId,
        currentStep,
        payload: buildDraftPayload(),
      });
    }
  }, [images, user?.id, dealerAccount?.dealerId, carId, currentStep, buildDraftPayload]);

  // Immediate save on tab switch (visibilitychange hidden), pagehide, and reconnect retry
  useEffect(() => {
    const flushLatest = () => {
      const snap = latestSnapshotRef.current;
      if (!hasHydratedDraftRef.current || isPublishingRef.current || !snap.userId) return;
      void autosaveControllerRef.current.flushNow({
        draftId: draftIdRef.current,
        userId: snap.userId,
        dealerId: snap.dealerId,
        sourceCarId: carId,
        currentStep: snap.currentStep,
        payload: snap.payload,
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushLatest();
      } else if (
        document.visibilityState === 'visible' &&
        autosaveControllerRef.current.getState().isOfflinePending
      ) {
        flushLatest();
      }
    };

    const handlePageHide = () => {
      flushLatest();
    };

    const handleOnline = () => {
      if (autosaveControllerRef.current.getState().isOfflinePending) {
        flushLatest();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('online', handleOnline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('online', handleOnline);
    };
  }, [carId]);

  const handleStepChange = useCallback(
    (nextStep: number, scrollIntoView = true) => {
      const clamped = Math.min(CAR_LISTING_TOTAL_STEPS, Math.max(1, nextStep));
      if (scrollIntoView) {
        sectionRefs.current[clamped]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (clamped === currentStep) return;
      setCurrentStep(clamped);
      const snap = latestSnapshotRef.current;
      if (hasHydratedDraftRef.current && !isPublishingRef.current && snap.userId) {
        void autosaveControllerRef.current.flushNow({
          draftId: draftIdRef.current,
          userId: snap.userId,
          dealerId: snap.dealerId,
          sourceCarId: carId,
          currentStep: clamped,
          payload: snap.payload,
        });
      }
    },
    [carId, currentStep]
  );

  const handleRetryAutosave = useCallback(() => {
    const snap = latestSnapshotRef.current;
    if (!snap.userId) return;
    void autosaveControllerRef.current.flushNow({
      draftId: draftIdRef.current,
      userId: snap.userId,
      dealerId: snap.dealerId,
      sourceCarId: carId,
      currentStep: snap.currentStep,
      payload: snap.payload,
    });
  }, [carId]);

  const handleDiscardEditDraft = useCallback(async () => {
    if (!originalCar) return;
    const authUserId = user?.id;
    skipNextAutoScheduleRef.current = true;
    if (authUserId) {
      const cleanupRes = await cleanupCarListingDraftAfterPublish({
        userId: authUserId,
        draftId: draftIdRef.current,
        sourceCarId: carId,
      });
      draftIdRef.current = cleanupRes.nextDraftId;
    }

    const baselinePayload: CarListingDraftPayload = {
      brandId: originalCar.brand_id || '',
      make: originalCar.make,
      model: originalCar.model,
      trim: originalCar.trim || '',
      year: originalCar.year,
      typeId: originalCar.type_id || '',
      bodyType: originalCar.body_type,
      condition: normalizeVehicleCondition(originalCar.condition),
      mileage: String(originalCar.mileage),
      fuelType: originalCar.fuel_type,
      transmission: originalCar.transmission,
      driveType: originalCar.drive_type,
      engine: originalCar.engine || '',
      horsepower: originalCar.horsepower ? String(originalCar.horsepower) : '',
      exteriorColor: originalCar.exterior_color,
      interiorColor: originalCar.interior_color,
      seats: originalCar.seats || 5,
      doors: originalCar.doors || 4,
      price: originalCar.price ? originalCar.price.toLocaleString() : '',
      previousPrice: originalCar.previous_price ? originalCar.previous_price.toLocaleString() : '',
      minimumPrice: originalCar.minimum_price ? originalCar.minimum_price.toLocaleString() : '',
      location: originalCar.location,
      state: originalCar.state,
      description: originalCar.description,
      youtubeUrl: originalCar.youtube_url || '',
      youtubeTitle: '',
      image1Url: originalCar.gallery_image_1_url || '',
      image2Url: originalCar.gallery_image_2_url || '',
      images: getOrderedVehicleImages(originalCar),
    };

    autosaveControllerRef.current.reset();
    autosaveControllerRef.current.seedSavedHash(1, baselinePayload, null);

    setBrandId(baselinePayload.brandId);
    setMake(baselinePayload.make);
    setModel(baselinePayload.model);
    setTrim(baselinePayload.trim);
    setYear(baselinePayload.year);
    setTypeId(baselinePayload.typeId);
    setBodyType(baselinePayload.bodyType);
    setCondition(baselinePayload.condition);
    setMileage(baselinePayload.mileage);
    setFuelType(baselinePayload.fuelType);
    setTransmission(baselinePayload.transmission);
    setDriveType(baselinePayload.driveType);
    setEngine(baselinePayload.engine);
    setHorsepower(baselinePayload.horsepower);
    setExteriorColor(baselinePayload.exteriorColor);
    setInteriorColor(baselinePayload.interiorColor);
    setSeats(baselinePayload.seats);
    setDoors(baselinePayload.doors);
    setPrice(baselinePayload.price);
    setPreviousPrice(baselinePayload.previousPrice);
    setMinimumPrice(baselinePayload.minimumPrice || '');
    setLocation(baselinePayload.location);
    setState(baselinePayload.state);
    setDescription(baselinePayload.description);
    setYoutubeUrl(baselinePayload.youtubeUrl);
    setYoutubeTitle('');
    setImages(baselinePayload.images || []);
    setCurrentStep(1);
    setRestoredNotice(null);
  }, [carId, originalCar, user?.id]);

  // Derive YouTube video ID in real-time
  useEffect(() => {
    if (youtubeUrl) {
      const vidId = extractYouTubeVideoId(youtubeUrl);
      setDerivedVideoId(vidId || '');
    } else {
      setDerivedVideoId('');
    }
  }, [youtubeUrl]);

  const handleBrandChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedId = e.target.value;
    const seq = ++modelRequestSeqRef.current;

    // Clear dependent model selection immediately
    setModels([]);
    setModel('');

    if (!selectedId) {
      setBrandId('');
      setMake('');
      setLoadingModels(false);
      return;
    }

    const selected = brands.find((b) => b.id === selectedId);
    if (!selected) {
      if (selectedId.startsWith('__legacy__:')) {
        setBrandId('');
        setMake(selectedId.slice('__legacy__:'.length));
      }
      return;
    }

    setBrandId(selected.id);
    setMake(selected.name);
    setLoadingModels(true);

    try {
      const modelList = await modelService.getModelsByBrand(selected.name, selected.id);
      if (modelRequestSeqRef.current !== seq) return;
      setModels(modelList);
      setModel(modelList.length > 0 ? modelList[0] : '');
    } catch (err) {
      console.error('[DealerEditCarPage] Error loading models on brand change:', err);
      if (modelRequestSeqRef.current === seq) {
        setModels([]);
        setModel('');
      }
    } finally {
      if (modelRequestSeqRef.current === seq) {
        setLoadingModels(false);
      }
    }
  };

  const handleBodyTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedId = e.target.value;
    if (!selectedId) {
      setTypeId('');
      setBodyType('');
      return;
    }
    if (selectedId.startsWith('__legacy__:')) {
      setTypeId('');
      setBodyType(selectedId.slice('__legacy__:'.length));
      return;
    }
    const found = bodyTypes.find((t) => t.id === selectedId);
    if (found) {
      setTypeId(found.id);
      setBodyType(found.name);
    }
  };

  const preparePayload = (): DealerCarFormInput => {
    const cleanPrice = Number(price.replace(/[^0-9.]/g, '')) || 0;
    const cleanPrevPrice = previousPrice ? Number(previousPrice.replace(/[^0-9.]/g, '')) : null;
    const cleanMinPrice = minimumPrice ? Number(minimumPrice.replace(/[^0-9.]/g, '')) : null;
    const cleanMileage = Number(mileage.replace(/[^0-9.]/g, '')) || 0;
    const cleanHp = horsepower ? Number(horsepower.replace(/[^0-9.]/g, '')) : null;

    return {
      brand_id: brandId || undefined,
      make: make || 'Vehicle',
      model: model || 'Model',
      trim: trim.trim() || undefined,
      year: Number(year) || 2024,
      type_id: typeId || undefined,
      body_type: bodyType,
      condition: normalizeVehicleCondition(condition),
      mileage: cleanMileage,
      fuel_type: fuelType,
      transmission,
      drive_type: driveType,
      engine: engine.trim() || undefined,
      horsepower: cleanHp,
      exterior_color: exteriorColor.trim() || 'Black',
      interior_color: interiorColor.trim() || 'Black',
      seats: Number(seats) || 5,
      doors: Number(doors) || 4,
      price: cleanPrice,
      previous_price: cleanPrevPrice,
      minimum_price: cleanMinPrice && cleanMinPrice > 0 ? cleanMinPrice : null,
      location: location.trim() || 'Lagos',
      state: state.trim() || 'Lagos',
      description: description.trim(),
      youtube_url: youtubeUrl.trim() || undefined,
      youtube_title: youtubeTitle.trim() || undefined,
      gallery_image_1_url: images[0]?.trim() || undefined,
      gallery_image_2_url: images[1]?.trim() || undefined,
      images,
    };
  };

  const handleSave = async (isDraft: boolean) => {
    if (submitLockRef.current) return;
    if (!dealerAccount?.dealerId) return;

    if (!isDraft && !isApproved) {
      setSubmitError(
        'Your dealership account must be approved by an administrator before publishing vehicles.'
      );
      return;
    }

    if (!isDraft) {
      if (!make.trim()) {
        setSubmitError('Please select a Vehicle Brand / Make.');
        return;
      }
      if (!model.trim()) {
        setSubmitError('Please select or enter a Vehicle Model.');
        return;
      }
      if (!bodyType.trim()) {
        setSubmitError('Please select a Vehicle Type.');
        return;
      }
      if (!price.trim() || Number(price.replace(/[^0-9.]/g, '')) <= 0) {
        setSubmitError('Please specify a valid vehicle price.');
        return;
      }
      if (youtubeUrl.trim() && !derivedVideoId) {
        setSubmitError('The YouTube URL entered is invalid. Clear the field or provide a valid YouTube link.');
        return;
      }
      if (images.length === 0) {
        setSubmitError('Please provide at least one vehicle photo before publishing.');
        return;
      }
    }

    const editPriceVal = Number(price.replace(/[^0-9.]/g, '')) || 0;
    const editMinPriceVal = minimumPrice ? Number(minimumPrice.replace(/[^0-9.]/g, '')) : 0;
    if (editMinPriceVal > 0 && editMinPriceVal > editPriceVal) {
      setSubmitError('Private minimum selling price cannot exceed the vehicle asking price.');
      return;
    }

    submitLockRef.current = true;
    isPublishingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setSubmitLimitReached(false);

    try {
      const payload = preparePayload();
      const res = await dealerVehicleService.updateDealerCar(carId, payload, dealerAccount.dealerId, isDraft);

      if (res.error || !res.car?.id) {
        isPublishingRef.current = false;
        setSubmitError(res.error || 'Unable to save vehicle changes. Please try again.');
        setSubmitLimitReached(res.errorCode === 'LISTING_LIMIT_REACHED');
      } else {
        if (user?.id) {
          const cleanupRes = await cleanupCarListingDraftAfterPublish({
            userId: user.id,
            draftId: draftIdRef.current,
            sourceCarId: carId,
          });
          draftIdRef.current = cleanupRes.nextDraftId;
        }
        if (!isDraft) {
          void carService.getCars().catch(() => {});
        }
        const params = new URLSearchParams({
          updated: res.car.id,
          status: res.car.status,
          title: res.car.title,
        });
        if (res.partialMediaError) {
          params.set('mediaWarning', res.partialMediaError);
        }
        navigate(`/dealer/cars?${params.toString()}`);
      }
    } catch (err) {
      isPublishingRef.current = false;
      console.error('[DealerEditCarPage] Update vehicle exception:', err);
      setSubmitError('Failed to update vehicle. Please try again.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <DealerLayout currentRoute="/dealer/cars/:id/edit" navigate={navigate}>
        <div className="py-20 text-center text-xs text-gray-400">Loading vehicle details...</div>
      </DealerLayout>
    );
  }

  if (unauthorized) {
    return (
      <DealerLayout currentRoute="/dealer/cars/:id/edit" navigate={navigate}>
        <div className="max-w-md mx-auto py-16 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-red-50 text-[#EF233C] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold text-gray-900">Vehicle Not Accessible</h2>
          <p className="text-xs text-gray-500">
            This vehicle either does not exist or does not belong to your authenticated dealership.
          </p>
          <button
            onClick={() => navigate('/dealer/cars')}
            className="px-4 py-2 bg-[#071A2B] text-white text-xs font-bold uppercase rounded-xl"
          >
            Back to My Cars
          </button>
        </div>
      </DealerLayout>
    );
  }

  return (
    <DealerLayout currentRoute="/dealer/cars/:id/edit" navigate={navigate}>
      <div className="max-w-4xl mx-auto space-y-6 pb-12">
        {/* Back Link */}
        <button
          onClick={() => navigate('/dealer/cars')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-gray-900 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to My Cars</span>
        </button>

        {/* Header */}
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[11px] font-bold uppercase tracking-widest text-[#EF233C] bg-red-50 border border-red-200 px-2.5 py-0.5 rounded-full">
                Listing Editor
              </span>
              <span className="text-xs text-gray-400">·</span>
              <span className="text-xs font-semibold text-gray-600 uppercase tracking-wider">
                Current Status: {originalCar?.status}
              </span>
            </div>
            <h1 className="text-2xl font-extrabold text-[#071A2B] tracking-tight">
              Edit: {buildVehicleModelTitle(originalCar?.make, originalCar?.model) || originalCar?.title}
            </h1>
            <p className="text-xs text-gray-500 mt-0.5">
              Modify permitted vehicle specifications, update pricing, or refresh video walkarounds.
            </p>
          </div>
          <DraftAutosaveStatusBadge autosaveState={autosaveState} onRetrySave={handleRetryAutosave} />
        </div>

        <DraftAutosaveStatusBar
          autosaveState={autosaveState}
          currentStep={currentStep}
          onSelectStep={(step) => handleStepChange(step, true)}
          onRetrySave={handleRetryAutosave}
          restoredNotice={restoredNotice}
          onDismissRestoredNotice={() => setRestoredNotice(null)}
          onDiscardDraft={() => void handleDiscardEditDraft()}
          discardLabel="Reset to Saved Vehicle"
        />

        {!isApproved && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-3">
            <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 leading-relaxed">
              <p className="font-bold">
                {approvalStatus === 'disapproved'
                  ? 'Dealership Account Disapproved for Listing'
                  : 'Dealership Account Pending Admin Approval'}
              </p>
              <p className="mt-0.5">
                You can update draft notes on existing listings, but publishing vehicles is disabled until Admin approves your dealership account.
              </p>
            </div>
          </div>
        )}

        {subscriptionOverview &&
          subscriptionOverview.usage.isAtLimit &&
          (originalCar?.status === 'DRAFT' || originalCar?.status === 'ARCHIVED') && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-[#EF233C] shrink-0 mt-0.5" />
                <div className="text-xs text-amber-950 space-y-0.5">
                  <p className="font-bold">
                    Upgrade Required to Publish This {originalCar.status} Vehicle
                  </p>
                  <p>
                    Your dealership is at its {subscriptionOverview.usage.usedListings} /{' '}
                    {subscriptionOverview.usage.listingLimit} listing limit ({subscriptionOverview.currentPlan.name}). Saving as Draft remains available, or upgrade your plan to publish live.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/dealer/subscription-plans')}
                className="px-3.5 py-2 rounded-xl bg-[#EF233C] hover:bg-[#D90429] text-white text-xs font-bold uppercase tracking-wider shrink-0 transition"
              >
                Upgrade Plan
              </button>
            </div>
          )}

        {subscriptionOverview &&
          !(
            subscriptionOverview.usage.isAtLimit &&
            (originalCar?.status === 'DRAFT' || originalCar?.status === 'ARCHIVED')
          ) && (
            <div className="p-3.5 rounded-2xl bg-white border border-gray-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-gray-700">
                <CreditCard className="w-4 h-4 text-[#071A2B] shrink-0" />
                <span>
                  <strong>{subscriptionOverview.currentPlan.name}</strong> ·{' '}
                  <span className="tabular-nums font-bold text-[#071A2B]">
                    {subscriptionOverview.usage.usedListings} /{' '}
                    {subscriptionOverview.usage.listingLimit}
                  </span>{' '}
                  qualifying listings used
                </span>
              </div>
              <button
                type="button"
                onClick={() => navigate('/dealer/subscription-plans')}
                className="text-xs font-bold text-[#071A2B] hover:text-[#EF233C] transition shrink-0"
              >
                Manage Subscription →
              </button>
            </div>
          )}

        {submitError && (
          <div className="p-4 rounded-2xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 flex-1 min-w-0">
              <AlertCircle className="w-5 h-5 text-[#EF233C] shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-xs text-red-800 font-semibold leading-relaxed">{submitError}</p>
              </div>
            </div>
            {submitLimitReached && (
              <button
                type="button"
                onClick={() => navigate('/dealer/subscription-plans')}
                className="px-4 py-2 rounded-xl bg-[#EF233C] hover:bg-[#D90429] text-white text-xs font-bold uppercase tracking-wider shrink-0 transition"
              >
                Upgrade Subscription Plan
              </button>
            )}
          </div>
        )}

        {/* FORM BLOCKS */}
        <div className="space-y-6">
          {/* SECTION 1: VEHICLE DETAILS */}
          <div
            ref={(el) => {
              sectionRefs.current[1] = el;
            }}
            onFocusCapture={() => handleStepChange(1, false)}
            className={`bg-white rounded-3xl p-6 sm:p-8 border shadow-sm space-y-5 transition ${
              currentStep === 1 ? 'border-[#071A2B]/30' : 'border-gray-200'
            }`}
          >
            <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
              <CarFront className="w-5 h-5 text-[#EF233C]" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-gray-900">
                1. Vehicle Details
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Brand / Make <span className="text-[#EF233C]">*</span>
                </label>
                <select
                  aria-label="Brand / Make"
                  value={brandId || (make ? `__legacy__:${make}` : '')}
                  onChange={handleBrandChange}
                  disabled={loadingBrands}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C] disabled:opacity-60"
                >
                  <option value="">
                    {loadingBrands
                      ? 'Loading brands...'
                      : brandsError
                      ? 'Failed to load brands'
                      : brands.length === 0
                      ? 'No active brands available'
                      : 'Select Brand / Make'}
                  </option>
                  {make && !brands.some((b) => b.id === brandId || b.name.toLowerCase() === make.toLowerCase()) && (
                    <option value={`__legacy__:${make}`}>{make}</option>
                  )}
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                {brandsError && (
                  <p className="mt-1 text-[11px] text-[#EF233C] flex items-center justify-between gap-2">
                    <span className="truncate">{brandsError}</span>
                    <button
                      type="button"
                      onClick={() => reloadDropdownOptions()}
                      className="font-bold underline shrink-0"
                    >
                      Retry
                    </button>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Model <span className="text-[#EF233C]">*</span>
                </label>
                {loadingModels ? (
                  <div className="h-10 px-3 bg-gray-50 border border-gray-200 rounded-xl flex items-center text-xs text-gray-400">
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-2" /> Loading models...
                  </div>
                ) : models.length > 0 ? (
                  <select
                    aria-label="Model"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                  >
                    <option value="">Select Model</option>
                    {model && !models.includes(model) && (
                      <option value={model}>{model}</option>
                    )}
                    {models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="e.g. Camry, RX350, GLE450"
                    className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Variant / Trim
                </label>
                <input
                  type="text"
                  value={trim}
                  onChange={(e) => setTrim(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Year
                </label>
                <select
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                >
                  {Array.from({ length: 22 }, (_, i) => 2026 - i).map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Vehicle Type <span className="text-[#EF233C]">*</span>
                </label>
                <select
                  aria-label="Vehicle Type"
                  value={typeId || (bodyType ? `__legacy__:${bodyType}` : '')}
                  onChange={handleBodyTypeChange}
                  disabled={loadingTypes}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C] disabled:opacity-60"
                >
                  <option value="">
                    {loadingTypes
                      ? 'Loading vehicle types...'
                      : typesError
                      ? 'Failed to load vehicle types'
                      : bodyTypes.length === 0
                      ? 'No active vehicle types available'
                      : 'Select Vehicle Type'}
                  </option>
                  {bodyType &&
                    !bodyTypes.some((t) => t.id === typeId || t.name.toLowerCase() === bodyType.toLowerCase()) && (
                      <option value={`__legacy__:${bodyType}`}>{bodyType}</option>
                    )}
                  {bodyTypes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                {typesError && (
                  <p className="mt-1 text-[11px] text-[#EF233C] flex items-center justify-between gap-2">
                    <span className="truncate">{typesError}</span>
                    <button
                      type="button"
                      onClick={() => reloadDropdownOptions()}
                      className="font-bold underline shrink-0"
                    >
                      Retry
                    </button>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Condition
                </label>
                <select
                  value={condition}
                  onChange={(e) => setCondition(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                >
                  <option value="Foreign Used">Foreign Used (Tokunbo)</option>
                  <option value="Nigerian Used">Nigerian Used</option>
                  <option value="Brand New">Brand New</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Mileage (km)
                </label>
                <input
                  type="text"
                  value={mileage}
                  onChange={(e) => setMileage(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Fuel Type
                </label>
                <select
                  value={fuelType}
                  onChange={(e) => setFuelType(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                >
                  <option value="Petrol">Petrol</option>
                  <option value="Diesel">Diesel</option>
                  <option value="Hybrid">Hybrid</option>
                  <option value="Electric">Electric</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Transmission
                </label>
                <select
                  value={transmission}
                  onChange={(e) => setTransmission(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                >
                  <option value="Automatic">Automatic</option>
                  <option value="Manual">Manual</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Drive Type
                </label>
                <select
                  value={driveType}
                  onChange={(e) => setDriveType(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                >
                  <option value="AWD">AWD (All-Wheel Drive)</option>
                  <option value="4WD">4WD (Four-Wheel Drive)</option>
                  <option value="FWD">FWD (Front-Wheel Drive)</option>
                  <option value="RWD">RWD (Rear-Wheel Drive)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Engine
                </label>
                <input
                  type="text"
                  value={engine}
                  onChange={(e) => setEngine(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Horsepower (HP)
                </label>
                <input
                  type="text"
                  value={horsepower}
                  onChange={(e) => setHorsepower(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Exterior Color
                </label>
                <input
                  type="text"
                  value={exteriorColor}
                  onChange={(e) => setExteriorColor(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Interior Color
                </label>
                <input
                  type="text"
                  value={interiorColor}
                  onChange={(e) => setInteriorColor(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>
            </div>
          </div>

          {/* SECTION 2: PRICING */}
          <div
            ref={(el) => {
              sectionRefs.current[2] = el;
            }}
            onFocusCapture={() => handleStepChange(2, false)}
            className={`bg-white rounded-3xl p-6 sm:p-8 border shadow-sm space-y-4 transition ${
              currentStep === 2 ? 'border-[#071A2B]/30' : 'border-gray-200'
            }`}
          >
            <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
              <DollarSign className="w-5 h-5 text-[#EF233C]" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-gray-900">
                2. Pricing
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Price (NGN) <span className="text-[#EF233C]">*</span>
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-xs font-bold text-gray-500">
                    ₦
                  </span>
                  <input
                    type="text"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    required
                    className="w-full h-10 pl-8 pr-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-bold text-gray-900 focus:outline-none focus:border-[#EF233C]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Previous Price (NGN)
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-xs font-bold text-gray-500">
                    ₦
                  </span>
                  <input
                    type="text"
                    value={previousPrice}
                    onChange={(e) => setPreviousPrice(e.target.value)}
                    className="w-full h-10 pl-8 pr-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-semibold text-gray-600 focus:outline-none focus:border-[#EF233C]"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Private Minimum Selling Price (Floor Price, NGN){' '}
                  <span className="text-gray-400 font-normal lowercase">
                    (confidential — never displayed to buyers)
                  </span>
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-xs font-bold text-gray-500">
                    ₦
                  </span>
                  <input
                    type="text"
                    value={minimumPrice}
                    onChange={(e) => setMinimumPrice(e.target.value)}
                    placeholder="e.g. 42,500,000 (used privately to guide AI bargaining)"
                    className="w-full h-10 pl-8 pr-3 text-xs bg-amber-50/40 border border-amber-200 rounded-xl font-semibold text-gray-800 focus:outline-none focus:border-[#071A2B]"
                  />
                </div>
              </div>
            </div>

            {/* DEALER PRICING INTELLIGENCE LIVE PREVIEW */}
            {priceCalc && priceCalc.applicable && (
              <div className="p-4 rounded-2xl bg-gradient-to-r from-red-50/70 to-slate-50 border border-red-100 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-[#EF233C]" />
                    <span className="text-xs font-bold text-gray-900 font-display">
                      Pricing Intelligence · {priceCalc.ruleName || 'Commission Tier'}
                    </span>
                  </div>
                  <span className="text-[11px] font-extrabold text-[#EF233C] bg-red-100/70 border border-red-200 px-2.5 py-0.5 rounded-full">
                    {priceCalc.commissionPercentage}% Success Fee
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-gray-200/60 text-xs">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-gray-500 block">
                      Estimated MANIFOLD Fee
                    </span>
                    <span className="font-extrabold text-gray-800 text-sm">
                      ₦{priceCalc.estimatedCommission.toLocaleString()}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-gray-500 block">
                      Estimated Dealership Net Proceeds
                    </span>
                    <span className="font-extrabold text-emerald-600 text-sm">
                      ₦{priceCalc.estimatedDealerProceeds.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <PriceIntelligenceCard
              mode="dealer"
              carId={carId}
              make={make}
              model={model}
              year={year}
              trim={trim}
              condition={condition}
              mileage={Number(mileage.replace(/[^0-9.]/g, '')) || undefined}
              location={location}
              askingPrice={Number(price.replace(/[^0-9.]/g, '')) || undefined}
            />
          </div>

          {/* SECTION 3: LOCATION */}
          <div
            ref={(el) => {
              sectionRefs.current[3] = el;
            }}
            onFocusCapture={() => handleStepChange(3, false)}
            className={`bg-white rounded-3xl p-6 sm:p-8 border shadow-sm space-y-4 transition ${
              currentStep === 3 ? 'border-[#071A2B]/30' : 'border-gray-200'
            }`}
          >
            <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
              <MapPin className="w-5 h-5 text-[#EF233C]" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-gray-900">
                3. Location
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Location / Area
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  State
                </label>
                <select
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                >
                  <option value="Lagos">Lagos</option>
                  <option value="Abuja (FCT)">Abuja (FCT)</option>
                  <option value="Rivers">Rivers</option>
                  <option value="Oyo">Oyo</option>
                  <option value="Edo">Edo</option>
                </select>
              </div>
            </div>
          </div>

          {/* SECTION 4: DESCRIPTION */}
          <div
            ref={(el) => {
              sectionRefs.current[4] = el;
            }}
            onFocusCapture={() => handleStepChange(4, false)}
            className={`bg-white rounded-3xl p-6 sm:p-8 border shadow-sm space-y-4 transition ${
              currentStep === 4 ? 'border-[#071A2B]/30' : 'border-gray-200'
            }`}
          >
            <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
              <FileText className="w-5 h-5 text-[#EF233C]" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-gray-900">
                4. Description
              </h2>
            </div>

            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full p-3.5 text-xs bg-gray-50 border border-gray-200 rounded-xl font-normal text-gray-800 focus:outline-none focus:border-[#EF233C] leading-relaxed"
            />

            <DealerListingAiPanel
              carId={carId}
              make={make}
              model={model}
              trim={trim}
              year={year}
              bodyType={bodyType}
              condition={condition}
              mileage={Number(mileage.replace(/[^0-9.]/g, '')) || undefined}
              transmission={transmission}
              fuelType={fuelType}
              driveType={driveType}
              engine={engine}
              horsepower={horsepower ? Number(horsepower.replace(/[^0-9.]/g, '')) || null : null}
              exteriorColor={exteriorColor}
              interiorColor={interiorColor}
              seats={seats}
              doors={doors}
              price={Number(price.replace(/[^0-9.]/g, '')) || undefined}
              previousPrice={previousPrice ? Number(previousPrice.replace(/[^0-9.]/g, '')) || null : null}
              location={location}
              state={state}
              currentDescription={description}
              onApplyDescription={setDescription}
            />
          </div>

          {/* SECTION 5: VIDEO-FIRST (OPTIONAL) */}
          <div
            ref={(el) => {
              sectionRefs.current[5] = el;
            }}
            onFocusCapture={() => handleStepChange(5, false)}
            className={`bg-white rounded-3xl p-6 sm:p-8 border shadow-sm space-y-5 transition ${
              currentStep === 5 ? 'border-[#071A2B]/30' : 'border-gray-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <Video className="w-5 h-5 text-[#EF233C]" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-gray-900">
                  5. Video Review <span className="text-gray-400 font-normal normal-case">(Optional — attach or update anytime)</span>
                </h2>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded">
                Optional
              </span>
            </div>

            <DealerVideoMarketingNotice compact />

            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                YouTube Video URL <span className="text-gray-400 font-normal lowercase">(optional)</span>
              </label>
              <input
                type="url"
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... (optional)"
                className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
              />
            </div>

            {derivedVideoId ? (
              <div className="relative aspect-video rounded-xl overflow-hidden bg-black max-w-md mx-auto">
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${derivedVideoId}`}
                  title="YouTube video preview"
                  className="w-full h-full border-0"
                  allowFullScreen
                />
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-gray-50 border border-dashed border-gray-200 text-center text-xs text-gray-500">
                No YouTube video linked yet. Buyers see a clean <strong>&ldquo;Video loading...&rdquo;</strong> status until you paste a video link here.
              </div>
            )}
          </div>

          {/* SECTION 6: VEHICLE PHOTO GALLERY (UP TO 8 PHOTOS) */}
          <div
            ref={(el) => {
              sectionRefs.current[6] = el;
            }}
            onFocusCapture={() => handleStepChange(6, false)}
            className={`bg-white rounded-3xl p-6 sm:p-8 border shadow-sm space-y-4 transition ${
              currentStep === 6 ? 'border-[#071A2B]/30' : 'border-gray-200'
            }`}
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-[#EF233C]" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-gray-900">
                  6. Vehicle Photo Gallery (Up to 8 Photos)
                </h2>
              </div>
              <span className="text-[11px] font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-red-100 text-[#EF233C]">
                {images.length} / 8 Photos
              </span>
            </div>

            <DealerPhotoGallery
              dealerId={dealerAccount?.dealerId || originalCar?.dealer_id || 'dealer'}
              vehicleId={carId}
              mode="edit"
              images={images}
              onChangeImages={setImages}
              disabled={submitting}
            />
          </div>

          {/* ACTIONS */}
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="space-y-1.5">
              <DraftAutosaveStatusBadge autosaveState={autosaveState} onRetrySave={handleRetryAutosave} />
              <p className="text-xs text-gray-500">
                Save Changes keeps drafts private. Publish Vehicle makes your listing live on MANIFOLD immediately.
              </p>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => handleSave(true)}
                disabled={submitting}
                className="flex-1 sm:flex-initial px-5 py-3 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold uppercase rounded-xl transition flex items-center justify-center gap-2"
              >
                <Save className="w-4 h-4" />
                <span>Save Changes</span>
              </button>

              <button
                type="button"
                onClick={() => handleSave(false)}
                disabled={submitting || !isApproved}
                title={!isApproved ? 'Admin approval required before publishing' : undefined}
                className="flex-1 sm:flex-initial px-6 py-3 bg-[#EF233C] hover:bg-[#D90429] text-white text-xs font-bold uppercase rounded-xl transition flex items-center justify-center gap-2 shadow-lg shadow-red-900/30 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : !isApproved ? (
                  <Lock className="w-4 h-4" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>{isApproved ? 'Publish Vehicle' : 'Approval Required'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </DealerLayout>
  );
};
