import React from 'react';
import {
  CreditCard,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ArrowUpRight,
  Calendar,
  CarFront,
  Info,
} from 'lucide-react';
import {
  DealerSubscriptionOverview,
  formatNairaPrice,
} from '../../services/subscriptionService';

interface DealerSubscriptionCardProps {
  overview: DealerSubscriptionOverview | null;
  loading?: boolean;
  isApproved?: boolean;
  onUpgrade?: () => void;
  showUpgradeButton?: boolean;
}

function formatDateDisplay(value?: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export const DealerSubscriptionCard: React.FC<DealerSubscriptionCardProps> = ({
  overview,
  loading = false,
  isApproved = true,
  onUpgrade,
  showUpgradeButton = true,
}) => {
  if (loading && !overview) {
    return (
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 animate-pulse">
        <div className="h-4 w-48 bg-gray-200 rounded mb-3" />
        <div className="h-3 w-72 bg-gray-100 rounded mb-4" />
        <div className="h-2.5 w-full bg-gray-100 rounded-full" />
      </div>
    );
  }

  if (!overview) return null;

  const { currentPlan, usage, pendingRequest } = overview;
  const pct =
    usage.listingLimit > 0
      ? Math.min(100, Math.round((usage.usedListings / usage.listingLimit) * 100))
      : 100;

  const progressBarColor = usage.isAtLimit
    ? 'bg-[#EF233C]'
    : pct >= 80
    ? 'bg-amber-500'
    : 'bg-[#071A2B]';

  const statusLabel =
    currentPlan.status === 'active'
      ? 'Active Paid Plan'
      : currentPlan.isExpiredFallback
      ? 'Expired (Free Tier Active)'
      : 'Free Starter Allowance';

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 sm:p-6 space-y-5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-[#071A2B] text-white flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5 text-[#EF233C]" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-[#071A2B]">
                Dealership Listing Subscription
              </h3>
              <span
                className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded border ${
                  currentPlan.status === 'active'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : currentPlan.isExpiredFallback
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {statusLabel}
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Current Plan:{' '}
              <span className="font-bold text-[#071A2B]">{currentPlan.name}</span>
              {' · '}
              <span className="tabular-nums font-semibold">
                {currentPlan.planType === 'paid'
                  ? formatNairaPrice(currentPlan.priceNgn)
                  : '15 Free Qualifying Listings'}
              </span>
            </p>
          </div>
        </div>

        {showUpgradeButton && onUpgrade && (
          <button
            type="button"
            onClick={onUpgrade}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition inline-flex items-center justify-center gap-1.5 shrink-0 ${
              usage.isAtLimit
                ? 'bg-[#EF233C] hover:bg-[#D90429] text-white shadow-sm'
                : 'bg-[#071A2B] hover:bg-[#0B2239] text-white'
            }`}
          >
            <span>{usage.isAtLimit ? 'Upgrade Plan' : 'Subscription & Plans'}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Quota Progress & Key Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center bg-[#F7F8FA] border border-gray-200/80 rounded-xl p-4">
        <div className="lg:col-span-6 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-gray-700 flex items-center gap-1.5">
              <CarFront className="w-3.5 h-3.5 text-[#071A2B]" />
              <span>Qualifying Listings Used</span>
            </span>
            <span className="font-extrabold text-[#071A2B] tabular-nums">
              {usage.usedListings} / {usage.listingLimit}
            </span>
          </div>
          <div className="w-full h-2.5 bg-gray-200 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${progressBarColor}`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="text-[11px] text-gray-500">
            SOLD vehicles count toward your allowance ({usage.soldCount} sold ·{' '}
            {usage.publishedCount} live). DRAFT ({usage.draftCount}) and ARCHIVED (
            {usage.archivedCount}) do not count.
          </p>
        </div>

        <div className="lg:col-span-6 grid grid-cols-3 gap-3">
          <div className="bg-white rounded-lg border border-gray-200 p-3">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
              Remaining
            </span>
            <span
              className={`block text-lg font-extrabold tabular-nums mt-0.5 ${
                usage.remainingListings === 0 ? 'text-[#EF233C]' : 'text-[#071A2B]'
              }`}
            >
              {usage.remainingListings}
            </span>
          </div>
          <div className="bg-white rounded-lg border border-gray-200 p-3">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
              Start Date
            </span>
            <span className="block text-xs font-bold text-[#071A2B] mt-1.5 flex items-center gap-1">
              <Calendar className="w-3 h-3 text-gray-400 shrink-0" />
              <span className="truncate">{formatDateDisplay(currentPlan.startsAt)}</span>
            </span>
          </div>
          <div className="bg-white rounded-lg border border-gray-200 p-3">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
              Expires
            </span>
            <span className="block text-xs font-bold text-[#071A2B] mt-1.5 flex items-center gap-1">
              <Calendar className="w-3 h-3 text-gray-400 shrink-0" />
              <span className="truncate">{formatDateDisplay(currentPlan.expiresAt)}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Limit Reached Non-Blocking Alert */}
      {usage.isAtLimit && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[#EF233C] shrink-0 mt-0.5" />
            <div className="text-xs text-red-900 space-y-0.5">
              <p className="font-bold">Upgrade Required to Publish More Vehicles</p>
              <p className="text-red-800/90">
                Your dealership has used {usage.usedListings} of {usage.listingLimit} qualifying listings. You can continue saving vehicle drafts, managing enquiries, and editing existing live listings, or subscribe to a paid plan to publish additional vehicles.
              </p>
            </div>
          </div>
          {showUpgradeButton && onUpgrade && (
            <button
              type="button"
              onClick={onUpgrade}
              className="px-3.5 py-2 bg-[#EF233C] hover:bg-[#D90429] text-white text-xs font-bold uppercase tracking-wider rounded-lg transition shrink-0"
            >
              Choose Paid Plan
            </button>
          )}
        </div>
      )}

      {/* Pending Payment Request Notice */}
      {pendingRequest && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex items-start gap-2.5 text-xs text-amber-950">
          <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold">
              Pending Admin Verification: {pendingRequest.planName}
            </p>
            <p className="text-amber-900/90">
              Payment reference{' '}
              <span className="font-mono font-bold">
                {pendingRequest.paymentReference || 'Submitted'}
              </span>{' '}
              is awaiting confirmation from a MANIFOLD administrator. Your listing allowance updates once payment is verified.
            </p>
          </div>
        </div>
      )}

      {/* Approval Isolation Notice if unapproved */}
      {!isApproved && (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 flex items-start gap-2 text-[11px] text-gray-600">
          <Info className="w-3.5 h-3.5 text-gray-500 shrink-0 mt-0.5" />
          <span>
            Note: Dealership account approval and subscription plans are managed separately. Subscribing or submitting a payment request does not bypass administrator dealership approval.
          </span>
        </div>
      )}

      {currentPlan.status === 'active' && !usage.isAtLimit && (
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>
            Paid plan active — you have {usage.remainingListings} listing{' '}
            {usage.remainingListings === 1 ? 'slot' : 'slots'} remaining before{' '}
            {formatDateDisplay(currentPlan.expiresAt)}.
          </span>
        </div>
      )}
    </div>
  );
};
