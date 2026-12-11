import React, { useState, useEffect } from 'react';
import {
  Car as CarIcon,
  Shield,
  ShieldCheck,
  Compass,
  Video,
  LogOut,
  ExternalLink,
  Plus,
  CheckCircle2,
  AlertCircle,
  Eye,
  TrendingUp,
  FileCheck,
  Users,
  Search,
  DollarSign,
  ChevronRight,
  Filter,
  Copy,
  Archive,
  Trash2,
  Edit,
  Image as ImageIcon,
  Play,
  X,
  Star,
  Database,
  Building2,
  Layers,
  Tag,
  CheckCircle,
  Phone,
  Mail,
  Calendar,
  Award,
  RefreshCw,
  BadgeDollarSign,
  Calculator,
  Percent,
  Loader2,
  Globe,
  Sparkles,
  ShieldAlert,
  Megaphone,
  Flag,
  CreditCard,
} from 'lucide-react';
import { AdminMarketIntelligenceView } from '../../components/admin/AdminMarketIntelligenceView';
import { AdminAiControlCentreView } from '../../components/admin/AdminAiControlCentreView';
import { AdminModerationView } from '../../components/admin/AdminModerationView';
import { AdminGamePlayersView } from '../../components/admin/AdminGamePlayersView';
import { AdminBillboardView } from '../../components/admin/AdminBillboardView';
import { AdminMissionsView } from '../../components/admin/AdminMissionsView';
import { AdminDealersView } from '../../components/admin/AdminDealersView';
import { AdminDealerManagement } from '../../components/admin/AdminDealerManagement';
import { AdminSubscriptionsView } from '../../components/admin/AdminSubscriptionsView';
import { WatermarkedVehicleImage } from '../../components/WatermarkedVehicleImage';
import { useAuth } from '../../context/AuthContext';
import { FORMAT_CURRENCY, FORMAT_NUMBER } from '../../utils/formatters';
import { Car, CarBrand, BodyTypeCategory } from '../../types';
import { carService } from '../../services/carService';
import {
  videoBlogService,
  type VideoBlogCreateInput,
  type VideoBlogPost,
} from '../../services/videoBlogService';
import { parseVideoBlogUrl } from '../../utils/videoBlog';
import { getOrderedVehicleImages, MAX_VEHICLE_IMAGES } from '../../utils/carMedia';
import { brandService } from '../../services/brandService';
import { modelService } from '../../services/modelService';
import { categoryService } from '../../services/categoryService';
import {
  dealerService,
  DealerFullRecord,
  AdminDealerDirectoryResult,
} from '../../services/dealerService';
import { inquiryService, InquiryRecord, InquiryDetailedStatus } from '../../services/inquiryService';
import { carHuntService, CarHuntRequestRecord } from '../../services/carHuntService';
import { inspectionService, InspectionRecord } from '../../services/inspectionService';
import { salesService, SaleRecord, CommissionRecord } from '../../services/salesService';
import {
  buyerEngagementService,
  DealerNegotiationRecord,
} from '../../services/buyerEngagementService';
import {
  commissionService,
  CommissionRule,
  CommissionCalculationResult,
} from '../../services/commissionService';
import { checkIsSupabaseConfigured } from '../../lib/supabase';
import { CarForm } from '../../components/admin/CarForm';
import { MediaVideoModal } from '../../components/admin/MediaVideoModal';
import { SupabaseSettingsModal } from '../../components/admin/SupabaseSettingsModal';
import { ManifoldBrandMark } from '../../components/ManifoldBrandMark';

export type AdminTabType =
  | 'inventory'
  | 'concierge'
  | 'inspections'
  | 'media'
  | 'brands'
  | 'models'
  | 'types'
  | 'dealers'
  | 'dealer-management'
  | 'sales'
  | 'commissions'
  | 'intelligence'
  | 'ai-control'
  | 'players'
  | 'moderation'
  | 'billboards'
  | 'missions'
  | 'subscriptions'
  | 'settings';

