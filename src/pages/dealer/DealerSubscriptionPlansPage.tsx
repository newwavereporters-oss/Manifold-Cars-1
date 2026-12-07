import React, { useEffect, useState } from 'react';
import { DealerLayout } from '../../components/dealer/DealerLayout';
import { DealerSubscriptionCard } from '../../components/dealer/DealerSubscriptionCard';
import { useDealerAuth } from '../../context/DealerAuthContext';
import {
  DealerSubscriptionOverview,
  formatNairaPrice,
  SubscriptionPlan,
  subscriptionService,
} from '../../services/subscriptionService';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  AlertCircle,
  Loader2,
  ShieldCheck,
  Building2,
  ArrowLeft,
  Send,
} from 'lucide-react';

interface DealerSubscriptionPlansPageProps {
  navigate: (route: string) => void;
}

function formatDateShort(value?: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export const DealerSubscriptionPlansPage: React.FC<DealerSubscriptionPlansPageProps> = ({
  navigate,
}) => {
  const { dealerAccount } = useDealerAuth();
  const isApproved = Boolean(dealerAccount?.isApproved);

  const [overview, setOverview] = useState<DealerSubscriptionOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paymentEvidenceUrl, setPaymentEvidenceUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const loadSubscriptionOverview = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await subscriptionService.getDealerSubscription();
      setOverview(data);

      // Pre-select first active paid plan if none selected yet
      const paidPlans = data.availablePlans.filter((p) => p.priceNgn > 0 && p.isActive);
      if (paidPlans.length > 0 && !selectedPlan) {
        setSelectedPlan(paidPlans[0]);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load dealership subscription plans.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSubscriptionOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealerAccount?.dealerId]);

  const handleSubmitPaymentRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan || selectedPlan.priceNgn <= 0) {
      setSubmitError('Please select a paid subscription plan.');
      return;
    }
    const cleanRef = paymentReference.trim();
    if (cleanRef.length < 4) {
      setSubmitError('Enter your bank transfer reference or receipt number (at least 4 characters).');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);

    try {
      const res = await subscriptionService.submitManualPaymentRequest({
        planId: selectedPlan.id,
        paymentReference: cleanRef,
        paymentNotes: paymentNotes.trim() || null,
        paymentEvidenceUrl: paymentEvidenceUrl.trim() || null,
      });
      setSubmitSuccess(res.message);
      setPaymentReference('');
      setPaymentNotes('');
      setPaymentEvidenceUrl('');
      await loadSubscriptionOverview();
    } catch (err: any) {
      setSubmitError(err?.message || 'Unable to submit payment request.');
    } finally {
      setSubmitting(false);
    }
  };

  const paidPlans = (overview?.availablePlans || []).filter(
    (p) => p.isActive && p.priceNgn > 0
  );

  return (
    <DealerLayout currentRoute="/dealer/subscription-plans" navigate={navigate}>
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <button
              type="button"
              onClick={() => navigate('/dealer/dashboard')}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-500 hover:text-[#071A2B] mb-2 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Overview</span>
            </button>
            <h1 className="text-2xl font-extrabold text-[#071A2B] tracking-tight">
              Subscription &amp; Listing Plans
            </h1>
            <p className="text-xs text-gray-500 mt-1">
              Every approved MANIFOLD dealership includes 15 free qualifying vehicle listings. Upgrade to a paid plan whenever your inventory grows beyond 15 vehicles.
            </p>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-red-800">
            <AlertCircle className="w-4 h-4 text-[#EF233C] shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-bold">Could not load subscription status</p>
              <p>{error}</p>
            </div>
            <button
              type="button"
              onClick={loadSubscriptionOverview}
              className="px-3 py-1.5 bg-white border border-red-200 rounded-lg font-bold text-red-800 hover:bg-red-100 transition"
            >
              Retry
            </button>
          </div>
        )}

        {/* Current Plan & Allowance Summary */}
        <DealerSubscriptionCard
          overview={overview}
          loading={loading}
          isApproved={isApproved}
          showUpgradeButton={false}
        />

        {/* Dynamic Subscription Plans Grid */}
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-[#071A2B]">
                Available Subscription Plans
              </h2>
              <p className="text-xs text-gray-500">
                Plan pricing, duration, and vehicle allowances are loaded live from MANIFOLD.
              </p>
            </div>
          </div>

          {loading && !overview ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-gray-500 bg-white rounded-2xl border border-gray-200">
              <Loader2 className="w-4 h-4 animate-spin text-[#EF233C]" />
              <span>Loading subscription plans...</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Included Free Starter Baseline Card */}
              <div className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col justify-between shadow-sm">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-gray-500">
                      Base Tier
                    </span>
                    {overview?.currentPlan.planType === 'free' && (
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Current Plan
                      </span>
                    )}
                  </div>
                  <div>
                    <h3 className="text-lg font-extrabold text-[#071A2B]">Free Starter</h3>
                    <div className="mt-1 flex items-baseline gap-1">
                      <span className="text-2xl font-extrabold text-[#071A2B] tabular-nums">
                        Free
                      </span>
                      <span className="text-xs text-gray-500">/ approved dealership</span>
                    </div>
                  </div>
                  <p className="text-xs text-gray-600 leading-relaxed">
                    Included automatically for all approved MANIFOLD dealerships.
                  </p>
                  <ul className="space-y-2 pt-2 border-t border-gray-100 text-xs text-gray-700">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>Up to 15 qualifying vehicle listings</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>Unlimited Draft and Archived records</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>Direct buyer enquiries &amp; phone reveal tracking</span>
                    </li>
                  </ul>
                </div>
                <div className="pt-4 mt-4 border-t border-gray-100 text-[11px] font-semibold text-gray-500">
                  Included automatically with approval
                </div>
              </div>

              {/* Paid Plans dynamically from dealer_subscription_plans */}
              {paidPlans.map((plan) => {
                const isSelected = selectedPlan?.id === plan.id;
                const isCurrentActive =
                  overview?.activeSubscription?.planId === plan.id &&
                  overview.currentPlan.status === 'active';

                return (
                  <div
                    key={plan.id}
                    className={`bg-white rounded-2xl border p-5 flex flex-col justify-between transition shadow-sm ${
                      isSelected
                        ? 'border-[#071A2B] ring-2 ring-[#071A2B]/15'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold uppercase tracking-wider text-[#EF233C]">
                          Paid Plan
                        </span>
                        {isCurrentActive ? (
                          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Active Plan
                          </span>
                        ) : isSelected ? (
                          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-[#071A2B] text-white">
                            Selected
                          </span>
                        ) : null}
                      </div>

                      <div>
                        <h3 className="text-lg font-extrabold text-[#071A2B]">{plan.name}</h3>
                        <div className="mt-1 flex items-baseline gap-1.5">
                          <span className="text-2xl font-extrabold text-[#071A2B] tabular-nums">
                            {formatNairaPrice(plan.priceNgn)}
                          </span>
                          <span className="text-xs text-gray-500 tabular-nums">
                            / {plan.durationDays} days
                          </span>
                        </div>
                      </div>

                      {plan.description && (
                        <p className="text-xs text-gray-600 leading-relaxed">
                          {plan.description}
                        </p>
                      )}

                      <ul className="space-y-2 pt-2 border-t border-gray-100 text-xs text-gray-700">
                        <li className="flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <span className="font-semibold tabular-nums">
                            Up to {plan.listingLimit} qualifying vehicle listings
                          </span>
                        </li>
                        <li className="flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <span className="tabular-nums">
                            {plan.durationDays}-day dealership billing cycle
                          </span>
                        </li>
                        {plan.features.map((feat, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlan(plan);
                        setSubmitError(null);
                        setSubmitSuccess(null);
                      }}
                      className={`mt-5 w-full py-2.5 px-4 rounded-xl text-xs font-bold uppercase tracking-wider transition ${
                        isSelected
                          ? 'bg-[#EF233C] hover:bg-[#D90429] text-white'
                          : 'bg-[#071A2B] hover:bg-[#0B2239] text-white'
                      }`}
                    >
                      {isCurrentActive
                        ? 'Renew / Extend This Plan'
                        : isSelected
                        ? 'Selected for Payment Request'
                        : 'Select This Plan'}
                    </button>
                  </div>
                );
              })}

              {paidPlans.length === 0 && (
                <div className="md:col-span-2 bg-white rounded-2xl border border-dashed border-gray-300 p-8 text-center flex flex-col items-center justify-center space-y-2">
                  <CreditCard className="w-7 h-7 text-gray-400" />
                  <p className="text-sm font-bold text-gray-800">
                    No paid plans published yet
                  </p>
                  <p className="text-xs text-gray-500 max-w-md">
                    Your dealership can continue listing up to 15 vehicles on the Free Starter allowance. Paid plans configured by MANIFOLD administrators will appear here automatically.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Manual Payment & Upgrade Request Panel */}
        {selectedPlan && selectedPlan.priceNgn > 0 && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
              <div>
                <h2 className="text-base font-extrabold text-[#071A2B]">
                  Submit Manual Payment Verification Request
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Submitting a payment reference creates a pending subscription request. A MANIFOLD administrator verifies your transfer before activating the plan.
                </p>
              </div>
              <div className="bg-[#F7F8FA] border border-gray-200 rounded-xl px-3.5 py-2 text-right shrink-0">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Selected Plan
                </span>
                <span className="text-xs font-extrabold text-[#071A2B] tabular-nums">
                  {selectedPlan.name} · {formatNairaPrice(selectedPlan.priceNgn)}
                </span>
              </div>
            </div>

            {overview?.manualPaymentInstructions && (
              <div className="rounded-xl bg-[#071A2B] text-white p-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Settlement Account
                  </span>
                  <span className="font-bold text-white mt-0.5 block">
                    {overview.manualPaymentInstructions.accountName}
                  </span>
                  <span className="text-gray-300 text-[11px]">
                    {overview.manualPaymentInstructions.bankName}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Transfer / Invoice Reference
                  </span>
                  <span className="font-semibold text-gray-100 mt-0.5 block">
                    {overview.manualPaymentInstructions.accountNumber}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Verification Policy
                  </span>
                  <span className="text-gray-300 text-[11px] mt-0.5 block leading-relaxed">
                    {overview.manualPaymentInstructions.note}
                  </span>
                </div>
              </div>
            )}

            {submitSuccess && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-2.5 text-xs text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Payment Request Submitted (Pending Admin Verification)</p>
                  <p className="mt-0.5">{submitSuccess}</p>
                </div>
              </div>
            )}

            {submitError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 flex items-start gap-2 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 text-[#EF233C] shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitPaymentRequest} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">
                    Payment Reference / Transfer Receipt ID *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={120}
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder="e.g. TRF-2026-884210"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#071A2B]/20 focus:border-[#071A2B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">
                    Receipt / Evidence URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={paymentEvidenceUrl}
                    onChange={(e) => setPaymentEvidenceUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#071A2B]/20 focus:border-[#071A2B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Transfer Notes / Sender Bank Details (Optional)
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="Include sender account name, bank, and transfer date/time to help MANIFOLD admin verify faster."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#071A2B]/20 focus:border-[#071A2B]"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2 text-[11px] text-gray-500">
                  <ShieldCheck className="w-4 h-4 text-[#071A2B] shrink-0" />
                  <span>
                    Attached to dealership:{' '}
                    <strong className="text-gray-700">
                      {dealerAccount?.businessName || overview?.dealerId}
                    </strong>
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 bg-[#EF233C] hover:bg-[#D90429] disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider rounded-xl transition inline-flex items-center justify-center gap-2 shadow-sm"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Submitting Request...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Submit Payment Request</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Subscription & Request History */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-[#071A2B]">
                Subscription &amp; Request History
              </h2>
              <p className="text-xs text-gray-500">
                All paid plan activations and payment verification requests for your dealership.
              </p>
            </div>
            {!isApproved && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                <Building2 className="w-3.5 h-3.5" />
                <span>Dealership Approval Independent</span>
              </span>
            )}
          </div>

          {!overview || overview.subscriptions.length === 0 ? (
            <div className="py-8 text-center text-xs text-gray-500 border border-dashed border-gray-200 rounded-xl">
              No paid subscription requests recorded yet. Your dealership currently operates on the 15-listing Free Starter allowance.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-gray-200 text-[10px] font-extrabold uppercase tracking-wider text-gray-400">
                    <th className="py-2.5 pr-4">Plan</th>
                    <th className="py-2.5 pr-4">Allowance</th>
                    <th className="py-2.5 pr-4">Reference</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Starts</th>
                    <th className="py-2.5">Expires</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {overview.subscriptions.map((sub) => (
                    <tr key={sub.id} className="hover:bg-gray-50/70">
                      <td className="py-3 pr-4 font-bold text-[#071A2B]">
                        {sub.planName}
                        <span className="block text-[11px] font-normal text-gray-500 tabular-nums">
                          {formatNairaPrice(sub.priceNgn)}
                        </span>
                      </td>
                      <td className="py-3 pr-4 tabular-nums font-semibold text-gray-700">
                        {sub.listingLimit} listings
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-gray-700">
                        {sub.paymentReference || '—'}
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-extrabold uppercase px-2 py-0.5 rounded border ${
                            sub.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : sub.status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : sub.status === 'expired'
                              ? 'bg-slate-100 text-slate-600 border-slate-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}
                        >
                          {sub.status === 'pending' && <Clock className="w-3 h-3" />}
                          {sub.status}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-gray-600 tabular-nums">
                        {formatDateShort(sub.startsAt)}
                      </td>
                      <td className="py-3 text-gray-600 tabular-nums">
                        {formatDateShort(sub.expiresAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </DealerLayout>
  );
};
