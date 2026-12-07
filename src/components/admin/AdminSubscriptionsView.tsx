import React, { useEffect, useMemo, useState } from 'react';
import {
  CreditCard,
  Plus,
  Search,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  AlertCircle,
  Edit,
  Loader2,
  X,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';
import {
  AdminSubscriptionOverview,
  DealerSubscriptionRecord,
  formatNairaPrice,
  SubscriptionPlan,
  subscriptionService,
} from '../../services/subscriptionService';

interface AdminSubscriptionsViewProps {
  onNotify?: (message: string) => void;
}

function formatDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export const AdminSubscriptionsView: React.FC<AdminSubscriptionsViewProps> = ({
  onNotify,
}) => {
  const [overview, setOverview] = useState<AdminSubscriptionOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending' | 'active' | 'expired' | 'cancelled'
  >('all');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Plan Create/Edit Modal State
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);
  const [planName, setPlanName] = useState('');
  const [planPriceNgn, setPlanPriceNgn] = useState('50000');
  const [planListingLimit, setPlanListingLimit] = useState('50');
  const [planDurationDays, setPlanDurationDays] = useState('30');
  const [planDescription, setPlanDescription] = useState('');
  const [planFeaturesText, setPlanFeaturesText] = useState('');
  const [planIsActive, setPlanIsActive] = useState(true);
  const [savingPlan, setSavingPlan] = useState(false);

  // Direct Activate Subscription Modal State
  const [showActivateModal, setShowActivateModal] = useState(false);
  const [assignDealerId, setAssignDealerId] = useState('');
  const [assignPlanId, setAssignPlanId] = useState('');
  const [assignPaymentRef, setAssignPaymentRef] = useState('');
  const [assignNotes, setAssignNotes] = useState('');
  const [activatingDirect, setActivatingDirect] = useState(false);

  const loadData = async (query = searchQuery) => {
    setLoading(true);
    try {
      const data = await subscriptionService.getAdminSubscriptionsOverview(query);
      setOverview(data);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Unable to load subscription management overview.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notify = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    if (type === 'success' && onNotify) {
      onNotify(message);
    }
  };

  const openCreatePlanModal = () => {
    setEditingPlan(null);
    setPlanName('');
    setPlanPriceNgn('50000');
    setPlanListingLimit('50');
    setPlanDurationDays('30');
    setPlanDescription('');
    setPlanFeaturesText('');
    setPlanIsActive(true);
    setShowPlanModal(true);
  };

  const openEditPlanModal = (plan: SubscriptionPlan) => {
    setEditingPlan(plan);
    setPlanName(plan.name);
    setPlanPriceNgn(String(plan.priceNgn));
    setPlanListingLimit(String(plan.listingLimit));
    setPlanDurationDays(String(plan.durationDays));
    setPlanDescription(plan.description || '');
    setPlanFeaturesText((plan.features || []).join('\n'));
    setPlanIsActive(plan.isActive);
    setShowPlanModal(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPlan(true);
    setFeedback(null);
    try {
      const features = planFeaturesText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      await subscriptionService.adminSavePlan({
        id: editingPlan?.id || null,
        name: planName.trim(),
        priceNgn: Number(planPriceNgn) || 0,
        listingLimit: Math.max(1, Number(planListingLimit) || 15),
        durationDays: Math.max(1, Number(planDurationDays) || 30),
        description: planDescription.trim() || null,
        features,
        isActive: planIsActive,
      });

      setShowPlanModal(false);
      notify(
        'success',
        editingPlan
          ? `Updated subscription plan "${planName.trim()}".`
          : `Created subscription plan "${planName.trim()}".`
      );
      await loadData();
    } catch (err: any) {
      notify('error', err?.message || 'Failed to save subscription plan.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleTogglePlanActive = async (plan: SubscriptionPlan) => {
    setActionBusyId(`plan-${plan.id}`);
    setFeedback(null);
    try {
      await subscriptionService.adminSavePlan({
        id: plan.id,
        name: plan.name,
        priceNgn: plan.priceNgn,
        listingLimit: plan.listingLimit,
        durationDays: plan.durationDays,
        description: plan.description,
        features: plan.features,
        isActive: !plan.isActive,
      });
      notify(
        'success',
        `${plan.name} is now ${!plan.isActive ? 'Active' : 'Inactive'}.`
      );
      await loadData();
    } catch (err: any) {
      notify('error', err?.message || 'Failed to update plan status.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleActivateSubscription = async (sub: DealerSubscriptionRecord) => {
    setActionBusyId(sub.id);
    setFeedback(null);
    try {
      await subscriptionService.adminActivateSubscription({
        subscriptionId: sub.id,
        dealerId: sub.dealerId,
        planId: sub.planId,
        paymentReference: sub.paymentReference,
      });
      notify(
        'success',
        `Activated ${sub.planName} for ${sub.dealerName || sub.dealerId}. Dealership approval status was not modified.`
      );
      await loadData();
    } catch (err: any) {
      notify('error', err?.message || 'Failed to activate subscription.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleCancelSubscription = async (sub: DealerSubscriptionRecord) => {
    setActionBusyId(sub.id);
    setFeedback(null);
    try {
      await subscriptionService.adminCancelSubscription(
        sub.id,
        sub.status === 'pending'
          ? 'Payment verification declined or cancelled by administrator'
          : 'Cancelled by administrator'
      );
      notify(
        'success',
        `Cancelled ${sub.planName} record for ${sub.dealerName || sub.dealerId}.`
      );
      await loadData();
    } catch (err: any) {
      notify('error', err?.message || 'Failed to cancel subscription.');
    } finally {
      setActionBusyId(null);
    }
  };

  const openDirectActivateModal = () => {
    const firstDealer = overview?.dealers?.[0]?.id || '';
    const firstPaidPlan =
      overview?.plans.find((p) => p.isActive && p.priceNgn > 0)?.id ||
      overview?.plans.find((p) => p.isActive)?.id ||
      '';
    setAssignDealerId(firstDealer);
    setAssignPlanId(firstPaidPlan);
    setAssignPaymentRef('');
    setAssignNotes('');
    setShowActivateModal(true);
  };

  const handleDirectActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignDealerId || !assignPlanId) {
      notify('error', 'Select both a dealership and a subscription plan.');
      return;
    }
    setActivatingDirect(true);
    setFeedback(null);
    try {
      await subscriptionService.adminActivateSubscription({
        dealerId: assignDealerId,
        planId: assignPlanId,
        paymentReference: assignPaymentRef.trim() || null,
        notes: assignNotes.trim() || null,
      });
      setShowActivateModal(false);
      notify(
        'success',
        'Subscription activated for dealership. Dealership approval status remains unchanged.'
      );
      await loadData();
    } catch (err: any) {
      notify('error', err?.message || 'Unable to activate subscription.');
    } finally {
      setActivatingDirect(false);
    }
  };

  const filteredSubscriptions = useMemo(() => {
    const list = overview?.subscriptions || [];
    if (statusFilter === 'all') return list;
    return list.filter((s) => s.status === statusFilter);
  }, [overview?.subscriptions, statusFilter]);

  const pendingRequests = overview?.pendingRequests || [];
  const plans = overview?.plans || [];
  const summary = overview?.summary || {
    totalPlans: 0,
    activePlans: 0,
    activeSubscriptions: 0,
    pendingRequests: 0,
    expiredOrCancelled: 0,
  };

  return (
    <div className="space-y-6">
      {/* Header & Top Actions */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-[#EF233C]" />
            <h2 className="text-lg font-extrabold text-[#071A2B]">
              Dealer Subscription &amp; Plan Management
            </h2>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Configure listing plans, verify manual payment requests, and activate or cancel dealership subscriptions. Subscription activation never alters dealership approval status.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => loadData()}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs font-bold text-gray-700 inline-flex items-center gap-1.5 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={openDirectActivateModal}
            className="px-3.5 py-2 rounded-xl bg-[#071A2B] hover:bg-[#0B2239] text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Activate Dealer Plan</span>
          </button>
          <button
            type="button"
            onClick={openCreatePlanModal}
            className="px-4 py-2 rounded-xl bg-[#EF233C] hover:bg-[#D90429] text-white text-xs font-bold inline-flex items-center gap-1.5 transition shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Plan</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl border p-4 flex items-start justify-between gap-3 text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#EF233C] shrink-0 mt-0.5" />
            )}
            <span className="font-semibold">{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-gray-500 hover:text-gray-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
          <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
            Active Plans
          </span>
          <div className="text-2xl font-extrabold text-[#071A2B] tabular-nums mt-1">
            {summary.activePlans}
            <span className="text-xs font-semibold text-gray-400 ml-1">
              / {summary.totalPlans} total
            </span>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
            Active Paid Subs
          </span>
          <div className="text-2xl font-extrabold text-[#071A2B] tabular-nums mt-1">
            {summary.activeSubscriptions}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-sm">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
            Pending Payment Requests
          </span>
          <div className="text-2xl font-extrabold text-amber-700 tabular-nums mt-1">
            {summary.pendingRequests}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
          <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
            Expired / Cancelled
          </span>
          <div className="text-2xl font-extrabold text-gray-700 tabular-nums mt-1">
            {summary.expiredOrCancelled}
          </div>
        </div>
      </div>

      {/* SECTION 1: PENDING MANUAL PAYMENT REQUESTS */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold text-[#071A2B] flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              <span>Pending Manual Payment Requests ({pendingRequests.length})</span>
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Verify transfer references before activating a dealership subscription plan.
            </p>
          </div>
        </div>

        {pendingRequests.length === 0 ? (
          <div className="p-8 text-center text-xs text-gray-500">
            No pending subscription payment verification requests right now.
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {pendingRequests.map((req) => (
              <div
                key={req.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-gray-50/70"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-[#071A2B]">
                      {req.dealerName || `Dealer ${req.dealerId}`}
                    </span>
                    {req.dealerApprovalStatus && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                        Dealer: {req.dealerApprovalStatus}
                      </span>
                    )}
                    <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                      Pending Verification
                    </span>
                  </div>

                  <p className="text-xs text-gray-600">
                    Plan: <strong className="text-[#071A2B]">{req.planName}</strong> (
                    <span className="tabular-nums font-semibold">
                      {formatNairaPrice(req.priceNgn)}
                    </span>
                    {' · '}
                    <span className="tabular-nums">{req.listingLimit} listings</span>
                    {' · '}
                    <span className="tabular-nums">{req.durationDays} days</span>)
                  </p>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
                    <span>
                      Ref:{' '}
                      <code className="font-mono font-bold text-[#071A2B] bg-gray-100 px-1.5 py-0.5 rounded">
                        {req.paymentReference || 'N/A'}
                      </code>
                    </span>
                    {req.dealerEmail && <span>{req.dealerEmail}</span>}
                    <span>Submitted: {formatDate(req.requestedAt || req.createdAt)}</span>
                    {req.paymentEvidenceUrl && (
                      <a
                        href={req.paymentEvidenceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#071A2B] font-bold hover:underline"
                      >
                        <span>Evidence</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  {req.paymentNotes && (
                    <p className="text-[11px] text-gray-500 italic">
                      Note: {req.paymentNotes}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    disabled={actionBusyId === req.id}
                    onClick={() => handleCancelSubscription(req)}
                    className="px-3.5 py-2 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                  <button
                    type="button"
                    disabled={actionBusyId === req.id}
                    onClick={() => handleActivateSubscription(req)}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition shadow-sm disabled:opacity-50"
                  >
                    {actionBusyId === req.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>Verify &amp; Activate</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* SECTION 2: SUBSCRIPTION PLANS */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold text-[#071A2B]">
              Configured Subscription Plans ({plans.length})
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Saved directly through <code className="font-mono">admin_save_subscription_plan</code>.
            </p>
          </div>
        </div>

        {plans.length === 0 ? (
          <div className="p-8 text-center text-xs text-gray-500">
            No custom plans found yet. Click &ldquo;Create Plan&rdquo; to publish your first paid dealer tier.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50/70 text-[10px] font-extrabold uppercase tracking-wider text-gray-500">
                  <th className="py-3 px-4">Plan Name</th>
                  <th className="py-3 px-4">Price (NGN)</th>
                  <th className="py-3 px-4">Listing Limit</th>
                  <th className="py-3 px-4">Duration</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {plans.map((plan) => (
                  <tr key={plan.id} className="hover:bg-gray-50/60">
                    <td className="py-3.5 px-4">
                      <span className="font-bold text-[#071A2B] block">{plan.name}</span>
                      {plan.description && (
                        <span className="text-[11px] text-gray-500 line-clamp-1">
                          {plan.description}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-extrabold text-[#071A2B] tabular-nums">
                      {formatNairaPrice(plan.priceNgn)}
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-gray-700 tabular-nums">
                      {plan.listingLimit} vehicles
                    </td>
                    <td className="py-3.5 px-4 text-gray-600 tabular-nums">
                      {plan.durationDays} days
                    </td>
                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        disabled={actionBusyId === `plan-${plan.id}`}
                        onClick={() => handleTogglePlanActive(plan)}
                        className={`px-2.5 py-1 rounded text-[10px] font-extrabold uppercase border transition ${
                          plan.isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-200'
                        }`}
                      >
                        {plan.isActive ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openEditPlanModal(plan)}
                        className="px-3 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-100 text-gray-700 font-semibold inline-flex items-center gap-1 transition"
                      >
                        <Edit className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* SECTION 3: DEALER SUBSCRIPTIONS DIRECTORY */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-extrabold text-[#071A2B]">
              Dealer Subscriptions Directory ({filteredSubscriptions.length})
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Track subscription usage, expiration dates, payment references, and manual overrides.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') loadData(searchQuery);
                }}
                placeholder="Search dealer, email, ref..."
                className="pl-8 pr-3 py-2 border border-gray-200 rounded-xl text-xs w-56 focus:outline-none focus:border-[#071A2B]"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-3 py-2 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 bg-white focus:outline-none focus:border-[#071A2B]"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="active">Active</option>
              <option value="expired">Expired</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {filteredSubscriptions.length === 0 ? (
          <div className="p-8 text-center text-xs text-gray-500">
            No dealer subscription records match the current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50/70 text-[10px] font-extrabold uppercase tracking-wider text-gray-500">
                  <th className="py-3 px-4">Dealership</th>
                  <th className="py-3 px-4">Plan</th>
                  <th className="py-3 px-4">Usage / Limit</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Dates</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredSubscriptions.map((sub) => (
                  <tr key={sub.id} className="hover:bg-gray-50/60">
                    <td className="py-3.5 px-4">
                      <span className="font-bold text-[#071A2B] block">
                        {sub.dealerName || `Dealer ${sub.dealerId}`}
                      </span>
                      <span className="text-[11px] text-gray-500">
                        {sub.dealerEmail || sub.dealerId}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-bold text-gray-900 block">{sub.planName}</span>
                      <span className="text-[11px] text-gray-500 tabular-nums">
                        {formatNairaPrice(sub.priceNgn)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-gray-800 tabular-nums">
                      {sub.qualifyingListingsUsed ?? 0} / {sub.listingLimit}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px] text-gray-700">
                      {sub.paymentReference || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-[11px] text-gray-600 tabular-nums">
                      <div>Start: {formatDate(sub.startsAt)}</div>
                      <div>End: {formatDate(sub.expiresAt)}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-extrabold uppercase ${
                          sub.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : sub.status === 'pending'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : sub.status === 'expired'
                            ? 'bg-slate-100 text-slate-600 border-slate-200'
                            : 'bg-red-50 text-red-700 border-red-200'
                        }`}
                      >
                        {sub.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        {sub.status !== 'active' && (
                          <button
                            type="button"
                            disabled={actionBusyId === sub.id}
                            onClick={() => handleActivateSubscription(sub)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#071A2B] hover:bg-[#0B2239] text-white text-[11px] font-bold transition disabled:opacity-50"
                          >
                            Activate
                          </button>
                        )}
                        {(sub.status === 'active' || sub.status === 'pending') && (
                          <button
                            type="button"
                            disabled={actionBusyId === sub.id}
                            onClick={() => handleCancelSubscription(sub)}
                            className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-[11px] font-bold transition disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* CREATE / EDIT PLAN MODAL */}
      {showPlanModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-gray-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-sm font-extrabold text-[#071A2B]">
                {editingPlan ? 'Edit Subscription Plan' : 'Create Subscription Plan'}
              </h3>
              <button
                type="button"
                onClick={() => setShowPlanModal(false)}
                className="text-gray-400 hover:text-gray-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePlan} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold uppercase text-gray-600 mb-1">
                  Plan Name *
                </label>
                <input
                  type="text"
                  required
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  placeholder="e.g. Growth Dealer 50"
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-[#071A2B]"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-gray-600 mb-1">
                    Price (NGN) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={planPriceNgn}
                    onChange={(e) => setPlanPriceNgn(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs tabular-nums focus:outline-none focus:border-[#071A2B]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-gray-600 mb-1">
                    Listing Limit *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={planListingLimit}
                    onChange={(e) => setPlanListingLimit(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs tabular-nums focus:outline-none focus:border-[#071A2B]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-gray-600 mb-1">
                    Duration (Days) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="3650"
                    required
                    value={planDurationDays}
                    onChange={(e) => setPlanDurationDays(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs tabular-nums focus:outline-none focus:border-[#071A2B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-gray-600 mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={planDescription}
                  onChange={(e) => setPlanDescription(e.target.value)}
                  placeholder="Short summary for dealership plan cards"
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-[#071A2B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-gray-600 mb-1">
                  Features (One per line)
                </label>
                <textarea
                  rows={3}
                  value={planFeaturesText}
                  onChange={(e) => setPlanFeaturesText(e.target.value)}
                  placeholder={'Up to 50 qualifying listings\nPriority buyer enquiry routing'}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-[#071A2B]"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-gray-700 font-semibold pt-1">
                <input
                  type="checkbox"
                  checked={planIsActive}
                  onChange={(e) => setPlanIsActive(e.target.checked)}
                  className="rounded text-[#EF233C]"
                />
                <span>Plan is active and visible to dealerships</span>
              </label>

              <div className="pt-2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowPlanModal(false)}
                  className="flex-1 py-2.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPlan}
                  className="flex-1 py-2.5 bg-[#EF233C] hover:bg-[#D90429] text-white rounded-xl text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {savingPlan && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingPlan ? 'Save Changes' : 'Create Plan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DIRECT ACTIVATE DEALER SUBSCRIPTION MODAL */}
      {showActivateModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-gray-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-sm font-extrabold text-[#071A2B]">
                Activate Dealer Subscription
              </h3>
              <button
                type="button"
                onClick={() => setShowActivateModal(false)}
                className="text-gray-400 hover:text-gray-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleDirectActivate} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold uppercase text-gray-600 mb-1">
                  Dealership *
                </label>
                <select
                  required
                  value={assignDealerId}
                  onChange={(e) => setAssignDealerId(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs bg-white focus:outline-none focus:border-[#071A2B]"
                >
                  <option value="">Select dealership...</option>
                  {(overview?.dealers || []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.qualifyingListingsUsed} used · {d.approvalStatus || 'status unknown'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-gray-600 mb-1">
                  Subscription Plan *
                </label>
                <select
                  required
                  value={assignPlanId}
                  onChange={(e) => setAssignPlanId(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs bg-white focus:outline-none focus:border-[#071A2B]"
                >
                  <option value="">Select plan...</option>
                  {plans
                    .filter((p) => p.isActive)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {formatNairaPrice(p.priceNgn)} ({p.listingLimit} listings / {p.durationDays}d)
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-gray-600 mb-1">
                  Verified Payment Reference
                </label>
                <input
                  type="text"
                  value={assignPaymentRef}
                  onChange={(e) => setAssignPaymentRef(e.target.value)}
                  placeholder="Optional bank transfer reference"
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-[#071A2B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-gray-600 mb-1">
                  Admin Activation Note
                </label>
                <input
                  type="text"
                  value={assignNotes}
                  onChange={(e) => setAssignNotes(e.target.value)}
                  placeholder="Optional internal note"
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-[#071A2B]"
                />
              </div>

              <p className="text-[11px] text-gray-500">
                Note: Activating a subscription only unlocks the plan&apos;s vehicle listing quota for this dealership ID and never auto-approves unapproved dealerships.
              </p>

              <div className="pt-2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowActivateModal(false)}
                  className="flex-1 py-2.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={activatingDirect}
                  className="flex-1 py-2.5 bg-[#071A2B] hover:bg-[#0B2239] text-white rounded-xl text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {activatingDirect && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Activate Plan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