interface AdminDashboardPageProps {
  navigate: (route: string) => void;
  activeRoute?: string;
  defaultTab?: AdminTabType;
}

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({
  navigate,
  activeRoute = '/admin',
  defaultTab = 'inventory',
}) => {
  const { user, signOut } = useAuth();

  // Resolve initial tab based on URL route
  const getTabFromRoute = (route: string): AdminTabType => {
    if (route.startsWith('/admin/brands')) return 'brands';
    if (route.startsWith('/admin/models')) return 'models';
    if (route.startsWith('/admin/types')) return 'types';
    if (route.startsWith('/admin/dealer-management')) return 'dealer-management';
    if (route.startsWith('/admin/dealers')) return 'dealers';
    if (route.startsWith('/admin/media')) return 'media';
    if (route.startsWith('/admin/enquiries')) return 'concierge';
    if (route.startsWith('/admin/inspections')) return 'inspections';
    if (route.startsWith('/admin/commissions') || route.startsWith('/admin/commission-rules')) return 'commissions';
    if (route.startsWith('/admin/sales')) return 'sales';
    if (route.startsWith('/admin/market-intelligence') || route.startsWith('/admin/intelligence')) return 'intelligence';
    if (route.startsWith('/admin/ai-control') || route.startsWith('/admin/ai')) return 'ai-control';
    if (route.startsWith('/admin/players') || route.startsWith('/admin/game-players')) return 'players';
    if (route.startsWith('/admin/moderation')) return 'moderation';
    if (route.startsWith('/admin/billboards')) return 'billboards';
    if (route.startsWith('/admin/missions')) return 'missions';
    if (route.startsWith('/admin/subscriptions')) return 'subscriptions';
    if (route.startsWith('/admin/settings')) return 'settings';
    return defaultTab;
  };

  const [activeTab, setActiveTab] = useState<AdminTabType>(() => getTabFromRoute(activeRoute));

  useEffect(() => {
    setActiveTab(getTabFromRoute(activeRoute));
    if (activeRoute === '/admin/cars/new') {
      setShowAddCarModal(true);
    }
  }, [activeRoute]);

  // Tab change handler that keeps URL in sync
  const handleTabChange = (tab: AdminTabType) => {
    setActiveTab(tab);
    const routeMap: Record<AdminTabType, string> = {
      inventory: '/admin/cars',
      concierge: '/admin/enquiries',
      inspections: '/admin/inspections',
      media: '/admin/media',
      brands: '/admin/brands',
      models: '/admin/models',
      types: '/admin/types',
      dealers: '/admin/dealers',
      'dealer-management': '/admin/dealer-management',
      sales: '/admin/sales',
      commissions: '/admin/commissions',
      intelligence: '/admin/market-intelligence',
      'ai-control': '/admin/ai-control',
      players: '/admin/players',
      moderation: '/admin/moderation',
      billboards: '/admin/billboards',
      missions: '/admin/missions',
      subscriptions: '/admin/subscriptions',
      settings: '/admin/settings',
    };
    navigate(routeMap[tab]);
  };

  // State from authoritative Supabase Services
  const [inventoryList, setInventoryList] = useState<Car[]>([]);
  const [mediaList, setMediaList] = useState<VideoBlogPost[]>([]);
  const [inquiries, setInquiries] = useState<InquiryRecord[]>([]);
  const [carHunts, setCarHunts] = useState<CarHuntRequestRecord[]>([]);
  const [inspections, setInspections] = useState<InspectionRecord[]>([]);
  const [brands, setBrands] = useState<CarBrand[]>([]);
  const [bodyTypes, setBodyTypes] = useState<BodyTypeCategory[]>([]);
  const [dealers, setDealers] = useState<DealerFullRecord[]>([]);
  const [dealerDirectory, setDealerDirectory] = useState<AdminDealerDirectoryResult>({
    accounts: [],
    migrationRequired: false,
  });
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [commissions, setCommissions] = useState<CommissionRecord[]>([]);
  const [adminNegotiations, setAdminNegotiations] = useState<DealerNegotiationRecord[]>([]);

  // Commission Control State (Phase 4 Requirement)
  const [commissionRules, setCommissionRules] = useState<CommissionRule[]>([]);
  const [testPrice, setTestPrice] = useState<string>('35,000,000');
  const [calcResult, setCalcResult] = useState<CommissionCalculationResult | null>(null);
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [editingRule, setEditingRule] = useState<CommissionRule | null>(null);
  const [ruleFormName, setRuleFormName] = useState('');
  const [ruleFormMinPrice, setRuleFormMinPrice] = useState('');
  const [ruleFormMaxPrice, setRuleFormMaxPrice] = useState('');
  const [ruleFormNoMax, setRuleFormNoMax] = useState(false);
  const [ruleFormPercentage, setRuleFormPercentage] = useState('1.5');
  const [ruleFormFixedFee, setRuleFormFixedFee] = useState('0');
  const [ruleFormIsActive, setRuleFormIsActive] = useState(true);
  const [savingRule, setSavingRule] = useState(false);

  // Search & Filter states
  const [searchTerm, setSearchTerm] = useState('');
  const [mediaSearchTerm, setMediaSearchTerm] = useState('');
  const [videoStatusFilter, setVideoStatusFilter] = useState<'all' | 'published' | 'draft' | 'archived'>('all');
  const [videoScopeFilter, setVideoScopeFilter] = useState<'editorial' | 'vehicle' | 'all'>('editorial');
  const [videoSortOrder, setVideoSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [busyVideoId, setBusyVideoId] = useState<string | null>(null);
  const [previewVideo, setPreviewVideo] = useState<VideoBlogPost | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [loadingDealers, setLoadingDealers] = useState(false);

  // Modals
  const [showAddCarModal, setShowAddCarModal] = useState(false);
  const [showAddMediaModal, setShowAddMediaModal] = useState(false);
  const [showSupabaseModal, setShowSupabaseModal] = useState(false);
  const [supabaseActive, setSupabaseActive] = useState(() => checkIsSupabaseConfigured());
  const [editingMedia, setEditingMedia] = useState<VideoBlogPost | null>(null);

  // Safety Confirmation Modals
  const [carToDelete, setCarToDelete] = useState<Car | null>(null);
  const [carToDuplicate, setCarToDuplicate] = useState<Car | null>(null);
  const [videoToDelete, setVideoToDelete] = useState<VideoBlogPost | null>(null);

  // Create / Edit Brand Modal State
  const [newBrandModal, setNewBrandModal] = useState(false);
  const [editingBrand, setEditingBrand] = useState<CarBrand | null>(null);
  const [newBrandName, setNewBrandName] = useState('');
  const [newBrandSlug, setNewBrandSlug] = useState('');
  const [newBrandSlugTouched, setNewBrandSlugTouched] = useState(false);
  const [newBrandLogoUrl, setNewBrandLogoUrl] = useState('');
  const [newBrandDescription, setNewBrandDescription] = useState('');
  const [newBrandIsFeatured, setNewBrandIsFeatured] = useState(false);
  const [newBrandIsActive, setNewBrandIsActive] = useState(true);
  const [savingBrand, setSavingBrand] = useState(false);
  const [brandFormError, setBrandFormError] = useState<string | null>(null);

  const [newTypeModal, setNewTypeModal] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeDescription, setNewTypeDescription] = useState('');

  const [newDealerModal, setNewDealerModal] = useState(false);
  const [newDealerName, setNewDealerName] = useState('');
  const [newDealerCity, setNewDealerCity] = useState('Lekki');
  const [newDealerPhone, setNewDealerPhone] = useState('');
  const [newDealerEmail, setNewDealerEmail] = useState('');

  const [statusNotification, setStatusNotification] = useState<string | null>(null);
  const [isSavingCar, setIsSavingCar] = useState(false);

  // Subscriptions & Initial Loads
  useEffect(() => {
    const unsubCars = carService.subscribe((updatedCars) => {
      setInventoryList(updatedCars);
    });

    loadLiveSupabaseData();

    return () => {
      unsubCars();
    };
  }, []);

  const loadDealerDirectory = async () => {
    setLoadingDealers(true);
    try {
      const dir = await dealerService.getAllDealerAccountsForAdmin();
      if (dir.accounts.length > 0) {
        setDealerDirectory(dir);
        return;
      }

      // Secondary safeguard: if RPC/directory returned empty, query public.dealers directly
      const directDealers = await dealerService.getDealers(false).catch(() => []);
      if (directDealers.length > 0) {
        setDealers(directDealers);
        setDealerDirectory({
          accounts: directDealers.map((d) => ({
            dealerId: d.id,
            dealerAccountId: null,
            userId: null,
            hasPortalAccount: false,
            businessName: d.name,
            tradingName: null,
            contactName: null,
            email: d.email || null,
            phone: d.phone || null,
            city: d.city || 'Lagos',
            state: d.state || 'Lagos',
            country: 'Nigeria',
            addressLine1: d.address || null,
            addressLine2: null,
            businessType: null,
            businessDescription: null,
            website: null,
            cacRegistrationNumber: null,
            accountStatus: d.verified_partner ? 'active' : 'pending',
            dealerStatus: d.verified_partner ? 'approved' : 'pending',
            onboardingStatus: 'directory_only',
            isVerified: Boolean(d.verified_partner),
            approvalStatus: d.verified_partner ? 'approved' : 'pending',
            canListCars: Boolean(d.verified_partner),
            approvalNotes: null,
            approvedAt: null,
            disapprovedAt: null,
            joinedYear: d.joined_year || new Date().getFullYear(),
            createdAt: new Date().toISOString(),
            totalVehicles: 0,
            publishedVehicles: 0,
            inReviewVehicles: 0,
          })),
          migrationRequired: dir.migrationRequired,
          error: dir.error,
        });
      } else {
        setDealerDirectory(dir);
      }
    } catch (err: any) {
      setDealerDirectory((prev) => ({
        ...prev,
        error: err?.message || 'Unable to load dealership accounts from Supabase.',
      }));
    } finally {
      setLoadingDealers(false);
    }
  };

  const loadLiveSupabaseData = async () => {
    setLoadingData(true);
    void loadDealerDirectory();
    try {
      const [
        inqRes,
        huntRes,
        inspRes,
        brandsRes,
        typesRes,
        dealersRes,
        salesRes,
        commRes,
        rulesRes,
        negRes,
        videosRes,
      ] = await Promise.allSettled([
        inquiryService.getInquiries(),
        carHuntService.getRequests(),
        inspectionService.getInspections(),
        brandService.getBrands(),
        categoryService.getBodyTypes(),
        dealerService.getDealers(),
        salesService.getSales(),
        salesService.getCommissions(),
        commissionService.getRules(),
        buyerEngagementService.getAdminNegotiations(),
        videoBlogService.getAdminVideos({ scope: 'all' }),
      ]);

      if (inqRes.status === 'fulfilled') setInquiries(inqRes.value);
      if (huntRes.status === 'fulfilled') setCarHunts(huntRes.value);
      if (inspRes.status === 'fulfilled') setInspections(inspRes.value);
      if (brandsRes.status === 'fulfilled') setBrands(brandsRes.value);
      if (typesRes.status === 'fulfilled') setBodyTypes(typesRes.value);
      if (dealersRes.status === 'fulfilled') setDealers(dealersRes.value);
      if (salesRes.status === 'fulfilled') setSales(salesRes.value);
      if (commRes.status === 'fulfilled') setCommissions(commRes.value);
      if (rulesRes.status === 'fulfilled') setCommissionRules(rulesRes.value);
      if (negRes.status === 'fulfilled') setAdminNegotiations(negRes.value);
      if (videosRes.status === 'fulfilled') setMediaList(videosRes.value);
    } catch (e: any) {
      console.warn('Notice loading Supabase auxiliary datasets:', e.message);
    } finally {
      setLoadingData(false);
    }
  };

  const refreshAdminVideos = async () => {
    try {
      const updated = await videoBlogService.getAdminVideos({ scope: 'all' });
      setMediaList(updated);
    } catch (err: any) {
      notify(`Failed to refresh videos: ${err?.message || 'Unknown error'}`);
    }
  };

  // Live Commission Testing Simulator Effect
  useEffect(() => {
    let mounted = true;
    const cleanNum = Number(testPrice.replace(/[^0-9.]/g, '')) || 0;
    if (cleanNum > 0) {
      commissionService.calculateCommission(cleanNum).then((res) => {
        if (mounted) setCalcResult(res);
      });
    } else {
      setCalcResult(null);
    }
    return () => {
      mounted = false;
    };
  }, [testPrice, commissionRules]);

  const handleToggleRule = async (rule: CommissionRule) => {
    try {
      const res = await commissionService.updateRule(rule.id, { is_active: !rule.is_active });
      if (res.error) {
        notify(`Error: ${res.error}`);
      } else {
        notify(`Rule "${rule.name}" is now ${!rule.is_active ? 'active' : 'inactive'}.`);
        const updated = await commissionService.getRules();
        setCommissionRules(updated);
      }
    } catch {
      notify('Failed to update commission rule.');
    }
  };

  const handleOpenAddRule = () => {
    setEditingRule(null);
    setRuleFormName('');
    setRuleFormMinPrice('');
    setRuleFormMaxPrice('');
    setRuleFormNoMax(false);
    setRuleFormPercentage('1.5');
    setRuleFormFixedFee('0');
    setRuleFormIsActive(true);
    setShowRuleModal(true);
  };

  const handleOpenEditRule = (rule: CommissionRule) => {
    setEditingRule(rule);
    setRuleFormName(rule.name);
    setRuleFormMinPrice(rule.min_price.toString());
    setRuleFormMaxPrice(rule.max_price !== null && rule.max_price !== undefined ? rule.max_price.toString() : '');
    setRuleFormNoMax(rule.max_price === null);
    setRuleFormPercentage(rule.commission_percentage.toString());
    setRuleFormFixedFee(rule.fixed_fee.toString());
    setRuleFormIsActive(rule.is_active);
    setShowRuleModal(true);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleFormName.trim()) {
      notify('Please enter a tier name.');
      return;
    }
    const minVal = Number(ruleFormMinPrice.replace(/[^0-9.]/g, '')) || 0;
    const maxVal = ruleFormNoMax ? null : Number(ruleFormMaxPrice.replace(/[^0-9.]/g, '')) || null;
    const pct = parseFloat(ruleFormPercentage) || 0;
    const fee = Number(ruleFormFixedFee.replace(/[^0-9.]/g, '')) || 0;

    setSavingRule(true);
    try {
      if (editingRule) {
        const res = await commissionService.updateRule(editingRule.id, {
          name: ruleFormName.trim(),
          min_price: minVal,
          max_price: maxVal,
          commission_percentage: pct,
          fixed_fee: fee,
          is_active: ruleFormIsActive,
        });
        if (res.error) {
          notify(`Failed: ${res.error}`);
        } else {
          notify(`Commission rule "${ruleFormName}" updated.`);
          setShowRuleModal(false);
          const updated = await commissionService.getRules();
          setCommissionRules(updated);
        }
      } else {
        const res = await commissionService.createRule({
          name: ruleFormName.trim(),
          min_price: minVal,
          max_price: maxVal,
          commission_percentage: pct,
          fixed_fee: fee,
          currency: 'NGN',
          is_active: ruleFormIsActive,
        });
        if (res.error) {
          notify(`Failed: ${res.error}`);
        } else {
          notify(`Commission rule "${ruleFormName}" created.`);
          setShowRuleModal(false);
          const updated = await commissionService.getRules();
          setCommissionRules(updated);
        }
      }
    } catch {
      notify('An error occurred while saving the rule.');
    } finally {
      setSavingRule(false);
    }
  };

  const handleDeleteRule = async (ruleId: string, ruleName: string) => {
    if (!window.confirm(`Are you sure you want to delete commission rule "${ruleName}"?`)) return;
    try {
      const success = await commissionService.deleteRule(ruleId);
      if (!success) {
        notify(`Failed to delete commission rule "${ruleName}".`);
      } else {
        notify(`Commission rule "${ruleName}" deleted.`);
        const updated = await commissionService.getRules();
        setCommissionRules(updated);
      }
    } catch {
      notify('Failed to delete commission rule.');
    }
  };

  const notify = (msg: string) => {
    setStatusNotification(msg);
    setTimeout(() => setStatusNotification(null), 3500);
  };

  /**
   * Section 5: Real Logout
   * Signs out of Supabase Auth and redirects to /admin/login
   */
  const handleSignOut = async () => {
    await signOut();
    navigate('/admin/login');
  };

  // Car Actions
  const toggleCarStatus = async (carId: string) => {
    const car = inventoryList.find((c) => c.id === carId);
    if (!car) return;
    const nextStatus = car.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED';
    try {
      await carService.updateCar(carId, { status: nextStatus });
      notify(`Vehicle "${car.title}" status changed to ${nextStatus}`);
    } catch (e: any) {
      notify(`Error: ${e.message}`);
    }
  };

  const handleArchiveCar = async (car: Car) => {
    const nextStatus = car.status === 'ARCHIVED' ? 'DRAFT' : 'ARCHIVED';
    try {
      await carService.updateCar(car.id, { status: nextStatus });
      notify(`Vehicle "${car.title}" marked as ${nextStatus}`);
    } catch (e: any) {
      notify(`Error: ${e.message}`);
    }
  };

  const confirmDuplicateCar = async () => {
    if (!carToDuplicate) return;
    try {
      const duplicated = await carService.duplicateCar(carToDuplicate.id);
      setCarToDuplicate(null);
      notify(`Duplicated vehicle as DRAFT: "${duplicated.title}"`);
    } catch (e: any) {
      notify(`Failed to duplicate: ${e.message}`);
    }
  };

  const confirmDeleteCar = async () => {
    if (!carToDelete) return;
    try {
      await carService.deleteCar(carToDelete.id);
      setCarToDelete(null);
      notify(`Vehicle "${carToDelete.title}" removed from Supabase inventory.`);
    } catch (e: any) {
      notify(`Failed to delete: ${e.message}`);
    }
  };

  const closeAddCarModal = () => {
    setShowAddCarModal(false);
    if (activeRoute === '/admin/cars/new') {
      navigate('/admin/cars');
    }
  };

  const handleCreateCarSave = async (carData: Partial<Car>) => {
    setIsSavingCar(true);
    try {
      const created = await carService.createCar(carData);
      setIsSavingCar(false);
      closeAddCarModal();
      notify(`Vehicle "${created.title}" successfully persisted to Supabase!`);
    } catch (e: any) {
      setIsSavingCar(false);
      notify(`Error creating vehicle: ${e.message}`);
    }
  };

  // Car Video Blog & Media Actions
  const handleSaveMedia = async (videoData: VideoBlogCreateInput, existingId?: string) => {
    if (existingId || editingMedia?.id) {
      const targetId = existingId || editingMedia!.id;
      const updated = await videoBlogService.updateVideo(targetId, videoData);
      await refreshAdminVideos();
      notify(`Video "${updated.title}" updated (${updated.status}).`);
      setEditingMedia(null);
    } else {
      const created = await videoBlogService.createVideo(videoData);
      await refreshAdminVideos();
      notify(`Video "${created.title}" saved (${created.status}).`);
    }
  };

  const handleToggleVideoStatus = async (video: VideoBlogPost, nextStatus: 'published' | 'draft' | 'archived') => {
    if (busyVideoId) return;
    setBusyVideoId(video.id);
    try {
      const updated = await videoBlogService.updateVideo(video.id, { status: nextStatus });
      await refreshAdminVideos();
      notify(`"${updated.title}" marked as ${updated.status}.`);
    } catch (e: any) {
      notify(`Failed to update status: ${e?.message || 'Unknown error'}`);
    } finally {
      setBusyVideoId(null);
    }
  };

  const confirmDeleteVideo = async () => {
    if (!videoToDelete || busyVideoId) return;
    const target = videoToDelete;
    setBusyVideoId(target.id);
    try {
      await videoBlogService.deleteVideo(target.id);
      setVideoToDelete(null);
      await refreshAdminVideos();
      notify(`Deleted video "${target.title}".`);
    } catch (e: any) {
      notify(`Failed to delete video: ${e?.message || 'Unknown error'}`);
    } finally {
      setBusyVideoId(null);
    }
  };

  const handleSetPrimaryVideo = async (video: VideoBlogPost) => {
    if (!video.car_id || busyVideoId) {
      notify('This video is not associated with any vehicle.');
      return;
    }
    setBusyVideoId(video.id);
    try {
      await videoBlogService.updateVideo(video.id, { is_primary: true });
      await refreshAdminVideos();
      notify(`Video set as primary for associated vehicle!`);
    } catch (e: any) {
      notify(`Error setting primary video: ${e?.message || 'Unknown error'}`);
    } finally {
      setBusyVideoId(null);
    }
  };

  // Inquiry Status Updates
  const updateInquiryStatus = async (inquiryId: string, nextStatus: InquiryDetailedStatus) => {
    try {
      await inquiryService.updateInquiryStatus(inquiryId, nextStatus);
      setInquiries((prev) =>
        prev.map((inq) => (inq.id === inquiryId ? { ...inq, status: nextStatus } : inq))
      );
      notify(`Inquiry updated to "${nextStatus}"`);
    } catch (e: any) {
      notify(`Failed to update inquiry: ${e.message}`);
    }
  };

  // Car Hunt Status Updates
  const updateCarHuntStatus = async (huntId: string, nextStatus: string) => {
    try {
      await carHuntService.updateRequestStatus(huntId, nextStatus);
      setCarHunts((prev) =>
        prev.map((h) => (h.id === huntId ? { ...h, status: nextStatus } : h))
      );
      notify(`Car Hunt request updated to "${nextStatus}"`);
    } catch (e: any) {
      notify(`Failed to update Car Hunt request: ${e.message}`);
    }
  };

  // Brand Actions
  const formatBrandSlug = (value: string) =>
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');

  const openCreateBrandModal = () => {
    setEditingBrand(null);
    setNewBrandName('');
    setNewBrandSlug('');
    setNewBrandSlugTouched(false);
    setNewBrandLogoUrl('');
    setNewBrandDescription('');
    setNewBrandIsFeatured(false);
    setNewBrandIsActive(true);
    setBrandFormError(null);
    setNewBrandModal(true);
  };

  const openEditBrandModal = (brand: CarBrand) => {
    setEditingBrand(brand);
    setNewBrandName(brand.name);
    setNewBrandSlug(brand.slug);
    setNewBrandSlugTouched(true);
    setNewBrandLogoUrl(brand.logo_url || '');
    setNewBrandDescription(brand.description || '');
    setNewBrandIsFeatured(Boolean(brand.is_featured));
    setNewBrandIsActive(brand.is_active ?? true);
    setBrandFormError(null);
    setNewBrandModal(true);
  };

  const handleSaveBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newBrandName.trim();
    if (!trimmedName) {
      setBrandFormError('Brand name is required.');
      return;
    }

    setSavingBrand(true);
    setBrandFormError(null);

    try {
      const payload = {
        name: trimmedName,
        slug: (newBrandSlug.trim() || formatBrandSlug(trimmedName)),
        logo_url: newBrandLogoUrl.trim() || null,
        description: newBrandDescription.trim() || null,
        is_featured: newBrandIsFeatured,
        is_active: newBrandIsActive,
      };

      if (editingBrand) {
        const updated = await brandService.updateBrand(editingBrand.id, payload);
        const refreshed = await brandService.getBrands().catch(() => null);
        if (refreshed) {
          setBrands(refreshed);
        } else {
          setBrands((prev) =>
            prev.map((b) => (b.id === editingBrand.id ? updated : b))
          );
        }
        notify(`Brand "${updated.name}" updated in public.car_brands!`);
      } else {
        const created = await brandService.createBrand(payload);
        const refreshed = await brandService.getBrands().catch(() => null);
        if (refreshed) {
          setBrands(refreshed);
        } else {
          setBrands((prev) =>
            [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
          );
        }
        notify(`Brand "${created.name}" created in public.car_brands!`);
      }

      setNewBrandModal(false);
      setEditingBrand(null);
    } catch (err: any) {
      const message = err?.message || 'Failed to save brand.';
      setBrandFormError(message);
      notify(`Error: ${message}`);
    } finally {
      setSavingBrand(false);
    }
  };

  const handleToggleBrandActive = async (brand: CarBrand) => {
    try {
      const nextActive = !(brand.is_active ?? true);
      const updated = await brandService.updateBrand(brand.id, { is_active: nextActive });
      setBrands((prev) => prev.map((b) => (b.id === brand.id ? updated : b)));
      notify(`Brand "${brand.name}" ${nextActive ? 'activated' : 'deactivated'}.`);
    } catch (err: any) {
      notify(`Error: ${err?.message || 'Failed to update brand status.'}`);
    }
  };

  // Type Actions
  const handleCreateType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTypeName.trim()) return;
    try {
      const created = await categoryService.createBodyType({
        name: newTypeName.trim(),
        description: newTypeDescription.trim(),
        is_active: true,
      });
      setBodyTypes((prev) => [...prev, created]);
      setNewTypeName('');
      setNewTypeDescription('');
      setNewTypeModal(false);
      notify(`Body type "${created.name}" created in public.car_types!`);
    } catch (e: any) {
      notify(`Error: ${e.message}`);
    }
  };

  // Dealer Actions
  const handleCreateDealer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDealerName.trim()) return;
    try {
      const created = await dealerService.createDealer({
        name: newDealerName.trim(),
        city: newDealerCity.trim(),
        state: 'Lagos',
        phone: newDealerPhone.trim(),
        email: newDealerEmail.trim(),
        verified_partner: true,
      });
      setDealers((prev) => [...prev, created]);
      setNewDealerName('');
      setNewDealerPhone('');
      setNewDealerEmail('');
      setNewDealerModal(false);
      notify(`Dealer "${created.name}" persisted to public.dealers!`);
      const refreshedDirectory = await dealerService.getAllDealerAccountsForAdmin();
      setDealerDirectory(refreshedDirectory);
    } catch (e: any) {
      notify(`Error: ${e.message}`);
    }
  };

  const filteredInventory = inventoryList.filter(
    (c) =>
      c.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.make.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.location.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const filteredMedia = React.useMemo(() => {
    const q = mediaSearchTerm.trim().toLowerCase();
    return mediaList
      .filter((m) => {
        if (videoScopeFilter === 'editorial' && m.car_id) return false;
        if (videoScopeFilter === 'vehicle' && !m.car_id) return false;
        if (videoStatusFilter !== 'all' && m.status !== videoStatusFilter) return false;
        if (!q) return true;
        return (
          m.title.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          (m.car_title ? m.car_title.toLowerCase().includes(q) : false)
        );
      })
      .sort((a, b) => {
        const aTime = Date.parse(a.published_at || a.created_at) || 0;
        const bTime = Date.parse(b.published_at || b.created_at) || 0;
        return videoSortOrder === 'oldest' ? aTime - bTime : bTime - aTime;
      });
  }, [mediaList, mediaSearchTerm, videoScopeFilter, videoStatusFilter, videoSortOrder]);

  const totalValuation = inventoryList.reduce((acc, c) => acc + c.price, 0);

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#111827]">
      {/* Top Header Navigation */}
      <header className="bg-[#071A2B] text-white border-b border-white/10 sticky top-0 z-30 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div
              onClick={() => navigate('/')}
              className="cursor-pointer flex items-center gap-2 group shrink-0"
            >
              <ManifoldBrandMark size="xs" />
              <div className="flex items-center gap-1.5">
                <span className="text-lg sm:text-xl font-extrabold tracking-tight text-white font-display">
                  MANIFOLD
                </span>
                <span className="w-2 h-2 rounded-full bg-[#EF233C]" />
              </div>
            </div>
            <span className="text-gray-500 hidden sm:inline">/</span>
            <div className="flex items-center gap-2 min-w-0">
              <span className="hidden sm:inline text-xs font-bold uppercase tracking-wider text-gray-200 truncate">
                Operations Portal
              </span>
              <span className="text-[10px] font-extrabold bg-[#EF233C] text-white px-2 py-0.5 rounded tracking-widest uppercase shrink-0">
                ADMIN
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden sm:flex flex-col text-right">
              <span className="text-xs font-bold text-white">
                {user?.name || 'MANIFOLD Administrator'}
              </span>
              <span className="text-[10px] text-gray-400">
                {user?.email || 'newwavereporters@gmail.com'}
              </span>
            </div>

            {/* Supabase Connection Button */}
            <button
              onClick={() => setShowSupabaseModal(true)}
              className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded transition font-medium cursor-pointer border border-white/10 hover:border-white/30 bg-white/5 hover:bg-white/10 text-white"
              title="Configure Supabase Database"
            >
              <Database className="w-3.5 h-3.5 text-[#3ECF8E]" />
              <span className="hidden sm:inline">
                {supabaseActive ? 'Supabase Connected' : 'Connect Supabase'}
              </span>
              <span
                className={`w-2 h-2 rounded-full ${
                  supabaseActive ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
            </button>

            <button
              onClick={() => navigate('/')}
              className="hidden md:inline-flex items-center gap-1 text-xs text-gray-300 hover:text-white px-3 py-1.5 rounded hover:bg-white/10 transition"
            >
              <span>Marketplace</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 text-xs text-white bg-white/10 hover:bg-[#EF233C] px-3 py-1.5 rounded transition font-medium cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Notification Toast */}
      {statusNotification && (
        <div className="fixed bottom-6 right-6 z-50 bg-[#071A2B] text-white px-4 py-3 rounded-xl shadow-2xl border border-white/20 flex items-center gap-2 text-xs font-medium animate-in slide-in-from-bottom duration-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{statusNotification}</span>
        </div>
      )}

      {/* Main Dashboard Body */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Title and Top Actions */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#071A2B] font-display tracking-tight">
              Administrative Control Center
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-1">
              Live Supabase operations for verified inventory, buyer leads, technical inspections, and video reviews.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={loadLiveSupabaseData}
              disabled={loadingData}
              className="inline-flex items-center gap-1.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-bold uppercase tracking-wider px-3 py-2 rounded-lg shadow-sm transition"
              title="Refresh all Supabase tables"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh Data</span>
            </button>

            {activeTab === 'media' && (
              <button
                onClick={() => {
                  setEditingMedia(null);
                  setShowAddMediaModal(true);
                }}
                className="inline-flex items-center gap-2 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold uppercase tracking-wider px-4 py-2.5 rounded-lg shadow transition transform hover:-translate-y-0.5 active:translate-y-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Video Post</span>
              </button>
            )}

            {activeTab === 'brands' && (
              <button
                onClick={() => setNewBrandModal(true)}
                className="inline-flex items-center gap-2 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold uppercase tracking-wider px-4 py-2.5 rounded-lg shadow transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Brand</span>
              </button>
            )}

            {activeTab === 'types' && (
              <button
                onClick={() => setNewTypeModal(true)}
                className="inline-flex items-center gap-2 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold uppercase tracking-wider px-4 py-2.5 rounded-lg shadow transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Vehicle Type</span>
              </button>
            )}

            {activeTab === 'dealers' && (
              <button
                onClick={() => setNewDealerModal(true)}
                className="inline-flex items-center gap-2 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold uppercase tracking-wider px-4 py-2.5 rounded-lg shadow transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Partner Dealer</span>
              </button>
            )}

            {(activeTab === 'inventory' || activeTab === 'concierge' || activeTab === 'inspections' || activeTab === 'sales' || activeTab === 'settings' || activeTab === 'models') && (
              <button
                onClick={() => setShowAddCarModal(true)}
                className="inline-flex items-center gap-2 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold uppercase tracking-wider px-4 py-2.5 rounded-lg shadow transition transform hover:-translate-y-0.5 active:translate-y-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Verified Car</span>
              </button>
            )}
          </div>
        </div>

        {/* Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#071A2B] flex items-center justify-center shrink-0">
              <CarIcon className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Active Listings
              </p>
              <p className="text-2xl font-extrabold text-[#071A2B]">
                {inventoryList.filter((c) => c.status === 'PUBLISHED').length}
                <span className="text-xs font-normal text-gray-400 ml-1.5">
                  / {inventoryList.length} total
                </span>
              </p>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <DollarSign className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Portfolio Valuation
              </p>
              <p className="text-2xl font-extrabold text-[#071A2B]">
                {FORMAT_CURRENCY(totalValuation)}
              </p>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-red-50 text-[#EF233C] flex items-center justify-center shrink-0">
              <Compass className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Buyer Inquiries
              </p>
              <p className="text-2xl font-extrabold text-[#071A2B]">
                {inquiries.length}
                <span className="text-xs font-semibold text-[#EF233C] ml-1.5">
                  ({inquiries.filter((l) => l.status === 'new').length} new)
                </span>
              </p>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
              <Video className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Car Video Blog
              </p>
              <p className="text-2xl font-extrabold text-[#071A2B]">
                {mediaList.filter((m) => !m.car_id && m.status === 'published').length}
                <span className="text-xs font-normal text-gray-400 ml-1.5">
                  / {mediaList.length} total
                </span>
              </p>
            </div>
          </div>
        </div>

        {/* Tab Controls Navigation */}
        <div className="border-b border-gray-200 overflow-x-auto">
          <nav className="flex space-x-6 min-w-max pb-0.5">
            <button
              onClick={() => handleTabChange('inventory')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'inventory'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <CarIcon className="w-4 h-4" />
              <span>Cars ({inventoryList.length})</span>
            </button>

            <button
              onClick={() => handleTabChange('concierge')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'concierge'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Compass className="w-4 h-4" />
              <span>Enquiries ({inquiries.length})</span>
            </button>

            <button
              onClick={() => handleTabChange('inspections')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'inspections'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Award className="w-4 h-4" />
              <span>Inspections ({inspections.length})</span>
            </button>

            <button
              onClick={() => handleTabChange('media')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'media'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Video className="w-4 h-4" />
              <span>Video Blog ({mediaList.length})</span>
            </button>

            <button
              onClick={() => handleTabChange('brands')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'brands'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Tag className="w-4 h-4" />
              <span>Brands ({brands.length})</span>
            </button>

            <button
              onClick={() => handleTabChange('types')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'types'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>Vehicle Types ({bodyTypes.length})</span>
            </button>

            <button
              onClick={() => handleTabChange('dealers')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'dealers'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Building2 className="w-4 h-4" />
              <span>Dealers ({dealerDirectory.accounts.length || dealers.length})</span>
              {dealerDirectory.accounts.filter((a) => a.approvalStatus === 'pending').length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold">
                  {dealerDirectory.accounts.filter((a) => a.approvalStatus === 'pending').length} pending
                </span>
              )}
            </button>

            <button
              onClick={() => handleTabChange('dealer-management')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'dealer-management'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Shield className="w-4 h-4" />
              <span>Dealer Management</span>
            </button>

            <button
              onClick={() => handleTabChange('sales')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'sales'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <DollarSign className="w-4 h-4" />
              <span>Sales & Ledger</span>
            </button>

            <button
              onClick={() => handleTabChange('commissions')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'commissions'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <BadgeDollarSign className="w-4 h-4" />
              <span>Commission Rules ({commissionRules.length})</span>
            </button>

            <button
              onClick={() => handleTabChange('intelligence')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'intelligence'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Globe className="w-4 h-4" />
              <span>Market Intelligence</span>
            </button>

            <button
              onClick={() => handleTabChange('ai-control')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'ai-control'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>AI Control Centre</span>
            </button>

            <button
              onClick={() => handleTabChange('players')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'players'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>GAME PLAYERS</span>
            </button>

            <button
              onClick={() => handleTabChange('moderation')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'moderation'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <ShieldAlert className="w-4 h-4" />
              <span>Safety &amp; Chat Moderation</span>
            </button>

            <button
              onClick={() => handleTabChange('billboards')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'billboards'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Megaphone className="w-4 h-4" />
              <span>Game Billboards</span>
            </button>

            <button
              onClick={() => handleTabChange('missions')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'missions'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Flag className="w-4 h-4" />
              <span>Game Missions</span>
            </button>

            <button
              onClick={() => handleTabChange('subscriptions')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'subscriptions'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <CreditCard className="w-4 h-4" />
              <span>Subscriptions</span>
            </button>

            <button
              onClick={() => handleTabChange('settings')}
              className={`py-3 px-1 border-b-2 font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
                activeTab === 'settings'
                  ? 'border-[#EF233C] text-[#EF233C]'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <Database className="w-4 h-4" />
              <span>Database & Settings</span>
            </button>
          </nav>
        </div>

        {/* TAB 1: INVENTORY MANAGEMENT */}
        {activeTab === 'inventory' && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden space-y-0">
            {/* Table Search & Filters */}
            <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="relative w-full sm:w-80">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search by make, model, location..."
                  className="w-full h-10 pl-9 pr-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:bg-white focus:border-[#071A2B] outline-none"
                />
              </div>

              <div className="text-xs text-gray-500 flex items-center gap-3">
                <span>
                  Showing <span className="font-semibold text-gray-900">{filteredInventory.length}</span> vehicles
                </span>
                <span className="text-gray-300">|</span>
                <button
                  onClick={() => setShowAddCarModal(true)}
                  className="text-xs font-bold text-[#EF233C] hover:underline cursor-pointer flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add New Car</span>
                </button>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-gray-600">
                <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                  <tr>
                    <th className="py-3 px-4">Vehicle</th>
                    <th className="py-3 px-4">Location</th>
                    <th className="py-3 px-4">Price (NGN)</th>
                    <th className="py-3 px-4">Mileage</th>
                    <th className="py-3 px-4">Media Status</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredInventory.map((car) => {
                    const hasVideo = !!(car.video?.youtube_url && car.video?.youtube_video_id);
                    const orderedImages = getOrderedVehicleImages(car);
                    const photoCount = orderedImages.length;
                    const primaryPhoto = orderedImages[0] || '';

                    return (
                      <tr key={car.id} className="hover:bg-gray-50/80 transition">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <WatermarkedVehicleImage
                              src={car.video?.youtube_thumbnail_url || primaryPhoto}
                              alt={car.title}
                              className="w-16 h-10 rounded-md bg-gray-100 border border-gray-200 shrink-0"
                              imgClassName="w-full h-full object-cover"
                              watermarkSize="sm"
                            />
                            <div>
                              <p
                                className="font-bold text-gray-900 leading-snug hover:text-[#EF233C] transition cursor-pointer"
                                onClick={() => navigate(`/cars/${car.slug}`)}
                              >
                                {car.title}
                              </p>
                              <p className="text-[11px] text-gray-400">
                                {car.year} · {car.condition} · {car.transmission}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-medium text-gray-700">{car.location}</td>

                        <td className="py-3.5 px-4 font-bold text-gray-900">
                          {FORMAT_CURRENCY(car.price)}
                        </td>

                        <td className="py-3.5 px-4 text-gray-600">
                          {FORMAT_NUMBER(car.mileage)} km
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex flex-col gap-1">
                            {hasVideo ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 w-fit">
                                <Video className="w-3 h-3" />
                                Video
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 w-fit">
                                <AlertCircle className="w-3 h-3" />
                                Video Missing
                              </span>
                            )}

                            {photoCount > 0 ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200 w-fit tabular-nums">
                                <ImageIcon className="w-3 h-3" />
                                {photoCount} / {MAX_VEHICLE_IMAGES} Photos
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 w-fit">
                                <AlertCircle className="w-3 h-3" />
                                No Photos
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <button
                            onClick={() => toggleCarStatus(car.id)}
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider transition ${
                              car.status === 'PUBLISHED'
                                ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                : car.status === 'ARCHIVED'
                                ? 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                                : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                            }`}
                          >
                            {car.status}
                          </button>
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => navigate(`/cars/${car.slug}`)}
                              className="p-1.5 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded transition"
                              title="View Public Listing"
                            >
                              <Eye className="w-4 h-4" />
                            </button>

                            <button
                              onClick={() => navigate(`/admin/cars/${car.id}/edit`)}
                              className="px-2.5 py-1 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded transition flex items-center gap-1"
                              title="Edit Vehicle & Media"
                            >
                              <Edit className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>

                            <button
                              onClick={() => setCarToDuplicate(car)}
                              className="p-1.5 text-gray-500 hover:text-purple-700 hover:bg-purple-50 rounded transition"
                              title="Duplicate Vehicle"
                            >
                              <Copy className="w-4 h-4" />
                            </button>

                            <button
                              onClick={() => handleArchiveCar(car)}
                              className="p-1.5 text-gray-500 hover:text-amber-700 hover:bg-amber-50 rounded transition"
                              title={car.status === 'ARCHIVED' ? 'Restore Vehicle' : 'Archive Vehicle'}
                            >
                              <Archive className="w-4 h-4" />
                            </button>

                            <button
                              onClick={() => setCarToDelete(car)}
                              className="p-1.5 text-gray-400 hover:text-[#EF233C] hover:bg-red-50 rounded transition"
                              title="Delete Vehicle"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: BUYER INQUIRIES & CONCIERGE */}
        {activeTab === 'concierge' && (
          <div className="space-y-6">
            {/* CAR HUNT REQUESTS (public.car_hunt_requests) */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-gray-900 text-sm">
                      Live Car Hunt Requests (public.car_hunt_requests)
                    </h3>
                    <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-red-100 text-[#EF233C]">
                      Concierge Sourcing
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Vehicles requested by customers via the MANIFOLD Car Hunt Sourcing Concierge.
                  </p>
                </div>
                <span className="text-xs font-semibold text-gray-600 bg-gray-100 px-2.5 py-1 rounded">
                  Total: {carHunts.length}
                </span>
              </div>

              {carHunts.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500">
                  No Car Hunt requests recorded yet. Submissions from the /car-hunt form appear here in real time.
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {carHunts.map((hunt) => (
                    <div
                      key={hunt.id}
                      className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-gray-50/60 transition"
                    >
                      <div className="space-y-1.5 max-w-2xl">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-gray-900 text-sm">{hunt.customer_name}</span>
                          <span
                            className={`text-[9px] font-extrabold uppercase px-2 py-0.5 rounded tracking-wider ${
                              hunt.status === 'new'
                                ? 'bg-red-100 text-[#EF233C]'
                                : hunt.status === 'hunting'
                                ? 'bg-amber-100 text-amber-800'
                                : hunt.status === 'contacted'
                                ? 'bg-blue-100 text-blue-800'
                                : hunt.status === 'found'
                                ? 'bg-purple-100 text-purple-800'
                                : hunt.status === 'delivered'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-gray-100 text-gray-600'
                            }`}
                          >
                            {hunt.status}
                          </span>
                          <span className="text-[10px] text-gray-400">
                            · {new Date(hunt.created_at).toLocaleDateString()}
                          </span>
                          <span className="text-[10px] font-mono text-gray-400">
                            (ID: {hunt.id.slice(0, 8)})
                          </span>
                        </div>

                        <p className="text-xs font-semibold text-[#071A2B]">
                          Target Vehicle:{' '}
                          <span className="font-normal text-gray-800">
                            {hunt.year_min ? `${hunt.year_min}+ ` : ''}
                            {hunt.brand_name || hunt.preferred_brand_id || 'Any Brand'}{' '}
                            {hunt.model_name || hunt.preferred_model_id || ''}{' '}
                            {hunt.trim ? `• Trim: ${hunt.trim}` : ''}
                          </span>
                        </p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
                          <span>
                            Max Budget:{' '}
                            <strong className="text-emerald-700">
                              {hunt.budget_max ? `₦${hunt.budget_max.toLocaleString()}` : 'Not specified'}
                            </strong>
                          </span>
                          <span>
                            Phone: <strong className="text-gray-800">{hunt.phone}</strong>
                          </span>
                          {hunt.email && (
                            <span>
                              Email: <strong className="text-gray-800">{hunt.email}</strong>
                            </span>
                          )}
                          {hunt.location && (
                            <span>
                              Location: <strong className="text-gray-800">{hunt.location}</strong>
                            </span>
                          )}
                          {hunt.preferred_condition && (
                            <span>
                              Condition: <strong className="text-gray-800">{hunt.preferred_condition}</strong>
                            </span>
                          )}
                          {hunt.buying_timeframe && (
                            <span>
                              Timeframe: <strong className="text-gray-800">{hunt.buying_timeframe}</strong>
                            </span>
                          )}
                        </div>

                        {hunt.requirements && (
                          <p className="text-xs text-gray-600 italic bg-gray-50 p-2.5 rounded-lg border border-gray-100">
                            "{hunt.requirements}"
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={hunt.status}
                          onChange={(e) => updateCarHuntStatus(hunt.id, e.target.value)}
                          className="h-8 px-2 text-xs bg-gray-50 border border-gray-200 rounded font-medium text-gray-700 outline-none"
                        >
                          <option value="new">Status: NEW</option>
                          <option value="contacted">Status: CONTACTED</option>
                          <option value="hunting">Status: HUNTING</option>
                          <option value="found">Status: FOUND</option>
                          <option value="delivered">Status: DELIVERED</option>
                          <option value="closed">Status: CLOSED</option>
                          <option value="cancelled">Status: CANCELLED</option>
                        </select>

                        <a
                          href={`tel:${hunt.phone}`}
                          className="h-8 px-3 bg-[#071A2B] hover:bg-[#0B2239] text-white text-xs font-bold rounded flex items-center transition"
                        >
                          Call
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* DIRECT BUYER INQUIRIES (public.buyer_inquiries) */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-gray-900 text-sm">
                    Live Buyer Inquiries (public.buyer_inquiries)
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Direct requests submitted via "I'm Interested" and car detail inquiry forms.
                  </p>
                </div>
                <span className="text-xs font-semibold text-gray-600 bg-gray-100 px-2.5 py-1 rounded">
                  Total: {inquiries.length}
                </span>
              </div>

              {inquiries.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500">
                  No buyer inquiries in database yet. Inquiries submitted on vehicle pages appear here in real time.
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {inquiries.map((inq) => (
                    <div
                      key={inq.id}
                      className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-gray-50/60 transition"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-gray-900 text-sm">{inq.full_name}</span>
                          <span
                            className={`text-[9px] font-extrabold uppercase px-2 py-0.5 rounded tracking-wider ${
                              inq.status === 'new'
                                ? 'bg-red-100 text-[#EF233C]'
                                : inq.status === 'contacted'
                                ? 'bg-blue-100 text-blue-800'
                                : inq.status === 'viewing_scheduled'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {inq.status}
                          </span>
                          <span className="text-[10px] text-gray-400">
                            · {new Date(inq.created_at).toLocaleDateString()}
                          </span>
                        </div>

                        <p className="text-xs font-semibold text-[#071A2B]">
                          Vehicle: <span className="font-normal text-gray-700">{inq.car_title || 'General Enquiry'}</span>
                        </p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
                          <span>Phone: <strong className="text-gray-800">{inq.phone_number}</strong></span>
                          <span>Email: <strong className="text-gray-800">{inq.email}</strong></span>
                          <span>Location: <strong className="text-gray-800">{inq.location}</strong></span>
                        </div>

                        {inq.notes && (
                          <p className="text-xs text-gray-500 italic bg-gray-50 p-2 rounded border border-gray-100 mt-1">
                            "{inq.notes}"
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={inq.status}
                          onChange={(e) =>
                            updateInquiryStatus(inq.id, e.target.value as InquiryDetailedStatus)
                          }
                          className="h-8 px-2 text-xs bg-gray-50 border border-gray-200 rounded font-medium text-gray-700 outline-none"
                        >
                          <option value="new">Status: NEW</option>
                          <option value="contacted">Status: CONTACTED</option>
                          <option value="qualified">Status: QUALIFIED</option>
                          <option value="viewing_scheduled">Status: VIEWING SCHEDULED</option>
                          <option value="negotiating">Status: NEGOTIATING</option>
                          <option value="won">Status: WON</option>
                          <option value="lost">Status: LOST</option>
                          <option value="closed">Status: CLOSED</option>
                        </select>

                        <a
                          href={`tel:${inq.phone_number}`}
                          className="h-8 px-3 bg-[#071A2B] hover:bg-[#0B2239] text-white text-xs font-bold rounded flex items-center transition"
                        >
                          Call Buyer
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* AI BARGAINING NEGOTIATION LEADS (public.vehicle_negotiations) */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-gray-900 text-sm">
                    AI Price Negotiations &amp; Offers (public.vehicle_negotiations)
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Buyer negotiation sessions initiated from vehicle detail pages, routed to each owning dealer.
                  </p>
                </div>
                <span className="text-xs font-semibold text-gray-600 bg-gray-100 px-2.5 py-1 rounded">
                  Total: {adminNegotiations.length}
                </span>
              </div>

              {adminNegotiations.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500">
                  No AI vehicle negotiation sessions logged yet.
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {adminNegotiations.map((neg) => (
                    <div
                      key={neg.id}
                      className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-gray-50/60 transition"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-gray-900 text-sm">{neg.buyer_name}</span>
                          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                            {neg.status}
                          </span>
                          <span className="text-xs font-semibold text-[#EF233C]">
                            {neg.car_title}
                          </span>
                          {neg.dealer_name && (
                            <span className="text-xs text-gray-500">· Dealer: {neg.dealer_name}</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 tabular-nums">
                          <span>Email: <strong className="text-gray-800">{neg.buyer_email}</strong></span>
                          <span>Asking: <strong className="text-gray-800">₦{Number(neg.asking_price).toLocaleString()}</strong></span>
                          {neg.latest_offer_amount && (
                            <span>Buyer Offer: <strong className="text-emerald-700">₦{Number(neg.latest_offer_amount).toLocaleString()}</strong></span>
                          )}
                          {neg.dealer_counter_amount && (
                            <span>Dealer Counter: <strong className="text-blue-700">₦{Number(neg.dealer_counter_amount).toLocaleString()}</strong></span>
                          )}
                          {neg.minimum_price && (
                            <span>Private Floor: <strong className="text-amber-700">₦{Number(neg.minimum_price).toLocaleString()}</strong></span>
                          )}
                        </div>
                        {neg.ai_summary && (
                          <p className="text-xs text-gray-500 italic">{neg.ai_summary}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: VEHICLE INSPECTIONS (public.vehicle_inspections) */}
        {activeTab === 'inspections' && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-900 text-sm">
                  Vehicle Inspections & Audit Logs (public.vehicle_inspections)
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  150+ point physical inspections conducted by MANIFOLD technicians before vehicle listing.
                </p>
              </div>
              <span className="text-xs font-semibold text-gray-600 bg-gray-100 px-2.5 py-1 rounded">
                Audited Vehicles: {inspections.length}
              </span>
            </div>

            {inspections.length === 0 ? (
              <div className="p-8 text-center text-xs text-gray-500">
                No inspection reports filed yet. All published vehicles pass through physical inspection before launch.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-gray-600">
                  <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                    <tr>
                      <th className="py-3 px-4">Vehicle</th>
                      <th className="py-3 px-4">Inspector</th>
                      <th className="py-3 px-4">Overall Score</th>
                      <th className="py-3 px-4">Engine / Trans</th>
                      <th className="py-3 px-4">Electrical / Body</th>
                      <th className="py-3 px-4">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {inspections.map((insp) => (
                      <tr key={insp.id} className="hover:bg-gray-50 transition">
                        <td className="py-3.5 px-4 font-bold text-gray-900">{insp.car_title}</td>
                        <td className="py-3.5 px-4">{insp.inspector_name}</td>
                        <td className="py-3.5 px-4 font-extrabold text-emerald-600">
                          {insp.overall_score}/100
                        </td>
                        <td className="py-3.5 px-4">
                          {insp.engine_score}% / {insp.transmission_score}%
                        </td>
                        <td className="py-3.5 px-4">
                          {insp.electrical_score}% / {insp.body_frame_score}%
                        </td>
                        <td className="py-3.5 px-4 text-gray-400">
                          {new Date(insp.inspection_date).toLocaleDateString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: CAR VIDEO BLOG & MEDIA CMS */}
        {activeTab === 'media' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-extrabold text-[#071A2B] font-display">
                    Car Video Blog Management
                  </h2>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Published editorial videos automatically appear on the homepage Car Video Blog section and /video-blog.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void refreshAdminVideos()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-gray-200 hover:border-[#071A2B] rounded-lg text-xs font-semibold text-gray-700 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingMedia(null);
                      setShowAddMediaModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold uppercase tracking-wider rounded-lg shadow transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Video Post</span>
                  </button>
                </div>
              </div>

              {/* Filter & Search Toolbar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-gray-100">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Scope Toggle */}
                  <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
                    {(
                      [
                        { id: 'editorial', label: 'Video Blog' },
                        { id: 'vehicle', label: 'Vehicle Walkarounds' },
                        { id: 'all', label: 'All' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setVideoScopeFilter(opt.id)}
                        className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                          videoScopeFilter === opt.id
                            ? 'bg-[#071A2B] text-white shadow-sm'
                            : 'text-gray-600 hover:text-gray-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Status Filter */}
                  <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
                    {(['all', 'published', 'draft', 'archived'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setVideoStatusFilter(st)}
                        className={`px-3 py-1.5 rounded-md text-xs font-bold capitalize transition cursor-pointer ${
                          videoStatusFilter === st
                            ? 'bg-[#EF233C] text-white shadow-sm'
                            : 'text-gray-600 hover:text-gray-900'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={mediaSearchTerm}
                      onChange={(e) => setMediaSearchTerm(e.target.value)}
                      placeholder="Search title, category, description..."
                      className="w-full h-9 pl-9 pr-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:bg-white focus:border-[#071A2B] outline-none"
                    />
                  </div>

                  <select
                    value={videoSortOrder}
                    onChange={(e) => setVideoSortOrder(e.target.value as 'newest' | 'oldest')}
                    aria-label="Sort videos"
                    className="h-9 px-2.5 bg-gray-50 border border-gray-200 rounded-lg text-xs font-semibold text-gray-700"
                  >
                    <option value="newest">Newest First</option>
                    <option value="oldest">Oldest First</option>
                  </select>
                </div>
              </div>
            </div>

            {filteredMedia.length === 0 ? (
              <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center space-y-3">
                <Video className="w-9 h-9 text-[#EF233C] mx-auto" />
                <h3 className="text-base font-bold text-[#071A2B]">No Videos Found</h3>
                <p className="text-xs text-gray-500 max-w-md mx-auto">
                  {mediaList.length === 0
                    ? 'Add your first automotive review, walkaround, or buying guide video to populate the Car Video Blog.'
                    : 'No videos match the current search or status filters.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingMedia(null);
                    setShowAddMediaModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold rounded-lg shadow cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Video Post</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredMedia.map((video) => {
                  const isBusy = busyVideoId === video.id;
                  const statusColor =
                    video.status === 'published'
                      ? 'bg-emerald-600 text-white'
                      : video.status === 'archived'
                      ? 'bg-gray-600 text-white'
                      : 'bg-amber-500 text-white';
                  return (
                    <div
                      key={video.id}
                      className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm flex flex-col justify-between hover:shadow-md transition"
                    >
                      <div>
                        <div className="relative aspect-video bg-[#071A2B] overflow-hidden group">
                          {video.thumbnail_url ? (
                            <img
                              src={video.thumbnail_url}
                              alt={video.title}
                              className="w-full h-full object-cover filter brightness-90 group-hover:scale-105 transition duration-300"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-white/40">
                              <Video className="w-8 h-8" />
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20" />

                          <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5">
                              <span className="bg-[#EF233C] text-white text-[9px] font-extrabold uppercase px-2 py-0.5 rounded">
                                {video.category}
                              </span>
                              <span className={`text-[9px] font-extrabold uppercase px-2 py-0.5 rounded ${statusColor}`}>
                                {video.status}
                              </span>
                            </div>

                            {video.is_primary && (
                              <span className="bg-amber-400 text-gray-900 text-[9px] font-black uppercase px-2 py-0.5 rounded flex items-center gap-1 shadow">
                                <Star className="w-3 h-3 fill-current" />
                                Primary
                              </span>
                            )}
                          </div>

                          {video.duration && (
                            <span className="absolute bottom-2 right-2 bg-black/80 text-white text-[10px] px-1.5 py-0.5 rounded font-mono">
                              {video.duration}
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => setPreviewVideo(video)}
                            className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition bg-black/40 cursor-pointer"
                            title="Preview Embedded Video"
                          >
                            <div className="w-11 h-11 rounded-full bg-[#EF233C] text-white flex items-center justify-center shadow-lg">
                              <Play className="w-5 h-5 fill-current ml-0.5" />
                            </div>
                          </button>
                        </div>

                        <div className="p-4 space-y-2">
                          <h4 className="text-xs sm:text-sm font-bold text-[#071A2B] line-clamp-2 leading-snug">
                            {video.title}
                          </h4>

                          {video.car_title ? (
                            <div className="text-[11px] font-semibold text-[#071A2B] bg-blue-50 px-2 py-1 rounded border border-blue-100 flex items-center gap-1.5">
                              <CarIcon className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                              <span className="truncate">Vehicle: {video.car_title}</span>
                            </div>
                          ) : (
                            <div className="text-[11px] text-gray-500 flex items-center justify-between">
                              <span>Car Video Blog · {video.video_provider.toUpperCase()}</span>
                              <span className="tabular-nums">
                                {video.published_at
                                  ? new Date(video.published_at).toLocaleDateString('en-NG')
                                  : 'Unpublished'}
                              </span>
                            </div>
                          )}

                          <p className="text-[11px] text-gray-500 line-clamp-2 leading-relaxed">
                            {video.description}
                          </p>
                        </div>
                      </div>

                      <div className="p-3 bg-gray-50 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5">
                          {video.status !== 'published' ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleVideoStatus(video, 'published')}
                              className="text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 rounded border border-emerald-200 transition cursor-pointer disabled:opacity-50"
                            >
                              Publish
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleVideoStatus(video, 'draft')}
                              className="text-[10px] font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 rounded border border-amber-200 transition cursor-pointer disabled:opacity-50"
                            >
                              Unpublish
                            </button>
                          )}

                          {video.status !== 'archived' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleVideoStatus(video, 'archived')}
                              className="text-[10px] font-bold text-gray-700 bg-white hover:bg-gray-100 px-2 py-1 rounded border border-gray-200 transition cursor-pointer disabled:opacity-50"
                              title="Archive Video"
                            >
                              Archive
                            </button>
                          )}

                          {video.car_id && !video.is_primary && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSetPrimaryVideo(video)}
                              className="text-[10px] font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 px-2 py-1 rounded border border-amber-200 transition cursor-pointer disabled:opacity-50"
                            >
                              Make Primary
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewVideo(video)}
                            className="p-1.5 text-gray-600 hover:text-[#071A2B] hover:bg-gray-100 rounded cursor-pointer"
                            title="Preview Player"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          {!video.car_id && video.status === 'published' && (
                            <a
                              href={`/video-blog/${encodeURIComponent(video.slug)}`}
                              onClick={(e) => {
                                e.preventDefault();
                                navigate(`/video-blog/${encodeURIComponent(video.slug)}`);
                              }}
                              className="p-1.5 text-gray-500 hover:text-gray-900 rounded"
                              title="Open Public Blog Post"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setEditingMedia(video);
                              setShowAddMediaModal(true);
                            }}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded cursor-pointer"
                            title="Edit Video"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setVideoToDelete(video)}
                            className="p-1.5 text-red-500 hover:bg-red-50 rounded cursor-pointer disabled:opacity-50"
                            title="Delete Video"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: BRANDS (public.car_brand_inventory / public.car_brands) */}
        {activeTab === 'brands' && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-900 text-sm">
                  Car Brands Inventory ({brands.length})
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Registered manufacturers with live published vehicle counts from car_brand_inventory.
                </p>
              </div>
              <button
                onClick={openCreateBrandModal}
                className="inline-flex items-center gap-1 text-xs font-bold text-white bg-[#EF233C] px-3 py-1.5 rounded-lg shadow hover:bg-[#d91b32] transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Brand</span>
              </button>
            </div>

            {brands.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-gray-800">No car brands registered yet</p>
                <p className="text-xs text-gray-500">
                  Add a manufacturer to make it available for vehicle listings and search filters.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4 p-5">
                {brands.map((b) => {
                  const isActive = b.is_active ?? true;
                  return (
                    <div
                      key={b.id}
                      className={`p-4 rounded-xl border transition flex flex-col items-center text-center space-y-2 ${
                        isActive
                          ? 'border-gray-200 bg-gray-50 hover:bg-white hover:shadow'
                          : 'border-gray-200 bg-gray-100/70 opacity-75'
                      }`}
                    >
                      <div className="w-11 h-11 rounded-full bg-white shadow-sm border border-gray-100 flex items-center justify-center font-bold text-gray-800 text-sm overflow-hidden">
                        {b.logo_url ? (
                          <img
                            src={b.logo_url}
                            alt={b.name}
                            className="w-full h-full object-contain p-1.5"
                            onError={(ev) => {
                              ev.currentTarget.style.display = 'none';
                              const fallback = ev.currentTarget.nextElementSibling as HTMLElement | null;
                              if (fallback) fallback.style.display = 'inline';
                            }}
                          />
                        ) : null}
                        <span style={{ display: b.logo_url ? 'none' : 'inline' }}>
                          {b.name.substring(0, 2).toUpperCase()}
                        </span>
                      </div>

                      <div className="space-y-0.5 w-full">
                        <span className="font-bold text-xs text-gray-900 block truncate">
                          {b.name}
                        </span>
                        <span className="text-[10px] text-gray-400 block truncate">/{b.slug}</span>
                      </div>

                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100 tabular-nums">
                        {FORMAT_NUMBER(b.car_count ?? 0)} {(b.car_count ?? 0) === 1 ? 'car' : 'cars'}
                      </span>

                      <div className="flex flex-wrap items-center justify-center gap-1 pt-0.5">
                        {b.is_featured && (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            Featured
                          </span>
                        )}
                        <span
                          className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                            isActive
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-gray-200 text-gray-600'
                          }`}
                        >
                          {isActive ? 'Active' : 'Inactive'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 pt-1 w-full">
                        <button
                          type="button"
                          onClick={() => openEditBrandModal(b)}
                          className="flex-1 py-1 text-[10px] font-semibold text-gray-700 bg-white border border-gray-200 rounded hover:border-gray-300 transition"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleBrandActive(b)}
                          className="flex-1 py-1 text-[10px] font-semibold text-gray-600 bg-white border border-gray-200 rounded hover:border-gray-300 transition"
                        >
                          {isActive ? 'Disable' : 'Enable'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 6: VEHICLE TYPES (public.car_types) */}
        {activeTab === 'types' && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-900 text-sm">
                  Body Types & Categories (public.car_types)
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Classification taxonomy used by homepage browsables and search filters.
                </p>
              </div>
              <button
                onClick={() => setNewTypeModal(true)}
                className="inline-flex items-center gap-1 text-xs font-bold text-white bg-[#EF233C] px-3 py-1.5 rounded-lg shadow"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Type</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 p-5">
              {bodyTypes.map((t) => (
                <div
                  key={t.id}
                  className="p-4 rounded-xl border border-gray-200 bg-gray-50 flex items-start justify-between"
                >
                  <div>
                    <h4 className="font-bold text-xs text-gray-900">{t.name}</h4>
                    <p className="text-[11px] text-gray-500 mt-0.5">{t.description || 'Vehicle category'}</p>
                  </div>
                  <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                    Active
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 7: DEALER ACCOUNTS & APPROVALS */}
        {activeTab === 'dealers' && (
          <AdminDealersView
            accounts={dealerDirectory.accounts}
            migrationRequired={dealerDirectory.migrationRequired}
            loading={loadingDealers}
            error={dealerDirectory.error}
            onRefresh={loadDealerDirectory}
            onOpenAddDealer={() => setNewDealerModal(true)}
            onNotify={notify}
          />
        )}

        {/* TAB 7B: DEALER MANAGEMENT TABLE */}
        {activeTab === 'dealer-management' && (
          <AdminDealerManagement
            onNotify={(_type, msg) => notify(msg)}
            onStatusChanged={loadDealerDirectory}
          />
        )}

        {/* TAB 8: SALES & COMMISSIONS */}
        {activeTab === 'sales' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-gray-900 text-sm">
                    Completed & Escrow Sales (public.sales)
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Transactions facilitated through MANIFOLD brokerage.
                  </p>
                </div>
                <span className="text-xs font-semibold text-gray-600 bg-gray-100 px-2.5 py-1 rounded">
                  Total Sales: {sales.length}
                </span>
              </div>

              {sales.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500">
                  No vehicle sales finalized yet. Completed deals and server-calculated commissions will be listed here.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-gray-600">
                    <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                      <tr>
                        <th className="py-3 px-4">Vehicle</th>
                        <th className="py-3 px-4">Buyer</th>
                        <th className="py-3 px-4">Sale Price</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {sales.map((sale) => (
                        <tr key={sale.id} className="hover:bg-gray-50 transition">
                          <td className="py-3.5 px-4 font-bold text-gray-900">{sale.car_title}</td>
                          <td className="py-3.5 px-4">{sale.buyer_name}</td>
                          <td className="py-3.5 px-4 font-bold text-gray-900">
                            {FORMAT_CURRENCY(sale.sale_price)}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase px-2 py-0.5 rounded">
                              {sale.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-gray-400">
                            {new Date(sale.sale_date).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Commissions */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-gray-100">
                <h3 className="font-bold text-gray-900 text-sm">
                  Brokerage Commissions (public.commissions)
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  MANIFOLD commission ledger (computed server-side from active commission tiers and dealer agreements).
                </p>
              </div>

              {commissions.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500">
                  No commission entries recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {commissions.map((c) => (
                    <div key={c.id} className="p-4 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-mono text-gray-400 text-[11px] block">{c.id}</span>
                        <span className="font-bold text-gray-900">
                          {c.commission_rate}% Brokerage Fee
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="font-extrabold text-emerald-600 block">
                          {FORMAT_CURRENCY(c.commission_amount)}
                        </span>
                        <span className="text-[10px] uppercase font-bold text-gray-400">
                          {c.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 8: COMMISSION CONTROL & CALCULATOR (PHASE 4 REQUIREMENT) */}
        {activeTab === 'commissions' && (
          <div className="space-y-6">
            {/* Header with Title and Add Action */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-8">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-widest text-[#EF233C] bg-red-50 border border-red-200 px-2.5 py-0.5 rounded-full">
                      Revenue & Monetization
                    </span>
                    <span className="text-xs text-gray-400">·</span>
                    <span className="text-xs font-semibold text-emerald-600">
                      Authoritative (public.commission_rules)
                    </span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-gray-900 font-display">
                    Commission Control & Fee Schedule
                  </h2>
                  <p className="text-xs sm:text-sm text-gray-500 max-w-2xl leading-relaxed">
                    Configure platform commission brackets, percentage rates, and fee overrides. All rules are evaluated dynamically by the marketplace and dealer pricing intelligence engines.
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <button
                    onClick={loadLiveSupabaseData}
                    className="p-2.5 border border-gray-200 hover:bg-gray-50 rounded-xl text-gray-600 transition"
                    title="Refresh Rules"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                  <button
                    onClick={handleOpenAddRule}
                    className="px-4 py-2.5 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold uppercase tracking-wider rounded-xl transition flex items-center gap-2 shadow-sm"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Commission Rule</span>
                  </button>
                </div>
              </div>

              {/* Commission Metrics Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-6 pt-6 border-t border-gray-100">
                <div className="bg-gray-50 p-4 rounded-xl border border-gray-200/60">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                    Total Tiers
                  </span>
                  <div className="text-2xl font-extrabold text-gray-900">
                    {commissionRules.length}
                  </div>
                  <span className="text-[11px] text-gray-500 mt-0.5 block">Configured brackets</span>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border border-gray-200/60">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                    Active Rules
                  </span>
                  <div className="text-2xl font-extrabold text-emerald-600">
                    {commissionRules.filter((r) => r.is_active).length}
                  </div>
                  <span className="text-[11px] text-gray-500 mt-0.5 block">Enforced in pricing</span>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border border-gray-200/60">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                    Rate Range
                  </span>
                  <div className="text-2xl font-extrabold text-gray-900">
                    {commissionRules.length > 0
                      ? `${Math.min(...commissionRules.map((r) => r.commission_percentage))}% – ${Math.max(...commissionRules.map((r) => r.commission_percentage))}%`
                      : '0%'}
                  </div>
                  <span className="text-[11px] text-gray-500 mt-0.5 block">Min to max rates</span>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border border-gray-200/60">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                    Model Type
                  </span>
                  <div className="text-2xl font-extrabold text-[#EF233C]">
                    Success-Only
                  </div>
                  <span className="text-[11px] text-gray-500 mt-0.5 block">0 upfront listing fee</span>
                </div>
              </div>
            </div>

            {/* Interactive Commission Simulator / Testing Tool */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-8 space-y-5">
              <div className="flex items-center gap-2 border-b border-gray-100 pb-4">
                <Calculator className="w-5 h-5 text-[#EF233C]" />
                <div>
                  <h3 className="font-bold text-gray-900 text-sm">
                    Live Commission Calculator & Rule Simulator
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Test how current active commission rules calculate platform fees and dealer payouts for any vehicle price.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Price input & chips */}
                <div className="space-y-3">
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider">
                    Test Vehicle Asking Price (NGN)
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-xs font-bold text-gray-400">
                      ₦
                    </span>
                    <input
                      type="text"
                      value={testPrice}
                      onChange={(e) => setTestPrice(e.target.value)}
                      placeholder="35,000,000"
                      className="w-full h-11 pl-8 pr-3 text-sm font-bold text-gray-900 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:border-[#EF233C]"
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {['7,500,000', '15,000,000', '25,000,000', '45,000,000', '75,000,000'].map((p) => (
                      <button
                        key={p}
                        onClick={() => setTestPrice(p)}
                        className="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-600 text-[11px] font-semibold rounded-lg transition"
                      >
                        ₦{p}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Simulator Live Breakdown Output */}
                <div className="lg:col-span-2">
                  {calcResult && calcResult.applicable ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="p-4 rounded-xl bg-gray-50 border border-gray-200">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                          Matched Tier Rule
                        </span>
                        <div className="text-sm font-bold text-gray-900">
                          {calcResult.ruleName}
                        </div>
                        <span className="text-xs font-extrabold text-[#EF233C] mt-1 block">
                          {calcResult.commissionPercentage}% Rate {calcResult.fixedFee > 0 ? `+ ₦${calcResult.fixedFee.toLocaleString()}` : ''}
                        </span>
                      </div>

                      <div className="p-4 rounded-xl bg-red-50/60 border border-red-100">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-red-500 block mb-1">
                          MANIFOLD Commission
                        </span>
                        <div className="text-lg font-extrabold text-gray-900">
                          ₦{calcResult.estimatedCommission.toLocaleString()}
                        </div>
                        <span className="text-[11px] text-gray-500 mt-1 block">Platform brokerage fee</span>
                      </div>

                      <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 block mb-1">
                          Dealer Net Proceeds
                        </span>
                        <div className="text-lg font-extrabold text-emerald-700">
                          ₦{calcResult.estimatedDealerProceeds.toLocaleString()}
                        </div>
                        <span className="text-[11px] text-emerald-600 mt-1 block">
                          {(100 - calcResult.commissionPercentage).toFixed(2)}% of transaction
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-6 text-center text-xs text-gray-400 border border-dashed border-gray-200 rounded-xl">
                      Enter a valid price above to test active commission tier calculation.
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Rules Table */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="p-5 border-b border-gray-100 flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-gray-900 text-sm">
                    Commission Rules Ledger
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Live rows from <code>public.commission_rules</code>.
                  </p>
                </div>
                <span className="text-xs font-semibold text-gray-500 bg-gray-100 px-2.5 py-1 rounded">
                  {commissionRules.length} Rules Defined
                </span>
              </div>

              {commissionRules.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500">
                  No commission rules found in database. Click "Add Commission Rule" to create one.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-gray-600">
                    <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                      <tr>
                        <th className="py-3 px-5">Tier Name</th>
                        <th className="py-3 px-5">Price Range (NGN)</th>
                        <th className="py-3 px-5">Commission Rate</th>
                        <th className="py-3 px-5">Fixed Fee</th>
                        <th className="py-3 px-5">Status</th>
                        <th className="py-3 px-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {commissionRules.map((rule) => (
                        <tr key={rule.id} className="hover:bg-gray-50 transition">
                          <td className="py-3.5 px-5 font-bold text-gray-900">
                            {rule.name}
                          </td>
                          <td className="py-3.5 px-5">
                            ₦{rule.min_price.toLocaleString()} –{' '}
                            {rule.max_price
                              ? `₦${rule.max_price.toLocaleString()}`
                              : 'No Max (Uncapped)'}
                          </td>
                          <td className="py-3.5 px-5 font-extrabold text-[#EF233C]">
                            {rule.commission_percentage}%
                          </td>
                          <td className="py-3.5 px-5 text-gray-500">
                            {rule.fixed_fee > 0 ? `₦${rule.fixed_fee.toLocaleString()}` : '₦0'}
                          </td>
                          <td className="py-3.5 px-5">
                            <button
                              onClick={() => handleToggleRule(rule)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase transition ${
                                rule.is_active
                                  ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                  : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  rule.is_active ? 'bg-emerald-500' : 'bg-gray-400'
                                }`}
                              />
                              <span>{rule.is_active ? 'Active' : 'Inactive'}</span>
                            </button>
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => handleOpenEditRule(rule)}
                                className="p-1.5 text-gray-400 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition"
                                title="Edit Rule"
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteRule(rule.id, rule.name)}
                                className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition"
                                title="Delete Rule"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 9: MARKET INTELLIGENCE CENTRE */}
        {activeTab === 'intelligence' && (
          <AdminMarketIntelligenceView />
        )}

        {/* TAB 9A: AI CONTROL CENTRE */}
        {activeTab === 'ai-control' && (
          <AdminAiControlCentreView />
        )}

        {/* TAB 9B: GAME PLAYERS DIRECTORY */}
        {activeTab === 'players' && (
          <AdminGamePlayersView />
        )}

        {/* TAB 9C: GAME WORLD SAFETY & CHAT MODERATION */}
        {activeTab === 'moderation' && (
          <AdminModerationView />
        )}

        {/* TAB 9D: GAME BILLBOARD & DEALER ADVERTISING QUOTAS */}
        {activeTab === 'billboards' && (
          <AdminBillboardView />
        )}

        {/* TAB 9E: GAME MISSIONS CONFIGURATION */}
        {activeTab === 'missions' && (
          <AdminMissionsView />
        )}

        {/* TAB 9F: DEALER SUBSCRIPTIONS & PLANS */}
        {activeTab === 'subscriptions' && (
          <AdminSubscriptionsView onNotify={(msg) => setStatusNotification(msg)} />
        )}

        {/* TAB 10: DATABASE & SETTINGS */}
        {activeTab === 'settings' && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-6">
            <div>
              <h3 className="font-bold text-gray-900 text-sm">
                Supabase Authoritative Architecture
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                MANIFOLD connects directly to Supabase PostgreSQL. RLS ensures client-side security.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 bg-gray-50 rounded-xl border border-gray-200 space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 block">
                  Authoritative Admin
                </span>
                <p className="font-bold text-gray-900 text-sm">newwavereporters@gmail.com</p>
                <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 inline-block">
                  Active in public.admin_users
                </span>
              </div>

              <div className="p-4 bg-gray-50 rounded-xl border border-gray-200 space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 block">
                  Connection Status
                </span>
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      supabaseActive ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                  <span className="font-bold text-gray-900 text-sm">
                    {supabaseActive ? 'Live & Connected' : 'Configuration Pending'}
                  </span>
                </div>
                <button
                  onClick={() => setShowSupabaseModal(true)}
                  className="text-xs text-blue-600 font-bold hover:underline block"
                >
                  Configure Supabase Keys →
                </button>
              </div>
            </div>

            <div className="p-4 rounded-xl border border-blue-200 bg-blue-50 text-blue-900 text-xs space-y-1">
              <span className="font-bold block">Authoritative Schema Tables:</span>
              <p className="text-[11px] leading-relaxed text-blue-800">
                profiles, admin_users, car_brands, car_models, car_types, dealers, cars, car_media,
                car_images, vehicle_verifications, vehicle_inspections, buyer_inquiries, car_hunt_requests,
                viewings, sales, commissions, favorites, saved_searches, notifications, audit_logs.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* FULL ADD CAR MODAL */}
      {showAddCarModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/75 backdrop-blur-sm p-4 sm:p-6 lg:p-10 flex items-start justify-center animate-in fade-in duration-200">
          <div className="bg-[#F7F8FA] w-full max-w-5xl rounded-3xl shadow-2xl border border-gray-200 overflow-hidden my-auto">
            <div className="bg-[#071A2B] px-6 py-5 text-white flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#EF233C] flex items-center justify-center text-white shadow">
                  <CarIcon className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base font-display">Add Verified Vehicle</h3>
                  <p className="text-[10px] text-gray-300 uppercase tracking-widest mt-0.5">
                    MANIFOLD Video-First Inventory CMS (public.cars)
                  </p>
                </div>
              </div>

              <button
                onClick={closeAddCarModal}
                className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-white/10 transition"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="p-6 sm:p-8">
              <CarForm
                isEditMode={false}
                isSaving={isSavingCar}
                onSave={handleCreateCarSave}
                onCancel={closeAddCarModal}
              />
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT MEDIA VIDEO MODAL */}
      <MediaVideoModal
        isOpen={showAddMediaModal}
        onClose={() => {
          setShowAddMediaModal(false);
          setEditingMedia(null);
        }}
        cars={inventoryList}
        initialVideo={editingMedia}
        onSave={handleSaveMedia}
      />

      {/* ADD / EDIT BRAND MODAL */}
      {newBrandModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-gray-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="font-bold text-gray-900 text-sm">
                {editingBrand ? `Edit Brand: ${editingBrand.name}` : 'Add New Car Brand'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setNewBrandModal(false);
                  setEditingBrand(null);
                  setBrandFormError(null);
                }}
                className="text-gray-400 hover:text-gray-600 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {brandFormError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                {brandFormError}
              </div>
            )}

            <form onSubmit={handleSaveBrand} className="space-y-3">
              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                  Brand Name <span className="text-[#EF233C]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newBrandName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewBrandName(val);
                    if (!newBrandSlugTouched) {
                      setNewBrandSlug(formatBrandSlug(val));
                    }
                  }}
                  placeholder="e.g. Porsche, Bentley"
                  className="w-full h-10 px-3 border border-gray-200 rounded-lg text-xs"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                  Slug
                </label>
                <input
                  type="text"
                  value={newBrandSlug}
                  onChange={(e) => {
                    setNewBrandSlugTouched(true);
                    setNewBrandSlug(e.target.value);
                  }}
                  placeholder="e.g. porsche"
                  className="w-full h-10 px-3 border border-gray-200 rounded-lg text-xs font-mono text-gray-700"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                  Logo URL (Optional)
                </label>
                <input
                  type="url"
                  value={newBrandLogoUrl}
                  onChange={(e) => setNewBrandLogoUrl(e.target.value)}
                  placeholder="https://example.com/logo.png"
                  className="w-full h-10 px-3 border border-gray-200 rounded-lg text-xs"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                  Description (Optional)
                </label>
                <textarea
                  rows={2}
                  value={newBrandDescription}
                  onChange={(e) => setNewBrandDescription(e.target.value)}
                  placeholder="Brief overview of the manufacturer..."
                  className="w-full p-3 border border-gray-200 rounded-lg text-xs resize-none"
                />
              </div>

              <div className="flex items-center gap-5 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-gray-700 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newBrandIsFeatured}
                    onChange={(e) => setNewBrandIsFeatured(e.target.checked)}
                    className="rounded text-[#EF233C] focus:ring-[#EF233C]"
                  />
                  <span>Featured Brand</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-gray-700 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newBrandIsActive}
                    onChange={(e) => setNewBrandIsActive(e.target.checked)}
                    className="rounded text-[#EF233C] focus:ring-[#EF233C]"
                  />
                  <span>Active</span>
                </label>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingBrand}
                  onClick={() => {
                    setNewBrandModal(false);
                    setEditingBrand(null);
                    setBrandFormError(null);
                  }}
                  className="flex-1 py-2 text-xs font-semibold text-gray-600 border border-gray-200 rounded-lg disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBrand}
                  className="flex-1 py-2 text-xs font-bold text-white bg-[#EF233C] rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {savingBrand ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>{editingBrand ? 'Update Brand' : 'Save Brand'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD VEHICLE TYPE MODAL */}
      {newTypeModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl border border-gray-200 p-6 space-y-4">
            <h3 className="font-bold text-gray-900 text-sm">Add Vehicle Type</h3>
            <form onSubmit={handleCreateType} className="space-y-3">
              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                  Type Name
                </label>
                <input
                  type="text"
                  required
                  value={newTypeName}
                  onChange={(e) => setNewTypeName(e.target.value)}
                  placeholder="e.g. Convertible, Crossover"
                  className="w-full h-10 px-3 border border-gray-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={newTypeDescription}
                  onChange={(e) => setNewTypeDescription(e.target.value)}
                  placeholder="e.g. Open-top luxury cruisers"
                  className="w-full h-10 px-3 border border-gray-200 rounded-lg text-xs"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewTypeModal(false)}
                  className="flex-1 py-2 text-xs font-semibold text-gray-600 border border-gray-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 text-xs font-bold text-white bg-[#EF233C] rounded-lg"
                >
                  Save Type
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD DEALER MODAL */}
      {newDealerModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl border border-gray-200 p-6 space-y-4">
            <h3 className="font-bold text-gray-900 text-sm">Add Partner Dealer</h3>
            <form onSubmit={handleCreateDealer} className="space-y-3">
              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                  Dealership Name
                </label>
                <input
                  type="text"
                  required
                  value={newDealerName}
                  onChange={(e) => setNewDealerName(e.target.value)}
                  placeholder="e.g. Apex Luxury Victoria Island"
                  className="w-full h-10 px-3 border border-gray-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                  City / Location
                </label>
                <input
                  type="text"
                  value={newDealerCity}
                  onChange={(e) => setNewDealerCity(e.target.value)}
                  className="w-full h-10 px-3 border border-gray-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                  Confidential Phone (Admin Only)
                </label>
                <input
                  type="text"
                  value={newDealerPhone}
                  onChange={(e) => setNewDealerPhone(e.target.value)}
                  placeholder="+234 800 000 0000"
                  className="w-full h-10 px-3 border border-gray-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                  Confidential Email (Admin Only)
                </label>
                <input
                  type="email"
                  value={newDealerEmail}
                  onChange={(e) => setNewDealerEmail(e.target.value)}
                  placeholder="inventory@dealer.ng"
                  className="w-full h-10 px-3 border border-gray-200 rounded-lg text-xs"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewDealerModal(false)}
                  className="flex-1 py-2 text-xs font-semibold text-gray-600 border border-gray-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 text-xs font-bold text-white bg-[#EF233C] rounded-lg"
                >
                  Save Dealer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE VEHICLE SAFETY MODAL */}
      {carToDelete && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-gray-200 p-6 space-y-4">
            <div className="w-12 h-12 rounded-full bg-red-50 text-[#EF233C] flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1.5">
              <h3 className="font-bold text-gray-900 text-lg font-display">Delete Vehicle?</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                This will permanently delete <strong>{carToDelete.title}</strong> from Supabase.
              </p>
            </div>

            <div className="pt-2 flex items-center gap-3">
              <button
                onClick={() => setCarToDelete(null)}
                className="flex-1 py-2.5 border border-gray-300 rounded-lg text-xs font-semibold text-gray-700 hover:bg-gray-100 transition"
              >
                Cancel
              </button>
              <button
                onClick={confirmDeleteCar}
                className="flex-1 py-2.5 bg-[#EF233C] hover:bg-[#d91b32] text-white rounded-lg text-xs font-bold uppercase tracking-wider transition shadow"
              >
                Delete Vehicle
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DUPLICATE VEHICLE CONFIRMATION MODAL */}
      {carToDuplicate && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-gray-200 p-6 space-y-4">
            <div className="w-12 h-12 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center mx-auto">
              <Copy className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1.5">
              <h3 className="font-bold text-gray-900 text-lg font-display">Duplicate Vehicle Listing?</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                Creates a new <strong>DRAFT</strong> listing based on <strong>{carToDuplicate.title}</strong> in Supabase. You can review and modify all details before publishing.
              </p>
            </div>

            <div className="pt-2 flex items-center gap-3">
              <button
                onClick={() => setCarToDuplicate(null)}
                className="flex-1 py-2.5 border border-gray-300 rounded-lg text-xs font-semibold text-gray-700 hover:bg-gray-100 transition"
              >
                Cancel
              </button>
              <button
                onClick={confirmDuplicateCar}
                className="flex-1 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold uppercase tracking-wider transition shadow"
              >
                Duplicate as Draft
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PREVIEW VIDEO BLOG POST MODAL */}
      {previewVideo && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#071A2B] w-full max-w-3xl rounded-2xl overflow-hidden shadow-2xl border border-white/15">
            <div className="px-5 py-3.5 bg-[#0B2239] flex items-center justify-between border-b border-white/10 text-white">
              <div className="min-w-0">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#EF233C] mr-2">
                  {previewVideo.category} · {previewVideo.status}
                </span>
                <h4 className="text-sm font-bold truncate">{previewVideo.title}</h4>
              </div>
              <button
                type="button"
                onClick={() => setPreviewVideo(null)}
                className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="aspect-video w-full bg-black">
              {(() => {
                const safeParsed = parseVideoBlogUrl(previewVideo.video_url);
                const src = safeParsed ? safeParsed.embedUrl : null;
                return src ? (
                  <iframe
                    src={src}
                    title={previewVideo.title}
                    className="w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-400 text-xs">
                    Embed preview unavailable for this link.
                  </div>
                );
              })()}
            </div>
            <div className="p-5 text-white space-y-2">
              <p className="text-xs text-gray-300 leading-relaxed">{previewVideo.description}</p>
            </div>
          </div>
        </div>
      )}

      {/* DELETE MEDIA SAFETY MODAL */}
      {videoToDelete && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-gray-200 p-6 space-y-4">
            <div className="w-12 h-12 rounded-full bg-red-50 text-[#EF233C] flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1.5">
              <h3 className="font-bold text-gray-900 text-lg font-display">Delete Video Post?</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                Permanently remove <strong>{videoToDelete.title}</strong> from the Car Video Blog? This cannot be undone.
              </p>
            </div>

            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setVideoToDelete(null)}
                className="flex-1 py-2.5 border border-gray-300 rounded-lg text-xs font-semibold text-gray-700 hover:bg-gray-100 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyVideoId)}
                onClick={() => void confirmDeleteVideo()}
                className="flex-1 py-2.5 bg-[#EF233C] hover:bg-[#d91b32] text-white rounded-lg text-xs font-bold uppercase tracking-wider transition shadow cursor-pointer disabled:opacity-50"
              >
                {busyVideoId ? 'Deleting...' : 'Delete Video'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT COMMISSION RULE MODAL */}
      {showRuleModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-gray-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <BadgeDollarSign className="w-5 h-5 text-[#EF233C]" />
                <h3 className="font-bold text-gray-900 text-sm font-display">
                  {editingRule ? 'Edit Commission Rule' : 'New Commission Rule'}
                </h3>
              </div>
              <button
                onClick={() => setShowRuleModal(false)}
                className="text-gray-400 hover:text-gray-600 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="space-y-4">
              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                  Tier Name <span className="text-[#EF233C]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={ruleFormName}
                  onChange={(e) => setRuleFormName(e.target.value)}
                  placeholder="e.g. Tier 2 (₦10M - ₦20M)"
                  className="w-full h-10 px-3 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 focus:outline-none focus:border-[#EF233C]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                    Min Price (NGN) <span className="text-[#EF233C]">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={ruleFormMinPrice}
                    onChange={(e) => setRuleFormMinPrice(e.target.value)}
                    placeholder="10000000"
                    className="w-full h-10 px-3 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 focus:outline-none focus:border-[#EF233C]"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                    Max Price (NGN)
                  </label>
                  <input
                    type="number"
                    disabled={ruleFormNoMax}
                    min="0"
                    value={ruleFormNoMax ? '' : ruleFormMaxPrice}
                    onChange={(e) => setRuleFormMaxPrice(e.target.value)}
                    placeholder={ruleFormNoMax ? 'No upper limit' : '19999999'}
                    className="w-full h-10 px-3 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 focus:outline-none focus:border-[#EF233C] disabled:bg-gray-100 disabled:text-gray-400"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="ruleNoMax"
                  checked={ruleFormNoMax}
                  onChange={(e) => setRuleFormNoMax(e.target.checked)}
                  className="rounded text-[#EF233C] focus:ring-[#EF233C]"
                />
                <label htmlFor="ruleNoMax" className="text-xs text-gray-600 font-medium">
                  No maximum limit (e.g. ₦50M+ uncapped bracket)
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                    Commission Rate (%) <span className="text-[#EF233C]">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    required
                    value={ruleFormPercentage}
                    onChange={(e) => setRuleFormPercentage(e.target.value)}
                    placeholder="1.5"
                    className="w-full h-10 px-3 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 focus:outline-none focus:border-[#EF233C]"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-700 uppercase block mb-1">
                    Fixed Fee (NGN)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={ruleFormFixedFee}
                    onChange={(e) => setRuleFormFixedFee(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 focus:outline-none focus:border-[#EF233C]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="ruleActive"
                  checked={ruleFormIsActive}
                  onChange={(e) => setRuleFormIsActive(e.target.checked)}
                  className="rounded text-[#EF233C] focus:ring-[#EF233C]"
                />
                <label htmlFor="ruleActive" className="text-xs text-gray-700 font-medium">
                  Active in calculations & pricing models
                </label>
              </div>

              <div className="pt-2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowRuleModal(false)}
                  className="flex-1 py-2.5 border border-gray-300 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-100 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRule}
                  className="flex-1 py-2.5 bg-[#EF233C] hover:bg-[#d91b32] text-white rounded-xl text-xs font-bold uppercase tracking-wider transition shadow flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {savingRule ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>{editingRule ? 'Update Rule' : 'Create Rule'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUPABASE CONNECTION SETTINGS MODAL */}
      <SupabaseSettingsModal
        isOpen={showSupabaseModal}
        onClose={() => setShowSupabaseModal(false)}
        onStatusChange={() => setSupabaseActive(checkIsSupabaseConfigured())}
      />
    </div>
  );
};
