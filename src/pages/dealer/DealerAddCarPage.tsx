import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { DealerLayout } from '../../components/dealer/DealerLayout';
import { useDealerAuth } from '../../context/DealerAuthContext';
import {
  dealerVehicleService,
  DealerCarFormInput,
} from '../../services/dealerVehicleService';
import {
  CAR_LISTING_STEPS,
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
import {
  buildVehicleModelTitle,
  generateUuid,
  normalizeVehicleCondition,
} from '../../utils/carMedia';
import { DealerVideoMarketingNotice } from '../../components/dealer/DealerVideoMarketingNotice';
import { DealerPhotoGallery } from '../../components/dealer/DealerPhotoGallery';
import { WatermarkedVehicleImage } from '../../components/WatermarkedVehicleImage';
import {
  Save,
  Send,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Lock,
  Clock,
  XCircle,
  Phone,
  Building2,
  LayoutDashboard,
  CreditCard,
  AlertTriangle,
  Pencil,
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

interface DealerAddCarPageProps {
  navigate: (route: string) => void;
}

interface MissingRequirement {
  step: number;
  label: string;
}

export const DealerAddCarPage: React.FC<DealerAddCarPageProps> = ({ navigate }) => {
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

  // Dynamic Options Loaded from authoritative Supabase tables
  const [brands, setBrands] = useState<CarBrand[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [bodyTypes, setBodyTypes] = useState<BodyTypeCategory[]>([]);
  const [loadingBrands, setLoadingBrands] = useState(true);
  const [loadingTypes, setLoadingTypes] = useState(true);
  const [loadingModels, setLoadingModels] = useState(false);
  const [brandsError, setBrandsError] = useState<string | null>(null);
  const [typesError, setTypesError] = useState<string | null>(null);

  // Step 1: Vehicle Information
  const [brandId, setBrandId] = useState('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [trim, setTrim] = useState('');
  const [year, setYear] = useState<number>(2021);
  const [typeId, setTypeId] = useState('');
  const [bodyType, setBodyType] = useState('');
  const [condition, setCondition] = useState('Foreign Used');
  const [mileage, setMileage] = useState<string>('45000');
  const [fuelType, setFuelType] = useState('Petrol');
  const [transmission, setTransmission] = useState('Automatic');
  const [driveType, setDriveType] = useState('AWD');
  const [engine, setEngine] = useState('3.5L V6');
  const [horsepower, setHorsepower] = useState('');
  const [exteriorColor, setExteriorColor] = useState('Metallic Black');
  const [interiorColor, setInteriorColor] = useState('Black Leather');
  const [seats, setSeats] = useState(5);
  const [doors, setDoors] = useState(4);

  // Step 2: Pricing & Location
  const [price, setPrice] = useState('');
  const [previousPrice, setPreviousPrice] = useState('');
  const [minimumPrice, setMinimumPrice] = useState('');
  const [location, setLocation] = useState('Lekki Phase 1');
  const [state, setState] = useState('Lagos');

  // Step 3: Vehicle Description
  const [description, setDescription] = useState('');

  // Step 4: Photos & Optional Video
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [youtubeTitle, setYoutubeTitle] = useState('');
  const [derivedVideoId, setDerivedVideoId] = useState('');
  const [images, setImages] = useState<string[]>([]);

  // Wizard Navigation & Submission State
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
  const submissionAttemptIdRef = useRef<string>(generateUuid());
  const draftIdRef = useRef<string>(
    user?.id ? getOrCreateStableDraftId({ userId: user.id, sourceCarId: null }) : generateUuid()
  );
  const hasHydratedDraftRef = useRef(false);
  const skipNextAutoScheduleRef = useRef(true);
  const isPublishingRef = useRef(false);
  const stepTopRef = useRef<HTMLDivElement | null>(null);
  const autosaveControllerRef = useRef(
    createCarListingAutosaveController({
      debounceMs: 800,
      onStateChange: (next) => setAutosaveState(next),
    })
  );

  const buildDraftPayload = useCallback(
    (): CarListingDraftPayload => ({
      submissionId: submissionAttemptIdRef.current,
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
          sourceCarId: null,
          currentStep: snap.currentStep,
          payload: snap.payload,
        });
      }
      controller.dispose();
    };
  }, []);

  // Live Dealer Pricing Intelligence calculation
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

  // Load Active Brands & Vehicle Types independently
  const loadDropdownOptions = React.useCallback(async (isMountedCheck?: () => boolean) => {
    setLoadingBrands(true);
    setLoadingTypes(true);
    setBrandsError(null);
    setTypesError(null);

    const [brandsResult, typesResult] = await Promise.allSettled([
      brandService.getActiveBrands(),
      categoryService.getActiveBodyTypes(),
    ]);

    if (isMountedCheck && !isMountedCheck()) return;

    if (brandsResult.status === 'fulfilled') {
      setBrands(brandsResult.value);
    } else {
      console.error('[DealerAddCarPage] Brand / Make load failed:', brandsResult.reason);
      setBrands([]);
      setBrandsError('Unable to load vehicle brands. Please retry.');
    }
    setLoadingBrands(false);

    if (typesResult.status === 'fulfilled') {
      setBodyTypes(typesResult.value);
    } else {
      console.error('[DealerAddCarPage] Vehicle Type load failed:', typesResult.reason);
      setBodyTypes([]);
      setTypesError('Unable to load vehicle types. Please retry.');
    }
    setLoadingTypes(false);
  }, []);

  useEffect(() => {
    let mounted = true;
    loadDropdownOptions(() => mounted);
    return () => {
      mounted = false;
    };
  }, [loadDropdownOptions]);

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

  // Hydrate saved draft from Supabase / timestamp-reconciled cache on mount
  useEffect(() => {
    let mounted = true;
    const authUserId = user?.id;
    if (!authUserId) return;

    async function hydrateDraft(resolvedUserId: string) {
      hasHydratedDraftRef.current = false;
      skipNextAutoScheduleRef.current = true;
      const result = await loadAndReconcileListingDraft({
        userId: resolvedUserId,
        sourceCarId: null,
      });

      if (!mounted) return;
      draftIdRef.current = result.draftId;

      if (result.draft) {
        const p = result.draft.payload;
        if (p.submissionId) {
          submissionAttemptIdRef.current = p.submissionId;
        }
        setBrandId(p.brandId || '');
        setMake(p.make || '');
        setModel(p.model || '');
        setTrim(p.trim || '');
        setYear(p.year || 2021);
        setTypeId(p.typeId || '');
        setBodyType(p.bodyType || '');
        setCondition(p.condition || 'Foreign Used');
        setMileage(p.mileage ?? '45000');
        setFuelType(p.fuelType || 'Petrol');
        setTransmission(p.transmission || 'Automatic');
        setDriveType(p.driveType || 'AWD');
        setEngine(p.engine ?? '3.5L V6');
        setHorsepower(p.horsepower || '');
        setExteriorColor(p.exteriorColor ?? 'Metallic Black');
        setInteriorColor(p.interiorColor ?? 'Black Leather');
        setSeats(p.seats || 5);
        setDoors(p.doors || 4);
        setPrice(p.price || '');
        setPreviousPrice(p.previousPrice || '');
        setMinimumPrice(p.minimumPrice || '');
        setLocation(p.location ?? 'Lekki Phase 1');
        setState(p.state || 'Lagos');
        setDescription(p.description || '');
        setYoutubeUrl(p.youtubeUrl || '');
        setYoutubeTitle(p.youtubeTitle || '');
        const restoredImages =
          Array.isArray(p.images) && p.images.length > 0
            ? p.images
            : [p.image1Url, p.image2Url].filter((u): u is string => Boolean(u && u.trim()));
        setImages(restoredImages);
        setCurrentStep(result.draft.currentStep || 1);

        autosaveControllerRef.current.seedSavedHash(
          result.draft.currentStep,
          result.draft.payload,
          result.needsBackgroundSync ? null : result.draft.updatedAt
        );
        setRestoredNotice(
          `Saved draft restored (Step ${result.draft.currentStep} of ${CAR_LISTING_TOTAL_STEPS}). Continue where you left off.`
        );

        if (result.needsBackgroundSync) {
          void autosaveControllerRef.current.flushNow({
            draftId: result.draftId,
            userId: resolvedUserId,
            dealerId: dealerAccount?.dealerId || null,
            sourceCarId: null,
            currentStep: result.draft.currentStep,
            payload: result.draft.payload,
          });
        }
      }

      hasHydratedDraftRef.current = true;
    }

    void hydrateDraft(authUserId);
    return () => {
      mounted = false;
    };
  }, [user?.id, dealerAccount?.dealerId]);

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
      sourceCarId: null,
      currentStep,
      payload: buildDraftPayload(),
    });
  }, [user?.id, dealerAccount?.dealerId, currentStep, buildDraftPayload]);

  // Immediate flush when uploaded gallery URLs change so Storage URLs never get lost
  const prevMediaUrlsRef = useRef('');
  useEffect(() => {
    const serialized = images.join('|');
    if (!hasHydratedDraftRef.current || !user?.id || isPublishingRef.current) {
      prevMediaUrlsRef.current = serialized;
      return;
    }
    if (prevMediaUrlsRef.current !== serialized) {
      prevMediaUrlsRef.current = serialized;
      void autosaveControllerRef.current.flushNow({
        draftId: draftIdRef.current,
        userId: user.id,
        dealerId: dealerAccount?.dealerId || null,
        sourceCarId: null,
        currentStep,
        payload: buildDraftPayload(),
      });
    }
  }, [images, user?.id, dealerAccount?.dealerId, currentStep, buildDraftPayload]);

  // Immediate save on tab switch (visibilitychange hidden), pagehide, and reconnect retry
  useEffect(() => {
    const flushLatest = () => {
      const snap = latestSnapshotRef.current;
      if (!hasHydratedDraftRef.current || isPublishingRef.current || !snap.userId) return;
      void autosaveControllerRef.current.flushNow({
        draftId: draftIdRef.current,
        userId: snap.userId,
        dealerId: snap.dealerId,
        sourceCarId: null,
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

    const handlePageHide = () => flushLatest();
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
  }, []);

  const handleStepChange = useCallback(
    (nextStep: number, scrollTop = true) => {
      const clamped = Math.min(CAR_LISTING_TOTAL_STEPS, Math.max(1, nextStep));
      setSubmitError(null);
      if (scrollTop) {
        stepTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (clamped === currentStep) return;
      setCurrentStep(clamped);
      const snap = latestSnapshotRef.current;
      if (hasHydratedDraftRef.current && !isPublishingRef.current && snap.userId) {
        void autosaveControllerRef.current.flushNow({
          draftId: draftIdRef.current,
          userId: snap.userId,
          dealerId: snap.dealerId,
          sourceCarId: null,
          currentStep: clamped,
          payload: snap.payload,
        });
      }
    },
    [currentStep]
  );

  const handleRetryAutosave = useCallback(() => {
    const snap = latestSnapshotRef.current;
    if (!snap.userId) return;
    void autosaveControllerRef.current.flushNow({
      draftId: draftIdRef.current,
      userId: snap.userId,
      dealerId: snap.dealerId,
      sourceCarId: null,
      currentStep: snap.currentStep,
      payload: snap.payload,
    });
  }, []);

  const handleDiscardRestoredDraft = useCallback(async () => {
    const authUserId = user?.id;
    skipNextAutoScheduleRef.current = true;
    if (authUserId) {
      const cleanupRes = await cleanupCarListingDraftAfterPublish({
        userId: authUserId,
        draftId: draftIdRef.current,
        sourceCarId: null,
      });
      draftIdRef.current = cleanupRes.nextDraftId;
    }
    submissionAttemptIdRef.current = generateUuid();
    autosaveControllerRef.current.reset();
    setBrandId('');
    setMake('');
    setModel('');
    setTrim('');
    setYear(2021);
    setTypeId('');
    setBodyType('');
    setCondition('Foreign Used');
    setMileage('45000');
    setFuelType('Petrol');
    setTransmission('Automatic');
    setDriveType('AWD');
    setEngine('3.5L V6');
    setHorsepower('');
    setExteriorColor('Metallic Black');
    setInteriorColor('Black Leather');
    setSeats(5);
    setDoors(4);
    setPrice('');
    setPreviousPrice('');
    setMinimumPrice('');
    setLocation('Lekki Phase 1');
    setState('Lagos');
    setDescription('');
    setYoutubeUrl('');
    setYoutubeTitle('');
    setImages([]);
    setCurrentStep(1);
    setRestoredNotice(null);
    setSubmitError(null);
  }, [user?.id]);

  // When Brand / Make changes, dynamically load Models from car_models
  useEffect(() => {
    let mounted = true;
    if (!brandId && !make) {
      setModels([]);
      setLoadingModels(false);
      return;
    }

    async function loadModels() {
      setLoadingModels(true);
      try {
        const modelList = await modelService.getModelsByBrand(make, brandId || undefined);
        if (mounted) {
          setModels(modelList);
          setModel((prev) => {
            if (prev && prev.trim()) return prev;
            return modelList.length > 0 ? modelList[0] : '';
          });
        }
      } catch (err) {
        console.error('[DealerAddCarPage] Error loading models for brand:', { make, brandId, err });
        if (mounted) setModels([]);
      } finally {
        if (mounted) setLoadingModels(false);
      }
    }

    void loadModels();
    return () => {
      mounted = false;
    };
  }, [brandId, make]);

  // Derive YouTube video ID in real-time
  useEffect(() => {
    if (youtubeUrl) {
      const vidId = extractYouTubeVideoId(youtubeUrl);
      setDerivedVideoId(vidId || '');
    } else {
      setDerivedVideoId('');
    }
  }, [youtubeUrl]);

  const handleBrandChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedId = e.target.value;
    setModels([]);
    setModel('');
    if (!selectedId) {
      setBrandId('');
      setMake('');
      return;
    }
    const selected = brands.find((b) => b.id === selectedId);
    if (selected) {
      setBrandId(selected.id);
      setMake(selected.name);
    }
  };

  const handleBodyTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedId = e.target.value;
    if (!selectedId) {
      setTypeId('');
      setBodyType('');
      return;
    }
    const selected = bodyTypes.find((t) => t.id === selectedId);
    if (selected) {
      setTypeId(selected.id);
      setBodyType(selected.name);
    }
  };

  const parsedAskingPrice = Number(price.replace(/[^0-9.]/g, '')) || 0;
  const parsedPreviousPrice = previousPrice
    ? Number(previousPrice.replace(/[^0-9.]/g, '')) || 0
    : 0;
  const parsedMinPrice = minimumPrice
    ? Number(minimumPrice.replace(/[^0-9.]/g, '')) || 0
    : 0;
  const parsedMileage = Number(mileage.replace(/[^0-9.]/g, ''));

  const validateStep = (step: number): string | null => {
    if (step === 1) {
      if (!brandId || !make.trim()) return 'Select a Brand / Make to continue.';
      if (!model.trim()) return 'Enter or select a Vehicle Model to continue.';
      if (!typeId || !bodyType.trim()) return 'Select a Vehicle Type to continue.';
      if (!mileage.trim() || !Number.isFinite(parsedMileage) || parsedMileage < 0) {
        return 'Enter a valid vehicle mileage (km).';
      }
      if (!exteriorColor.trim()) return 'Enter the vehicle exterior color.';
      if (!interiorColor.trim()) return 'Enter the vehicle interior color.';
    }

    if (step === 2) {
      if (!price.trim() || parsedAskingPrice <= 0) {
        return 'Enter a valid asking price (NGN) to continue.';
      }
      if (parsedMinPrice > 0 && parsedMinPrice > parsedAskingPrice) {
        return 'Private minimum selling price cannot exceed the asking price.';
      }
      if (!location.trim()) return 'Enter the vehicle location / area.';
      if (!state.trim()) return 'Select the vehicle state.';
    }

    if (step === 3) {
      if (!description.trim() || description.trim().length < 20) {
        return 'Provide a vehicle description of at least 20 characters before continuing.';
      }
    }

    if (step === 4) {
      if (images.length === 0) {
        return 'Upload at least one vehicle photo (primary cover photo required).';
      }
      if (youtubeUrl.trim() && !derivedVideoId) {
        return 'The YouTube URL entered is invalid. Clear it (video is optional) or paste a valid YouTube link.';
      }
    }

    return null;
  };

  const missingRequirements = useMemo<MissingRequirement[]>(() => {
    const missing: MissingRequirement[] = [];
    if (!brandId || !make.trim()) missing.push({ step: 1, label: 'Brand / Make' });
    if (!model.trim()) missing.push({ step: 1, label: 'Vehicle Model' });
    if (!typeId || !bodyType.trim()) missing.push({ step: 1, label: 'Vehicle Type' });
    if (!mileage.trim() || !Number.isFinite(parsedMileage) || parsedMileage < 0) {
      missing.push({ step: 1, label: 'Mileage (km)' });
    }
    if (!exteriorColor.trim()) missing.push({ step: 1, label: 'Exterior Color' });
    if (!interiorColor.trim()) missing.push({ step: 1, label: 'Interior Color' });
    if (!price.trim() || parsedAskingPrice <= 0) {
      missing.push({ step: 2, label: 'Asking Price (NGN)' });
    }
    if (parsedMinPrice > 0 && parsedMinPrice > parsedAskingPrice) {
      missing.push({ step: 2, label: 'Floor Price must not exceed Asking Price' });
    }
    if (!location.trim() || !state.trim()) {
      missing.push({ step: 2, label: 'Location & State' });
    }
    if (!description.trim() || description.trim().length < 20) {
      missing.push({ step: 3, label: 'Vehicle Description (20+ chars)' });
    }
    if (images.length === 0) {
      missing.push({ step: 4, label: 'At least 1 Vehicle Photo' });
    }
    if (youtubeUrl.trim() && !derivedVideoId) {
      missing.push({ step: 4, label: 'Valid YouTube URL (or clear optional field)' });
    }
    return missing;
  }, [
    brandId,
    make,
    model,
    typeId,
    bodyType,
    mileage,
    parsedMileage,
    exteriorColor,
    interiorColor,
    price,
    parsedAskingPrice,
    parsedMinPrice,
    location,
    state,
    description,
    images.length,
    youtubeUrl,
    derivedVideoId,
  ]);

  const completedSteps = useMemo<number[]>(() => {
    const done: number[] = [];
    for (let s = 1; s <= 4; s += 1) {
      if (!missingRequirements.some((m) => m.step === s)) {
        done.push(s);
      }
    }
    return done;
  }, [missingRequirements]);

  const handleContinueStep = () => {
    const stepErr = validateStep(currentStep);
    if (stepErr) {
      setSubmitError(stepErr);
      stepTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    handleStepChange(currentStep + 1, true);
  };

  const preparePayload = (): DealerCarFormInput => {
    const cleanPrice = Number(price.replace(/[^0-9.]/g, '')) || 0;
    const cleanPrevPrice = previousPrice ? Number(previousPrice.replace(/[^0-9.]/g, '')) : null;
    const cleanMinPrice = minimumPrice ? Number(minimumPrice.replace(/[^0-9.]/g, '')) : null;
    const cleanMileage = Number(mileage.replace(/[^0-9.]/g, '')) || 0;
    const cleanHp = horsepower ? Number(horsepower.replace(/[^0-9.]/g, '')) : null;

    return {
      submissionId: submissionAttemptIdRef.current,
      brand_id: brandId || undefined,
      make: make || 'Vehicle',
      model: model || 'Model',
      trim: trim.trim() || undefined,
      year: Number(year) || 2024,
      type_id: typeId || undefined,
      body_type: bodyType || 'SUV',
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

  const handleSaveDraft = async () => {
    if (submitLockRef.current) return;
    if (!isApproved) {
      setSubmitError('Dealership approval is required before posting listings.');
      return;
    }
    if (!dealerAccount?.dealerId) {
      setSubmitError('Dealer profile not found. Please complete dealership onboarding.');
      return;
    }
    if (youtubeUrl.trim() && !derivedVideoId) {
      setSubmitError('The YouTube URL entered is invalid. Clear the field (video is optional) or provide a valid YouTube link.');
      return;
    }
    if (parsedMinPrice > 0 && parsedMinPrice > parsedAskingPrice) {
      setSubmitError('Private minimum selling price cannot exceed the vehicle asking price.');
      return;
    }

    submitLockRef.current = true;
    isPublishingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const payload = preparePayload();
      const res = await dealerVehicleService.createDealerCar(payload, dealerAccount.dealerId, true);

      if (res.error || !res.car?.id) {
        isPublishingRef.current = false;
        setSubmitError(res.error || 'Unable to save vehicle draft. Please try again.');
      } else {
        if (user?.id) {
          const cleanupRes = await cleanupCarListingDraftAfterPublish({
            userId: user.id,
            draftId: draftIdRef.current,
            sourceCarId: null,
          });
          draftIdRef.current = cleanupRes.nextDraftId;
        }
        submissionAttemptIdRef.current = generateUuid();
        const params = new URLSearchParams({
          created: res.car.id,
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
      console.error('[DealerAddCarPage] Save draft exception:', err);
      setSubmitError('Failed to save vehicle draft. Please try again.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleConfirmSubmitForReview = async () => {
    if (submitLockRef.current) return;
    setSubmitError(null);

    if (!isApproved) {
      setSubmitError('Dealership approval is required before submitting vehicles.');
      return;
    }
    if (!dealerAccount?.dealerId) {
      setSubmitError('Dealership authorization missing.');
      return;
    }

    if (missingRequirements.length > 0) {
      const firstMissing = missingRequirements[0];
      setSubmitError(`Complete required field: ${firstMissing.label} (Step ${firstMissing.step}).`);
      return;
    }

    submitLockRef.current = true;
    isPublishingRef.current = true;
    setSubmitting(true);
    setSubmitLimitReached(false);

    try {
      const payload = preparePayload();
      const res = await dealerVehicleService.createDealerCar(payload, dealerAccount.dealerId, false);

      if (res.error || !res.car?.id) {
        isPublishingRef.current = false;
        setSubmitError(res.error || 'Unable to submit vehicle listing. Please try again.');
        setSubmitLimitReached(res.errorCode === 'LISTING_LIMIT_REACHED');
      } else {
        if (user?.id) {
          const cleanupRes = await cleanupCarListingDraftAfterPublish({
            userId: user.id,
            draftId: draftIdRef.current,
            sourceCarId: null,
          });
          draftIdRef.current = cleanupRes.nextDraftId;
        }
        submissionAttemptIdRef.current = generateUuid();
        void carService.getCars().catch(() => {});
        const params = new URLSearchParams({
          created: res.car.id,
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
      console.error('[DealerAddCarPage] Submit vehicle exception:', err);
      setSubmitError('Failed to submit vehicle listing. Please try again.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  if (dealerAccount && !isApproved) {
    const businessName = dealerAccount.businessName || 'Your Dealership';
    const isDisapproved = approvalStatus === 'disapproved';
    return (
      <DealerLayout currentRoute="/dealer/cars/new" navigate={navigate}>
        <div className="max-w-2xl mx-auto py-8 space-y-6">
          <button
            onClick={() => navigate('/dealer/dashboard')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Dealer Dashboard</span>
          </button>

          <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-10 text-center space-y-5">
            <div
              className={`w-14 h-14 rounded-xl mx-auto flex items-center justify-center border ${
                isDisapproved
                  ? 'bg-red-50 border-red-200 text-[#EF233C]'
                  : 'bg-amber-50 border-amber-200 text-amber-600'
              }`}
            >
              {isDisapproved ? <XCircle className="w-7 h-7" /> : <Clock className="w-7 h-7" />}
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <Lock className="w-3.5 h-3.5" />
                <span>
                  {isDisapproved ? 'Listing Disapproved by Admin' : 'Pending Admin Approval'}
                </span>
              </div>

              <h1 className="text-2xl font-bold text-[#071A2B] tracking-tight">
                Dealership Approval Required to List Cars
              </h1>

              <p className="text-sm text-slate-600 leading-relaxed max-w-lg mx-auto">
                {isDisapproved
                  ? `Your dealership account (${businessName}) is currently disapproved for vehicle listing. You still have full access to your dealer dashboard and business profile, and car listing will unlock once an administrator approves your account.`
                  : `Your dealership account (${businessName}) has dashboard access, but vehicle listing is locked until an administrator reviews and approves your account.`}
              </p>
            </div>

            {dealerAccount.approvalNotes && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-left text-xs text-slate-700 max-w-lg mx-auto">
                <span className="font-semibold text-slate-500 block mb-1">Administrator Note</span>
                <p>{dealerAccount.approvalNotes}</p>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('/dealer/dashboard')}
                className="w-full sm:w-auto px-5 py-2.5 bg-[#071A2B] hover:bg-[#0B2239] text-white text-xs font-semibold rounded-xl transition inline-flex items-center justify-center gap-2"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>Return to Dashboard</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/dealer/business-profile')}
                className="w-full sm:w-auto px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl transition inline-flex items-center justify-center gap-2"
              >
                <Building2 className="w-4 h-4" />
                <span>Review Business Profile</span>
              </button>

              <a
                href={`https://wa.me/2348169664607?text=${encodeURIComponent(
                  `Hello MANIFOLD Admin, please review dealership approval for ${businessName} so we can list vehicles.`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto px-5 py-2.5 bg-[#25D366] hover:bg-[#1ebe5d] text-slate-950 text-xs font-bold rounded-xl transition inline-flex items-center justify-center gap-2"
              >
                <Phone className="w-4 h-4" />
                <span>WhatsApp Admin</span>
              </a>
            </div>
          </div>
        </div>
      </DealerLayout>
    );
  }

  const activeStepMeta =
    CAR_LISTING_STEPS.find((s) => s.step === currentStep) || CAR_LISTING_STEPS[0];
  const nextStepMeta = CAR_LISTING_STEPS.find((s) => s.step === currentStep + 1);
  const inputClass =
    'w-full h-11 px-3.5 text-sm bg-white border border-slate-200 rounded-xl font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#071A2B] transition-colors disabled:opacity-60 disabled:bg-slate-50';
  const labelClass = 'block text-xs font-semibold text-slate-700 mb-1.5';

  return (
    <DealerLayout currentRoute="/dealer/cars/new" navigate={navigate}>
      <div ref={stepTopRef} className="max-w-4xl mx-auto space-y-6 pb-16">
        {/* Top Breadcrumb & Minimalist Page Title */}
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => navigate('/dealer/cars')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#071A2B] transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to My Cars</span>
          </button>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-[#071A2B] tracking-tight">
                List a Vehicle
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                Complete the five guided steps to prepare your vehicle listing for MANIFOLD buyers.
              </p>
            </div>
          </div>
        </div>

        {/* 5-Step Progress Navigation & Autosave Status */}
        <DraftAutosaveStatusBar
          autosaveState={autosaveState}
          currentStep={currentStep}
          completedSteps={completedSteps}
          onSelectStep={(step) => handleStepChange(step, true)}
          onRetrySave={handleRetryAutosave}
          restoredNotice={restoredNotice}
          onDismissRestoredNotice={() => setRestoredNotice(null)}
          onDiscardDraft={() => void handleDiscardRestoredDraft()}
        />

        {/* Subscription Usage Notice */}
        {subscriptionOverview && (
          <div
            className={`px-4 py-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              subscriptionOverview.usage.isAtLimit
                ? 'bg-amber-50/70 border-amber-200 text-amber-950'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {subscriptionOverview.usage.isAtLimit ? (
                <AlertTriangle className="w-4 h-4 text-[#EF233C] shrink-0 mt-0.5" />
              ) : (
                <CreditCard className="w-4 h-4 text-[#071A2B] shrink-0 mt-0.5" />
              )}
              <div className="text-xs space-y-0.5">
                <p className="font-semibold text-[#071A2B]">
                  {subscriptionOverview.currentPlan.name} ·{' '}
                  <span className="tabular-nums">
                    {subscriptionOverview.usage.usedListings} /{' '}
                    {subscriptionOverview.usage.listingLimit}
                  </span>{' '}
                  listing slots used
                </p>
                <p className="text-slate-600">
                  {subscriptionOverview.usage.isAtLimit
                    ? 'Publishing limit reached. You can still save this listing as a draft or upgrade your plan.'
                    : `${subscriptionOverview.usage.remainingListings} qualifying listing ${
                        subscriptionOverview.usage.remainingListings === 1 ? 'slot' : 'slots'
                      } available.`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/dealer/subscription-plans')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold shrink-0 transition cursor-pointer ${
                subscriptionOverview.usage.isAtLimit
                  ? 'bg-[#EF233C] hover:bg-[#D90429] text-white'
                  : 'border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[#071A2B]'
              }`}
            >
              {subscriptionOverview.usage.isAtLimit ? 'Upgrade Plan' : 'Manage Plan'}
            </button>
          </div>
        )}

        {/* Validation / Submission Feedback Banner */}
        {submitError && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 flex-1 min-w-0">
              <AlertCircle className="w-4 h-4 text-[#EF233C] shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm text-red-800 font-medium leading-relaxed">
                {submitError}
              </p>
            </div>
            {submitLimitReached && (
              <button
                type="button"
                onClick={() => navigate('/dealer/subscription-plans')}
                className="px-4 py-2 rounded-lg bg-[#EF233C] hover:bg-[#D90429] text-white text-xs font-semibold shrink-0 transition cursor-pointer"
              >
                Upgrade Plan
              </button>
            )}
          </div>
        )}

        {/* ACTIVE STEP WORKSPACE */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-8">
          {/* Active Step Heading */}
          <div className="pb-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                Step {currentStep} of {CAR_LISTING_TOTAL_STEPS}
              </span>
              <h2 className="text-lg sm:text-xl font-bold text-[#071A2B] mt-0.5">
                {activeStepMeta.label}
              </h2>
            </div>
            <DraftAutosaveStatusBadge autosaveState={autosaveState} onRetrySave={handleRetryAutosave} />
          </div>

          {/* ================================================================ */}
          {/* STEP 1: VEHICLE INFORMATION */}
          {/* ================================================================ */}
          {currentStep === 1 && (
            <div className="space-y-8">
              {/* Group 1: Core Identity */}
              <section className="space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Vehicle Identity
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  <div>
                    <label className={labelClass}>
                      Brand / Make <span className="text-[#EF233C]">*</span>
                    </label>
                    <select
                      aria-label="Brand / Make"
                      value={brandId}
                      onChange={handleBrandChange}
                      disabled={loadingBrands}
                      className={inputClass}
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
                      {brands.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                    {brandsError && (
                      <p className="mt-1.5 text-xs text-[#EF233C] flex items-center justify-between gap-2">
                        <span className="truncate">{brandsError}</span>
                        <button
                          type="button"
                          onClick={() => loadDropdownOptions()}
                          className="font-semibold underline shrink-0"
                        >
                          Retry
                        </button>
                      </p>
                    )}
                  </div>

                  <div>
                    <label className={labelClass}>
                      Model <span className="text-[#EF233C]">*</span>
                    </label>
                    {loadingModels ? (
                      <div className="h-11 px-3.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center text-sm text-slate-400">
                        <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading models...
                      </div>
                    ) : models.length > 0 ? (
                      <select
                        aria-label="Model"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        className={inputClass}
                      >
                        <option value="">Select Model</option>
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
                        placeholder={brandId ? 'e.g. Camry, RX350, GLE450' : 'Select brand first or type model'}
                        className={inputClass}
                      />
                    )}
                  </div>

                  <div>
                    <label className={labelClass}>
                      Variant / Trim <span className="text-slate-400 font-normal">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={trim}
                      onChange={(e) => setTrim(e.target.value)}
                      placeholder="e.g. Platinum, F-Sport, AMG Line"
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className={labelClass}>
                      Year <span className="text-[#EF233C]">*</span>
                    </label>
                    <select
                      aria-label="Year"
                      value={year}
                      onChange={(e) => setYear(Number(e.target.value))}
                      className={inputClass}
                    >
                      {Array.from({ length: 22 }, (_, i) => 2026 - i).map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className={labelClass}>
                      Vehicle Type <span className="text-[#EF233C]">*</span>
                    </label>
                    <select
                      aria-label="Vehicle Type"
                      value={typeId}
                      onChange={handleBodyTypeChange}
                      disabled={loadingTypes}
                      className={inputClass}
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
                      {bodyTypes.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    {typesError && (
                      <p className="mt-1.5 text-xs text-[#EF233C] flex items-center justify-between gap-2">
                        <span className="truncate">{typesError}</span>
                        <button
                          type="button"
                          onClick={() => loadDropdownOptions()}
                          className="font-semibold underline shrink-0"
                        >
                          Retry
                        </button>
                      </p>
                    )}
                  </div>

                  <div>
                    <label className={labelClass}>
                      Condition <span className="text-[#EF233C]">*</span>
                    </label>
                    <select
                      aria-label="Condition"
                      value={condition}
                      onChange={(e) => setCondition(e.target.value)}
                      className={inputClass}
                    >
                      <option value="Foreign Used">Foreign Used (Tokunbo)</option>
                      <option value="Nigerian Used">Nigerian Used</option>
                      <option value="Brand New">Brand New</option>
                    </select>
                  </div>
                </div>
              </section>

              {/* Group 2: Mechanical & Mileage */}
              <section className="pt-6 border-t border-slate-100 space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Mileage &amp; Powertrain
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  <div>
                    <label className={labelClass}>
                      Mileage (km) <span className="text-[#EF233C]">*</span>
                    </label>
                    <input
                      type="text"
                      value={mileage}
                      onChange={(e) => setMileage(e.target.value)}
                      placeholder={condition === 'Brand New' ? '0' : 'e.g. 45000'}
                      className={`${inputClass} tabular-nums`}
                    />
                    {condition === 'Brand New' && (
                      <p className="text-xs text-slate-400 mt-1">Delivery mileage (e.g. 0 km)</p>
                    )}
                  </div>

                  <div>
                    <label className={labelClass}>Fuel Type</label>
                    <select
                      aria-label="Fuel Type"
                      value={fuelType}
                      onChange={(e) => setFuelType(e.target.value)}
                      className={inputClass}
                    >
                      <option value="Petrol">Petrol</option>
                      <option value="Diesel">Diesel</option>
                      <option value="Hybrid">Hybrid</option>
                      <option value="Electric">Electric</option>
                    </select>
                  </div>

                  <div>
                    <label className={labelClass}>Transmission</label>
                    <select
                      aria-label="Transmission"
                      value={transmission}
                      onChange={(e) => setTransmission(e.target.value)}
                      className={inputClass}
                    >
                      <option value="Automatic">Automatic</option>
                      <option value="Manual">Manual</option>
                    </select>
                  </div>

                  <div>
                    <label className={labelClass}>Drive Type</label>
                    <select
                      aria-label="Drive Type"
                      value={driveType}
                      onChange={(e) => setDriveType(e.target.value)}
                      className={inputClass}
                    >
                      <option value="AWD">AWD (All-Wheel Drive)</option>
                      <option value="4WD">4WD (Four-Wheel Drive)</option>
                      <option value="FWD">FWD (Front-Wheel Drive)</option>
                      <option value="RWD">RWD (Rear-Wheel Drive)</option>
                    </select>
                  </div>

                  <div>
                    <label className={labelClass}>
                      {fuelType === 'Electric' ? 'Motor / Battery' : 'Engine'}{' '}
                      <span className="text-slate-400 font-normal">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={engine}
                      onChange={(e) => setEngine(e.target.value)}
                      placeholder={
                        fuelType === 'Electric'
                          ? 'e.g. Dual Motor AWD, 82 kWh'
                          : 'e.g. 3.5L V6, 2.0L Turbo'
                      }
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className={labelClass}>
                      Horsepower (HP) <span className="text-slate-400 font-normal">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={horsepower}
                      onChange={(e) => setHorsepower(e.target.value)}
                      placeholder="e.g. 295"
                      className={`${inputClass} tabular-nums`}
                    />
                  </div>
                </div>
              </section>

              {/* Group 3: Appearance & Cabin */}
              <section className="pt-6 border-t border-slate-100 space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Appearance &amp; Cabin
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  <div>
                    <label className={labelClass}>
                      Exterior Color <span className="text-[#EF233C]">*</span>
                    </label>
                    <input
                      type="text"
                      value={exteriorColor}
                      onChange={(e) => setExteriorColor(e.target.value)}
                      placeholder="e.g. Pearl White, Obsidian Black"
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className={labelClass}>
                      Interior Color <span className="text-[#EF233C]">*</span>
                    </label>
                    <input
                      type="text"
                      value={interiorColor}
                      onChange={(e) => setInteriorColor(e.target.value)}
                      placeholder="e.g. Tan Leather, Black Leather"
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className={labelClass}>Seats &amp; Doors</label>
                    <div className="grid grid-cols-2 gap-3">
                      <select
                        aria-label="Seats"
                        value={seats}
                        onChange={(e) => setSeats(Number(e.target.value))}
                        className={inputClass}
                      >
                        {[2, 4, 5, 7, 8].map((s) => (
                          <option key={s} value={s}>
                            {s} Seats
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Doors"
                        value={doors}
                        onChange={(e) => setDoors(Number(e.target.value))}
                        className={inputClass}
                      >
                        {[2, 4, 5].map((d) => (
                          <option key={d} value={d}>
                            {d} Doors
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* ================================================================ */}
          {/* STEP 2: PRICING & LOCATION */}
          {/* ================================================================ */}
          {currentStep === 2 && (
            <div className="space-y-8">
              <section className="space-y-5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Vehicle Pricing
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className={labelClass}>
                      Asking Price (NGN) <span className="text-[#EF233C]">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-sm font-semibold text-slate-500">
                        ₦
                      </span>
                      <input
                        type="text"
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        placeholder="45,000,000"
                        className={`${inputClass} pl-8 font-bold tabular-nums`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={labelClass}>
                      Previous Price{' '}
                      <span className="text-slate-400 font-normal">(optional price drop badge)</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-sm font-semibold text-slate-500">
                        ₦
                      </span>
                      <input
                        type="text"
                        value={previousPrice}
                        onChange={(e) => setPreviousPrice(e.target.value)}
                        placeholder="48,000,000"
                        className={`${inputClass} pl-8 text-slate-600 tabular-nums`}
                      />
                    </div>
                  </div>
                </div>

                {/* Confidential Floor Price */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#071A2B] inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-slate-500" />
                      <span>Private Minimum Selling Price (Floor Price, NGN)</span>
                    </label>
                    <span className="text-xs text-slate-500">Never shown to buyers</span>
                  </div>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-sm font-semibold text-slate-500">
                      ₦
                    </span>
                    <input
                      type="text"
                      value={minimumPrice}
                      onChange={(e) => setMinimumPrice(e.target.value)}
                      placeholder="e.g. 42,500,000 (confidential negotiation floor)"
                      className={`${inputClass} pl-8 tabular-nums`}
                    />
                  </div>
                </div>

                {/* Live Commission Preview */}
                {priceCalc && priceCalc.applicable && (
                  <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <span className="text-xs font-semibold text-[#071A2B]">
                        Commission Estimate · {priceCalc.ruleName || 'Standard Tier'}
                      </span>
                      <span className="text-xs font-bold text-[#EF233C] tabular-nums">
                        {priceCalc.commissionPercentage}% Success Fee
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <span className="text-xs text-slate-500 block">Estimated MANIFOLD Fee</span>
                        <span className="text-base font-bold text-[#071A2B] tabular-nums">
                          ₦{priceCalc.estimatedCommission.toLocaleString()}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 block">
                          Estimated Dealership Net Proceeds
                        </span>
                        <span className="text-base font-bold text-emerald-700 tabular-nums">
                          ₦{priceCalc.estimatedDealerProceeds.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <PriceIntelligenceCard
                  mode="dealer"
                  make={make}
                  model={model}
                  year={year}
                  trim={trim}
                  condition={condition}
                  mileage={Number(mileage.replace(/[^0-9.]/g, '')) || undefined}
                  location={location}
                  askingPrice={parsedAskingPrice || undefined}
                />
              </section>

              <section className="pt-6 border-t border-slate-200 space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Vehicle Location
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className={labelClass}>
                      Location / Area <span className="text-[#EF233C]">*</span>
                    </label>
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="e.g. Lekki Phase 1, Victoria Island, Ikeja GRA"
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className={labelClass}>
                      State <span className="text-[#EF233C]">*</span>
                    </label>
                    <select
                      aria-label="State"
                      value={state}
                      onChange={(e) => setState(e.target.value)}
                      className={inputClass}
                    >
                      <option value="Lagos">Lagos</option>
                      <option value="Abuja (FCT)">Abuja (FCT)</option>
                      <option value="Rivers">Rivers (Port Harcourt)</option>
                      <option value="Oyo">Oyo (Ibadan)</option>
                      <option value="Edo">Edo (Benin City)</option>
                    </select>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* ================================================================ */}
          {/* STEP 3: VEHICLE DESCRIPTION */}
          {/* ================================================================ */}
          {currentStep === 3 && (
            <DealerListingAiPanel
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
              price={parsedAskingPrice || undefined}
              previousPrice={parsedPreviousPrice || null}
              location={location}
              state={state}
              currentDescription={description}
              onApplyDescription={setDescription}
            />
          )}

          {/* ================================================================ */}
          {/* STEP 4: PHOTOS & VIDEO */}
          {/* ================================================================ */}
          {currentStep === 4 && (
            <div className="space-y-8">
              <section className="space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Vehicle Photos
                </h3>
                <DealerPhotoGallery
                  dealerId={dealerAccount?.dealerId || 'dealer'}
                  vehicleId={submissionAttemptIdRef.current}
                  mode="create"
                  images={images}
                  onChangeImages={setImages}
                  disabled={submitting || !isApproved}
                />
              </section>

              <section className="pt-8 border-t border-slate-200 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#071A2B]">
                      Vehicle Video <span className="text-slate-400 font-normal">(Optional)</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Add a YouTube walkaround link now or skip and attach one anytime later.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className={labelClass}>YouTube Video URL</label>
                    <input
                      type="url"
                      value={youtubeUrl}
                      onChange={(e) => setYoutubeUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className={labelClass}>Video Review Title</label>
                    <input
                      type="text"
                      value={youtubeTitle}
                      onChange={(e) => setYoutubeTitle(e.target.value)}
                      placeholder="e.g. Full Walkaround & Engine Sound Review"
                      className={inputClass}
                    />
                  </div>
                </div>

                {derivedVideoId ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-950 p-3 max-w-lg">
                    <div className="relative aspect-video rounded-lg overflow-hidden bg-black">
                      <iframe
                        src={`https://www.youtube-nocookie.com/embed/${derivedVideoId}`}
                        title="YouTube video preview"
                        className="w-full h-full border-0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>
                  </div>
                ) : youtubeUrl.trim() ? (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                    Unrecognized YouTube link format. Clear the URL field to skip video, or paste a valid YouTube link.
                  </div>
                ) : null}

                <DealerVideoMarketingNotice />
              </section>
            </div>
          )}

          {/* ================================================================ */}
          {/* STEP 5: REVIEW & SUBMIT */}
          {/* ================================================================ */}
          {currentStep === 5 && (
            <div className="space-y-6">
              {missingRequirements.length > 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Complete these required items before submitting your listing</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {missingRequirements.map((item) => (
                      <button
                        key={`${item.step}-${item.label}`}
                        type="button"
                        onClick={() => handleStepChange(item.step, true)}
                        className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 hover:border-[#071A2B] text-xs font-semibold text-amber-950 cursor-pointer transition"
                      >
                        Step {item.step}: {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-emerald-900 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    All required vehicle information, pricing, description, and photos are ready for submission.
                  </span>
                </div>
              )}

              {/* Section 1 Summary: Vehicle Specifications */}
              <div className="rounded-xl border border-slate-200 p-5 space-y-4">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-[#071A2B]">1. Vehicle Specifications</h3>
                  <button
                    type="button"
                    onClick={() => handleStepChange(1, true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#071A2B] hover:text-[#EF233C] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>

                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3 text-xs">
                  <div>
                    <dt className="text-slate-500">Vehicle</dt>
                    <dd className="font-semibold text-[#071A2B] mt-0.5">
                      {make || model ? buildVehicleModelTitle(make || '—', model || '') : 'Not set'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Year &amp; Trim</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {year}{trim.trim() ? ` · ${trim.trim()}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Type &amp; Condition</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5">
                      {bodyType || 'Not selected'} · {condition}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Mileage</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {Number.isFinite(parsedMileage) ? `${parsedMileage.toLocaleString()} km` : 'Not set'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Powertrain</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5">
                      {fuelType} · {transmission} · {driveType}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Colors &amp; Cabin</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5">
                      {exteriorColor || '—'} / {interiorColor || '—'} ({seats} seats)
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Section 2 Summary: Pricing & Location */}
              <div className="rounded-xl border border-slate-200 p-5 space-y-4">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-[#071A2B]">2. Pricing &amp; Location</h3>
                  <button
                    type="button"
                    onClick={() => handleStepChange(2, true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#071A2B] hover:text-[#EF233C] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-3 text-xs">
                  <div>
                    <dt className="text-slate-500">Asking Price</dt>
                    <dd className="font-bold text-[#071A2B] text-sm mt-0.5 tabular-nums">
                      {parsedAskingPrice > 0 ? `₦${parsedAskingPrice.toLocaleString()}` : 'Not entered'}
                    </dd>
                    {parsedPreviousPrice > 0 && (
                      <dd className="text-slate-400 line-through tabular-nums">
                        ₦{parsedPreviousPrice.toLocaleString()}
                      </dd>
                    )}
                  </div>
                  <div>
                    <dt className="text-slate-500">Private Floor Price</dt>
                    <dd className="font-semibold text-slate-800 mt-0.5 tabular-nums">
                      {parsedMinPrice > 0 ? `₦${parsedMinPrice.toLocaleString()} (confidential)` : 'Not set'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Location</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5">
                      {location.trim() || 'Not entered'}, {state}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Section 3 Summary: Description */}
              <div className="rounded-xl border border-slate-200 p-5 space-y-3">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-[#071A2B]">3. Vehicle Description</h3>
                  <button
                    type="button"
                    onClick={() => handleStepChange(3, true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#071A2B] hover:text-[#EF233C] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>

                {description.trim() ? (
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                    {description.trim()}
                  </p>
                ) : (
                  <p className="text-xs text-amber-700">No description entered yet.</p>
                )}
              </div>

              {/* Section 4 Summary: Photos & Video */}
              <div className="rounded-xl border border-slate-200 p-5 space-y-4">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-[#071A2B]">
                    4. Photos &amp; Video{' '}
                    <span className="text-xs font-normal text-slate-500 tabular-nums">
                      ({images.length} of 8 photos)
                    </span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => handleStepChange(4, true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#071A2B] hover:text-[#EF233C] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>

                {images.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                    <div className="sm:col-span-5 relative aspect-[16/10] rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                      <WatermarkedVehicleImage
                        src={images[0]}
                        alt="Primary vehicle listing cover"
                        className="w-full h-full"
                        imgClassName="w-full h-full object-cover"
                        watermarkSize="md"
                      />
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#071A2B]/90 text-white text-[11px] font-semibold">
                        Primary Cover
                      </span>
                    </div>

                    <div className="sm:col-span-7 space-y-3">
                      {images.length > 1 && (
                        <div className="grid grid-cols-4 gap-2">
                          {images.slice(1).map((url, idx) => (
                            <div
                              key={`${url}-${idx}`}
                              className="aspect-[4/3] rounded-lg overflow-hidden border border-slate-200 bg-slate-100"
                            >
                              <WatermarkedVehicleImage
                                src={url}
                                alt={`Gallery photo ${idx + 2}`}
                                className="w-full h-full"
                                imgClassName="w-full h-full object-cover"
                                watermarkSize="sm"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                      <p className="text-xs text-slate-500">
                        YouTube Video:{' '}
                        <span className="font-medium text-slate-800">
                          {youtubeUrl.trim() ? youtubeUrl.trim() : 'Not added (optional)'}
                        </span>
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-amber-700">No photos uploaded yet.</p>
                )}
              </div>
            </div>
          )}

          {/* CONSISTENT STEP FOOTER NAVIGATION */}
          <div className="pt-6 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {currentStep > 1 && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleStepChange(currentStep - 1, true)}
                  className="h-11 px-5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Previous</span>
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={() => void handleSaveDraft()}
                disabled={submitting}
                className="h-11 px-5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>Save as Draft</span>
              </button>

              {currentStep < CAR_LISTING_TOTAL_STEPS ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleContinueStep}
                  className="h-11 px-6 rounded-xl bg-[#071A2B] hover:bg-[#0B2239] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
                >
                  <span>Continue{nextStepMeta ? `: ${nextStepMeta.label}` : ''}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleConfirmSubmitForReview()}
                  disabled={submitting || missingRequirements.length > 0}
                  className="h-11 px-6 rounded-xl bg-[#EF233C] hover:bg-[#D90429] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Submitting...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      <span>Submit Vehicle Listing</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </DealerLayout>
  );
};
