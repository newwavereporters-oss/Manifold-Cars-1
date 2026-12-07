import React, { useState, useEffect, useRef, useCallback } from 'react';
import { DealerLayout } from '../../components/dealer/DealerLayout';
import { useDealerAuth } from '../../context/DealerAuthContext';
import {
  dealerVehicleService,
  DealerCarFormInput,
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
import { extractYouTubeVideoId, getYouTubeThumbnailUrl } from '../../utils/youtube';
import {
  buildVehicleModelTitle,
  generateUuid,
  normalizeVehicleCondition,
} from '../../utils/carMedia';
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
  CheckCircle2,
  Eye,
  X,
  Upload,
  Info,
  ArrowLeft,
  TrendingUp,
  Lock,
  Clock,
  XCircle,
  Phone,
  Building2,
  LayoutDashboard,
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

interface DealerAddCarPageProps {
  navigate: (route: string) => void;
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

  // Form State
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

  // Pricing
  const [price, setPrice] = useState('');
  const [previousPrice, setPreviousPrice] = useState('');
  const [minimumPrice, setMinimumPrice] = useState('');

  // Location
  const [location, setLocation] = useState('Lekki Phase 1');
  const [state, setState] = useState('Lagos');

  // Description
  const [description, setDescription] = useState('');

  // Video-First (YouTube)
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [youtubeTitle, setYoutubeTitle] = useState('');
  const [derivedVideoId, setDerivedVideoId] = useState('');

  // Two Image Gallery (2 images maximum)
  const [image1Url, setImage1Url] = useState('');
  const [image2Url, setImage2Url] = useState('');

  // UI States
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitLimitReached, setSubmitLimitReached] = useState(false);
  const [subscriptionOverview, setSubscriptionOverview] =
    useState<DealerSubscriptionOverview | null>(null);
  const [showReviewModal, setShowReviewModal] = useState(false);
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
  const sectionRefs = useRef<Record<number, HTMLDivElement | null>>({});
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
      image1Url,
      image2Url,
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
      image1Url,
      image2Url,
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

  // Load Active Brands (from public.car_brand_inventory) & Vehicle Types (from public.car_types) independently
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
      const activeBrands = brandsResult.value;
      setBrands(activeBrands);
      if (activeBrands.length === 0) {
        console.warn('[DealerAddCarPage] public.car_brand_inventory returned 0 active brands.');
      }
    } else {
      console.error('[DealerAddCarPage] Brand / Make load failed:', brandsResult.reason);
      setBrands([]);
      setBrandsError('Unable to load vehicle brands. Please retry.');
    }
    setLoadingBrands(false);

    if (typesResult.status === 'fulfilled') {
      const activeTypes = typesResult.value;
      setBodyTypes(activeTypes);
      if (activeTypes.length === 0) {
        console.warn('[DealerAddCarPage] public.car_types returned 0 active vehicle types.');
      }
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
        setImage1Url(p.image1Url || '');
        setImage2Url(p.image2Url || '');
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
  }, [user?.id]);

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
  const prevMediaUrlsRef = useRef({ image1Url: '', image2Url: '' });
  useEffect(() => {
    if (!hasHydratedDraftRef.current || !user?.id || isPublishingRef.current) {
      prevMediaUrlsRef.current = { image1Url, image2Url };
      return;
    }
    if (
      prevMediaUrlsRef.current.image1Url !== image1Url ||
      prevMediaUrlsRef.current.image2Url !== image2Url
    ) {
      prevMediaUrlsRef.current = { image1Url, image2Url };
      void autosaveControllerRef.current.flushNow({
        draftId: draftIdRef.current,
        userId: user.id,
        dealerId: dealerAccount?.dealerId || null,
        sourceCarId: null,
        currentStep,
        payload: buildDraftPayload(),
      });
    }
  }, [image1Url, image2Url, user?.id, dealerAccount?.dealerId, currentStep, buildDraftPayload]);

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
  }, []);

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
    setImage1Url('');
    setImage2Url('');
    setCurrentStep(1);
    setRestoredNotice(null);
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
        if (mounted) {
          setModels([]);
        }
      } finally {
        if (mounted) setLoadingModels(false);
      }
    }

    loadModels();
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
      gallery_image_1_url: image1Url.trim() || undefined,
      gallery_image_2_url: image2Url.trim() || undefined,
    };
  };

  // Section 22: SAVE DRAFT (incomplete information allowed)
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
    const draftPriceVal = Number(price.replace(/[^0-9.]/g, '')) || 0;
    const draftMinPriceVal = minimumPrice ? Number(minimumPrice.replace(/[^0-9.]/g, '')) : 0;
    if (draftMinPriceVal > 0 && draftMinPriceVal > draftPriceVal) {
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

  // Section 21 & 23: VALIDATE AND OPEN REVIEW SUMMARY
  const handleInitiateReview = () => {
    if (submitLockRef.current) return;
    setSubmitError(null);
    if (!isApproved) {
      setSubmitError('Dealership approval is required before submitting vehicles.');
      return;
    }

    if (!brandId || !make.trim()) {
      setSubmitError('Vehicle Brand / Make is required.');
      return;
    }
    if (!model.trim()) {
      setSubmitError('Vehicle Model is required.');
      return;
    }
    if (!typeId || !bodyType.trim()) {
      setSubmitError('Vehicle Type is required.');
      return;
    }
    const parsedAskingVal = Number(price.replace(/[^0-9.]/g, '')) || 0;
    if (!price.trim() || parsedAskingVal <= 0) {
      setSubmitError('Please enter a valid retail price (NGN).');
      return;
    }
    const parsedMinVal = minimumPrice ? Number(minimumPrice.replace(/[^0-9.]/g, '')) : 0;
    if (parsedMinVal > 0 && parsedMinVal > parsedAskingVal) {
      setSubmitError('Private minimum selling price cannot exceed the vehicle asking price.');
      return;
    }
    if (!description.trim() || description.trim().length < 20) {
      setSubmitError('Please provide a detailed vehicle description (at least 20 characters).');
      return;
    }
    if (youtubeUrl.trim() && !derivedVideoId) {
      setSubmitError('The YouTube URL entered is invalid. Clear the field or provide a valid YouTube link.');
      return;
    }
    if (!image1Url.trim() && !image2Url.trim()) {
      setSubmitError('Please attach at least one vehicle photo (Front Exterior recommended) before submitting.');
      return;
    }

    setShowReviewModal(true);
  };

  // Section 23: SUBMIT VEHICLE FOR REVIEW
  const handleConfirmSubmitForReview = async () => {
    if (submitLockRef.current) return;
    if (!isApproved) {
      setSubmitError('Dealership approval is required before submitting vehicles.');
      return;
    }
    if (!dealerAccount?.dealerId) {
      setSubmitError('Dealership authorization missing.');
      return;
    }

    submitLockRef.current = true;
    isPublishingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setSubmitLimitReached(false);

    try {
      const payload = preparePayload();
      const res = await dealerVehicleService.createDealerCar(payload, dealerAccount.dealerId, false);

      if (res.error || !res.car?.id) {
        isPublishingRef.current = false;
        setSubmitError(res.error || 'Unable to publish vehicle. Please try again.');
        setSubmitLimitReached(res.errorCode === 'LISTING_LIMIT_REACHED');
        setShowReviewModal(false);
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
        setShowReviewModal(false);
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
      console.error('[DealerAddCarPage] Publish vehicle exception:', err);
      setSubmitError('Failed to publish vehicle. Please try again.');
      setShowReviewModal(false);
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
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-gray-900 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Dealer Dashboard</span>
          </button>

          <div className="bg-white rounded-3xl border border-gray-200 shadow-sm p-8 sm:p-10 text-center space-y-5">
            <div
              className={`w-16 h-16 rounded-2xl mx-auto flex items-center justify-center border ${
                isDisapproved
                  ? 'bg-red-50 border-red-200 text-[#EF233C]'
                  : 'bg-amber-50 border-amber-200 text-amber-600'
              }`}
            >
              {isDisapproved ? <XCircle className="w-8 h-8" /> : <Clock className="w-8 h-8" />}
            </div>

            <div className="space-y-2">
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider border ${
                  isDisapproved
                    ? 'bg-red-50 border-red-200 text-[#EF233C]'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  {isDisapproved ? 'Listing Disapproved by Admin' : 'Pending Admin Approval'}
                </span>
              </div>

              <h1 className="text-2xl font-extrabold text-[#071A2B] tracking-tight">
                Dealership Approval Required to List Cars
              </h1>

              <p className="text-xs sm:text-sm text-gray-600 leading-relaxed max-w-lg mx-auto">
                {isDisapproved
                  ? `Your dealership account (${businessName}) is currently disapproved for vehicle listing. You still have full access to your dealer dashboard and business profile, and car listing will unlock once an administrator approves your account.`
                  : `Your dealership account (${businessName}) has dashboard access, but vehicle listing is locked until an administrator reviews and approves your account.`}
              </p>
            </div>

            {dealerAccount.approvalNotes && (
              <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 text-left text-xs text-gray-700 max-w-lg mx-auto">
                <span className="font-bold uppercase text-[10px] tracking-wider text-gray-500 block mb-1">
                  Administrator Note
                </span>
                <p>{dealerAccount.approvalNotes}</p>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('/dealer/dashboard')}
                className="w-full sm:w-auto px-5 py-3 bg-[#071A2B] hover:bg-[#0B2239] text-white text-xs font-bold uppercase tracking-wider rounded-xl transition inline-flex items-center justify-center gap-2"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>Return to Dealer Dashboard</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/dealer/business-profile')}
                className="w-full sm:w-auto px-5 py-3 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold uppercase tracking-wider rounded-xl transition inline-flex items-center justify-center gap-2"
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
                className="w-full sm:w-auto px-5 py-3 bg-[#25D366] hover:bg-[#1ebe5d] text-slate-950 text-xs font-extrabold uppercase tracking-wider rounded-xl transition inline-flex items-center justify-center gap-2"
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

  return (
    <DealerLayout currentRoute="/dealer/cars/new" navigate={navigate}>
      <div className="max-w-4xl mx-auto space-y-6 pb-12">
        {/* Back Link */}
        <button
          onClick={() => navigate('/dealer/cars')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-gray-900 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to My Cars</span>
        </button>

        {/* Section 12 Title & Supporting text */}
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="text-[11px] font-bold uppercase tracking-widest text-[#EF233C] bg-red-50 border border-red-200 px-2.5 py-0.5 rounded-full">
                Automotive Listing Engine
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#071A2B] tracking-tight">
              List a Vehicle
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-gray-500">
              Present your vehicle professionally to serious buyers on MANIFOLD.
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
          onDiscardDraft={() => void handleDiscardRestoredDraft()}
        />

        {subscriptionOverview && (
          <div
            className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              subscriptionOverview.usage.isAtLimit
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-white border-gray-200 text-gray-800 shadow-sm'
            }`}
          >
            <div className="flex items-start gap-3">
              {subscriptionOverview.usage.isAtLimit ? (
                <AlertTriangle className="w-5 h-5 text-[#EF233C] shrink-0 mt-0.5" />
              ) : (
                <CreditCard className="w-5 h-5 text-[#071A2B] shrink-0 mt-0.5" />
              )}
              <div className="text-xs space-y-0.5">
                <p className="font-extrabold text-[#071A2B]">
                  {subscriptionOverview.currentPlan.name} ·{' '}
                  <span className="tabular-nums">
                    {subscriptionOverview.usage.usedListings} /{' '}
                    {subscriptionOverview.usage.listingLimit}
                  </span>{' '}
                  Qualifying Listings Used
                </p>
                <p className="text-[11px] opacity-85">
                  {subscriptionOverview.usage.isAtLimit
                    ? 'You have reached your publishing allowance (SOLD vehicles count while DRAFT and ARCHIVED do not). You can save this vehicle as a Draft now, or upgrade to publish immediately.'
                    : `${subscriptionOverview.usage.remainingListings} qualifying listing ${
                        subscriptionOverview.usage.remainingListings === 1 ? 'slot' : 'slots'
                      } remaining.`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/dealer/subscription-plans')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider shrink-0 transition ${
                subscriptionOverview.usage.isAtLimit
                  ? 'bg-[#EF233C] hover:bg-[#D90429] text-white'
                  : 'bg-[#071A2B] hover:bg-[#0B2239] text-white'
              }`}
            >
              {subscriptionOverview.usage.isAtLimit ? 'Upgrade Plan' : 'View Plans'}
            </button>
          </div>
        )}

        {submitError && (
          <div className="p-4 rounded-2xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in">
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

        {/* FORM CONTAINER */}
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
              {/* Brand (Dynamic) */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Brand / Make <span className="text-[#EF233C]">*</span>
                </label>
                <select
                  aria-label="Brand / Make"
                  value={brandId}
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
                      onClick={() => loadDropdownOptions()}
                      className="font-bold underline shrink-0"
                    >
                      Retry
                    </button>
                  </p>
                )}
                {!loadingBrands && !brandsError && brands.length === 0 && (
                  <p className="mt-1 text-[11px] text-amber-700">
                    No active brands found in inventory.
                  </p>
                )}
              </div>

              {/* Model (Dynamic based on Brand) */}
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
                    placeholder={brandId ? 'e.g. Camry, RX350, GLE450' : 'Select a brand or enter model'}
                    className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                  />
                )}
              </div>

              {/* Variant / Trim */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Variant / Trim
                </label>
                <input
                  type="text"
                  value={trim}
                  onChange={(e) => setTrim(e.target.value)}
                  placeholder="e.g. Platinum, F-Sport, AMG Line"
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              {/* Year */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Year <span className="text-[#EF233C]">*</span>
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

              {/* Vehicle Type (Dynamic) */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Vehicle Type <span className="text-[#EF233C]">*</span>
                </label>
                <select
                  aria-label="Vehicle Type"
                  value={typeId}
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
                      onClick={() => loadDropdownOptions()}
                      className="font-bold underline shrink-0"
                    >
                      Retry
                    </button>
                  </p>
                )}
                {!loadingTypes && !typesError && bodyTypes.length === 0 && (
                  <p className="mt-1 text-[11px] text-amber-700">
                    No active vehicle types found.
                  </p>
                )}
              </div>

              {/* Condition */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Condition <span className="text-[#EF233C]">*</span>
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

              {/* Mileage */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Mileage (km) <span className="text-[#EF233C]">*</span>
                </label>
                <input
                  type="text"
                  value={mileage}
                  onChange={(e) => setMileage(e.target.value)}
                  placeholder="e.g. 45000"
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              {/* Fuel Type */}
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

              {/* Transmission */}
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

              {/* Drive Type */}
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

              {/* Engine */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Engine
                </label>
                <input
                  type="text"
                  value={engine}
                  onChange={(e) => setEngine(e.target.value)}
                  placeholder="e.g. 3.5L V6, 2.0L Turbo"
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              {/* Horsepower */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Horsepower (HP)
                </label>
                <input
                  type="text"
                  value={horsepower}
                  onChange={(e) => setHorsepower(e.target.value)}
                  placeholder="e.g. 295"
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              {/* Exterior Color */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Exterior Color <span className="text-[#EF233C]">*</span>
                </label>
                <input
                  type="text"
                  value={exteriorColor}
                  onChange={(e) => setExteriorColor(e.target.value)}
                  placeholder="e.g. Pearl White, Obsidian Black"
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              {/* Interior Color */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Interior Color <span className="text-[#EF233C]">*</span>
                </label>
                <input
                  type="text"
                  value={interiorColor}
                  onChange={(e) => setInteriorColor(e.target.value)}
                  placeholder="e.g. Tan Leather, Black Leather"
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              {/* Seats & Doors */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Seats & Doors
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={seats}
                    onChange={(e) => setSeats(Number(e.target.value))}
                    className="h-10 px-2 text-xs bg-gray-50 border border-gray-200 rounded-xl text-gray-800"
                  >
                    {[2, 4, 5, 7, 8].map((s) => (
                      <option key={s} value={s}>
                        {s} Seats
                      </option>
                    ))}
                  </select>
                  <select
                    value={doors}
                    onChange={(e) => setDoors(Number(e.target.value))}
                    className="h-10 px-2 text-xs bg-gray-50 border border-gray-200 rounded-xl text-gray-800"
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
          </div>

          {/* SECTION 2: PRICING (Section 14) */}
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
                    placeholder="45,000,000"
                    required
                    className="w-full h-10 pl-8 pr-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-bold text-gray-900 focus:outline-none focus:border-[#EF233C]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Previous Price <span className="text-gray-400 font-normal lowercase">(optional for price drops)</span>
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-xs font-bold text-gray-500">
                    ₦
                  </span>
                  <input
                    type="text"
                    value={previousPrice}
                    onChange={(e) => setPreviousPrice(e.target.value)}
                    placeholder="48,000,000"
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

            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
              <p className="text-[11px] text-gray-500 leading-relaxed">
                Enter competitive market pricing for the Nigerian audience. Note: Dealership commissions and agreements are managed privately by MANIFOLD upon verified transaction closure.
              </p>
            </div>

            <PriceIntelligenceCard
              mode="dealer"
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

          {/* SECTION 3: LOCATION (Section 15) */}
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
                3. Vehicle Location
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Location / Area <span className="text-[#EF233C]">*</span>
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Lekki Phase 1, Victoria Island, Ikeja GRA"
                  required
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  State <span className="text-[#EF233C]">*</span>
                </label>
                <select
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                >
                  <option value="Lagos">Lagos</option>
                  <option value="Abuja (FCT)">Abuja (FCT)</option>
                  <option value="Rivers">Rivers (Port Harcourt)</option>
                  <option value="Oyo">Oyo (Ibadan)</option>
                  <option value="Edo">Edo (Benin City)</option>
                </select>
              </div>
            </div>
          </div>

          {/* SECTION 4: DESCRIPTION (Section 16) */}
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
                4. Vehicle Description
              </h2>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                Detailed Vehicle Description <span className="text-[#EF233C]">*</span>
              </label>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe the vehicle accurately. Mention notable features, condition, service history and anything a serious buyer should know."
                className="w-full p-3.5 text-xs bg-gray-50 border border-gray-200 rounded-xl font-normal text-gray-800 focus:outline-none focus:border-[#EF233C] leading-relaxed"
              />
              <p className="text-[11px] text-gray-400 mt-1">
                Mention key packages, panoramic roof, duty papers status, accident-free history, etc.
              </p>
            </div>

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
              price={Number(price.replace(/[^0-9.]/g, '')) || undefined}
              previousPrice={previousPrice ? Number(previousPrice.replace(/[^0-9.]/g, '')) || null : null}
              location={location}
              state={state}
              currentDescription={description}
              onApplyDescription={setDescription}
            />
          </div>

          {/* SECTION 5: VIDEO-FIRST LISTING (OPTIONAL ON SUBMISSION) */}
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
                  5. Vehicle Video <span className="text-gray-400 font-normal normal-case">(Optional — add now or later)</span>
                </h2>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded">
                Optional for Submission
              </span>
            </div>

            <DealerVideoMarketingNotice />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  YouTube Video URL <span className="text-gray-400 font-normal lowercase">(optional)</span>
                </label>
                <input
                  type="url"
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... (or leave blank and add later)"
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Video Review Title <span className="text-gray-400 font-normal lowercase">(optional)</span>
                </label>
                <input
                  type="text"
                  value={youtubeTitle}
                  onChange={(e) => setYoutubeTitle(e.target.value)}
                  placeholder="e.g. Full Walkaround & Engine Sound Review"
                  className="w-full h-10 px-3 text-xs bg-gray-50 border border-gray-200 rounded-xl font-medium text-gray-800 focus:outline-none focus:border-[#EF233C]"
                />
              </div>
            </div>

            {/* Video Preview */}
            {derivedVideoId ? (
              <div className="p-4 rounded-2xl bg-[#071A2B] text-white space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-widest text-[#EF233C]">
                  Live Video Preview (ID: {derivedVideoId})
                </span>
                <div className="relative aspect-video rounded-xl overflow-hidden bg-black max-w-md mx-auto">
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
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-center text-xs text-amber-800">
                Could not detect a valid YouTube video ID from that link. Clear the field to continue without a video, or paste a standard YouTube URL.
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-gray-50 border border-dashed border-gray-200 text-center text-xs text-gray-500">
                No video added yet — buyers will see your vehicle photo with a clean <strong>&ldquo;Video loading...&rdquo;</strong> status until you add a link later.
              </div>
            )}
          </div>

          {/* SECTION 6: TWO IMAGE GALLERY (Section 18) */}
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
                  6. Vehicle Photo Gallery
                </h2>
              </div>
              <span className="text-[11px] font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-red-100 text-[#EF233C]">
                Up to 2 Photos
              </span>
            </div>

            <DealerPhotoGallery
              dealerId={dealerAccount?.dealerId || 'dealer'}
              vehicleId={submissionAttemptIdRef.current}
              mode="create"
              image1Url={image1Url}
              image2Url={image2Url}
              onChangeImage1={setImage1Url}
              onChangeImage2={setImage2Url}
              disabled={submitting || !isApproved}
            />
          </div>

          {/* ACTIONS: SAVE DRAFT vs PUBLISH VEHICLE */}
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h4 className="text-xs font-bold uppercase text-gray-900 tracking-wider">
                  Publishing Options
                </h4>
                <DraftAutosaveStatusBadge autosaveState={autosaveState} onRetrySave={handleRetryAutosave} />
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Progress autosaves continuously. Drafts remain private to your dealership until you publish.
              </p>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={submitting}
                className="flex-1 sm:flex-initial px-5 py-3 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold uppercase tracking-wider rounded-xl transition flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4 text-gray-600" />
                <span>Save Draft</span>
              </button>

              <button
                type="button"
                onClick={handleInitiateReview}
                disabled={submitting}
                className="flex-1 sm:flex-initial px-6 py-3 bg-[#EF233C] hover:bg-[#D90429] text-white text-xs font-bold uppercase tracking-wider rounded-xl transition flex items-center justify-center gap-2 shadow-lg shadow-red-900/30 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>Publish Vehicle</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* PUBLISH CONFIRMATION MODAL */}
      {/* ============================================================ */}
      {showReviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 shadow-2xl relative animate-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setShowReviewModal(false)}
              className="absolute top-4 right-4 p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 mb-2">
              <span className="text-[10px] font-bold uppercase tracking-widest text-[#EF233C] bg-red-100 px-2.5 py-0.5 rounded-full">
                Listing Summary
              </span>
            </div>

            <h3 className="text-xl font-bold text-gray-900 mb-1">
              Ready to publish vehicle?
            </h3>
            <p className="text-xs text-gray-500 mb-5 leading-relaxed">
              Please verify your listing details before publishing directly to the MANIFOLD marketplace.
            </p>

            <div className="space-y-3 p-4 rounded-2xl bg-gray-50 border border-gray-100 text-xs mb-6">
              <div className="flex justify-between pb-2 border-b border-gray-200">
                <span className="text-gray-500">Listing Title:</span>
                <strong className="text-gray-900">{buildVehicleModelTitle(make, model)}</strong>
              </div>
              <div className="flex justify-between pb-2 border-b border-gray-200">
                <span className="text-gray-500">Year &amp; Variant:</span>
                <strong className="text-gray-900">{year}{trim.trim() ? ` · ${trim.trim()}` : ''}</strong>
              </div>
              <div className="flex justify-between pb-2 border-b border-gray-200">
                <span className="text-gray-500">Price:</span>
                <strong className="text-emerald-700">₦{Number(price.replace(/[^0-9.]/g, '')).toLocaleString()}</strong>
              </div>
              <div className="flex justify-between pb-2 border-b border-gray-200">
                <span className="text-gray-500">Condition & Mileage:</span>
                <strong className="text-gray-900">{condition} · {mileage} km</strong>
              </div>
              <div className="flex justify-between pb-2 border-b border-gray-200">
                <span className="text-gray-500">Location:</span>
                <strong className="text-gray-900">{location}, {state}</strong>
              </div>
              <div className="flex justify-between pb-2 border-b border-gray-200">
                <span className="text-gray-500">YouTube Video:</span>
                <strong className="text-gray-900 truncate max-w-[220px]">
                  {youtubeUrl.trim() ? youtubeUrl.trim() : 'Not added yet (can add later)'}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Static Images:</span>
                <strong className="text-gray-900">
                  {[image1Url.trim(), image2Url.trim()].filter(Boolean).length} Gallery Photo(s) Attached
                </strong>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowReviewModal(false)}
                className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold uppercase rounded-xl transition"
              >
                Back to Edit
              </button>
              <button
                type="button"
                onClick={handleConfirmSubmitForReview}
                disabled={submitting}
                className="flex-1 py-3 bg-[#EF233C] hover:bg-[#D90429] text-white text-xs font-bold uppercase rounded-xl transition flex items-center justify-center gap-2 shadow-lg shadow-red-900/30"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>Confirm & Publish</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </DealerLayout>
  );
};
