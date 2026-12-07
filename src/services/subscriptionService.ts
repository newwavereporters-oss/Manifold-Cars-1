import { supabase } from '../lib/supabase';

export type SubscriptionStatus =
  | 'pending'
  | 'active'
  | 'expired'
  | 'cancelled'
  | 'rejected';

export interface SubscriptionPlan {
  id: string;
  name: string;
  slug: string | null;
  priceNgn: number;
  listingLimit: number;
  durationDays: number;
  description: string | null;
  features: string[];
  isActive: boolean;
  isDefault: boolean;
  sortOrder: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface DealerSubscriptionRecord {
  id: string;
  dealerId: string;
  dealerName?: string | null;
  dealerEmail?: string | null;
  dealerApprovalStatus?: string | null;
  planId: string | null;
  planName: string;
  listingLimit: number;
  priceNgn: number;
  durationDays: number;
  status: SubscriptionStatus;
  rawStatus: string;
  startsAt: string | null;
  expiresAt: string | null;
  paymentReference: string | null;
  paymentNotes: string | null;
  paymentEvidenceUrl: string | null;
  paymentMethod: string | null;
  requestedBy: string | null;
  requestedAt: string | null;
  activatedBy: string | null;
  activatedAt: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  qualifyingListingsUsed?: number;
}

export interface DealerSubscriptionOverview {
  dealerId: string;
  currentPlan: {
    id: string | null;
    name: string;
    planType: 'free' | 'paid';
    priceNgn: number;
    listingLimit: number;
    durationDays: number | null;
    status: SubscriptionStatus | 'free_tier';
    startsAt: string | null;
    expiresAt: string | null;
    isExpiredFallback: boolean;
  };
  usage: {
    usedListings: number;
    listingLimit: number;
    remainingListings: number;
    isAtLimit: boolean;
    publishedCount: number;
    soldCount: number;
    pendingReviewCount: number;
    reservedCount: number;
    draftCount: number;
    archivedCount: number;
  };
  activeSubscription: DealerSubscriptionRecord | null;
  pendingRequest: DealerSubscriptionRecord | null;
  subscriptions: DealerSubscriptionRecord[];
  availablePlans: SubscriptionPlan[];
  manualPaymentInstructions: {
    accountName: string;
    bankName: string;
    accountNumber: string;
    whatsappSupport: string;
    note: string;
  };
}

export interface AdminDealerDirectoryItem {
  id: string;
  name: string;
  email: string | null;
  approvalStatus: string | null;
  qualifyingListingsUsed: number;
}

export interface AdminSubscriptionOverview {
  plans: SubscriptionPlan[];
  subscriptions: DealerSubscriptionRecord[];
  pendingRequests: DealerSubscriptionRecord[];
  dealers: AdminDealerDirectoryItem[];
  summary: {
    totalPlans: number;
    activePlans: number;
    activeSubscriptions: number;
    pendingRequests: number;
    expiredOrCancelled: number;
  };
}

export interface SubmitManualPaymentRequestInput {
  planId: string;
  paymentReference: string;
  paymentNotes?: string | null;
  paymentEvidenceUrl?: string | null;
}

export interface SaveSubscriptionPlanInput {
  id?: string | null;
  name: string;
  slug?: string | null;
  priceNgn: number;
  listingLimit: number;
  durationDays: number;
  description?: string | null;
  features?: string[];
  isActive?: boolean;
}

export interface ActivateSubscriptionInput {
  subscriptionId?: string | null;
  dealerId?: string | null;
  planId?: string | null;
  paymentReference?: string | null;
  notes?: string | null;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function formatNairaPrice(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'Free';
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

class SubscriptionClientService {
  public async getPublicPlans(): Promise<SubscriptionPlan[]> {
    const res = await fetch('/api/subscription-plans');
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || 'Unable to load subscription plans.');
    }
    return Array.isArray(payload?.plans) ? payload.plans : [];
  }

  public async getDealerSubscription(): Promise<DealerSubscriptionOverview> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/dealer/subscription', { headers });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || 'Unable to load dealership subscription status.');
    }
    return payload as DealerSubscriptionOverview;
  }

  public async submitManualPaymentRequest(
    input: SubmitManualPaymentRequestInput
  ): Promise<{ subscription: DealerSubscriptionRecord; message: string }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/dealer/subscription/requests', {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || 'Unable to submit payment request.');
    }
    return {
      subscription: payload.subscription as DealerSubscriptionRecord,
      message:
        payload.message ||
        'Payment request submitted for administrator verification.',
    };
  }

  public async getAdminSubscriptionsOverview(
    search?: string
  ): Promise<AdminSubscriptionOverview> {
    const headers = await getAuthHeaders();
    const qs = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
    const res = await fetch(`/api/admin/subscriptions${qs}`, { headers });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || 'Unable to load subscription management overview.');
    }
    return payload as AdminSubscriptionOverview;
  }

  public async adminSavePlan(input: SaveSubscriptionPlanInput): Promise<void> {
    const headers = await getAuthHeaders();
    const url = input.id
      ? `/api/admin/subscriptions/plans/${encodeURIComponent(input.id)}`
      : '/api/admin/subscriptions/plans';
    const method = input.id ? 'PATCH' : 'POST';
    const res = await fetch(url, {
      method,
      headers,
      body: JSON.stringify(input),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || 'Unable to save subscription plan.');
    }
  }

  public async adminActivateSubscription(
    input: ActivateSubscriptionInput
  ): Promise<void> {
    const headers = await getAuthHeaders();
    const url = input.subscriptionId
      ? `/api/admin/subscriptions/${encodeURIComponent(input.subscriptionId)}/activate`
      : '/api/admin/subscriptions/activate';
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || 'Unable to activate dealership subscription.');
    }
  }

  public async adminCancelSubscription(
    subscriptionId: string,
    reason?: string
  ): Promise<void> {
    const headers = await getAuthHeaders();
    const res = await fetch(
      `/api/admin/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason: reason?.trim() || null }),
      }
    );
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || 'Unable to cancel dealership subscription.');
    }
  }
}

export const subscriptionService = new SubscriptionClientService();
