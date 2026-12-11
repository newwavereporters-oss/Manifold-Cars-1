import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Sparkles,
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  User,
  Mail,
  Phone,
  BadgeDollarSign,
} from 'lucide-react';
import { Car } from '../types';
import { FORMAT_CURRENCY } from '../utils/formatters';
import {
  buyerEngagementService,
  BuyerEngagementApiError,
  BuyerNegotiationSession,
  NegotiationStatus,
} from '../services/buyerEngagementService';

interface BargainWithAiModalProps {
  isOpen: boolean;
  car: Car;
  onClose: () => void;
}

const STATUS_LABELS: Record<NegotiationStatus, { label: string; className: string }> = {
  active: { label: 'Session Active', className: 'bg-white/15 text-white border-white/20' },
  offer_pending: {
    label: 'Sent to Dealer',
    className: 'bg-amber-500/20 text-amber-200 border-amber-400/30',
  },
  countered: {
    label: 'Dealer Counter-Offer',
    className: 'bg-blue-500/20 text-blue-200 border-blue-400/30',
  },
  accepted: {
    label: 'Offer Accepted',
    className: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30',
  },
  rejected: {
    label: 'Offer Declined',
    className: 'bg-red-500/20 text-red-200 border-red-400/30',
  },
  closed: {
    label: 'Closed',
    className: 'bg-gray-500/20 text-gray-200 border-gray-400/30',
  },
};

export const BargainWithAiModal: React.FC<BargainWithAiModalProps> = ({
  isOpen,
  car,
  onClose,
}) => {
  const isSold = String(car.status || '').trim().toUpperCase() === 'SOLD';

  const [buyerName, setBuyerName] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [openingOfferInput, setOpeningOfferInput] = useState('');
  const [openingNote, setOpeningNote] = useState('');

  const [sessionSecret, setSessionSecret] = useState<string | null>(null);
  const [negotiation, setNegotiation] = useState<BuyerNegotiationSession | null>(null);

  const [chatOfferInput, setChatOfferInput] = useState('');
  const [chatMessageInput, setChatMessageInput] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSessionSecret(null);
    setNegotiation(null);
    setErrorMsg(null);
    setOpeningOfferInput('');
    setOpeningNote('');
    setChatOfferInput('');
    setChatMessageInput('');
  }, [car.id]);

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [negotiation?.messages.length]);

  if (!isOpen) return null;

  const parseOfferInput = (raw: string): number | null => {
    const digits = raw.replace(/[^0-9]/g, '');
    if (!digits) return null;
    const val = Number(digits);
    return Number.isFinite(val) && val > 0 ? val : null;
  };

  const quickOffers = [0.96, 0.94, 0.92].map((ratio) => {
    const rounded = Math.round((car.price * ratio) / 100000) * 100000;
    return {
      pct: Math.round(ratio * 100),
      amount: rounded > 0 ? rounded : Math.round(car.price * ratio),
    };
  });

  const handleStartNegotiation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSold) {
      setErrorMsg('This vehicle has been marked as SOLD and is no longer open for negotiation.');
      return;
    }

    const nameClean = buyerName.trim();
    const emailClean = buyerEmail.trim();
    if (nameClean.length < 2) {
      setErrorMsg('Please enter your full name to begin negotiating.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailClean)) {
      setErrorMsg('Please enter a valid email address so the dealer can respond.');
      return;
    }

    const parsedOffer = parseOfferInput(openingOfferInput);
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const result = await buyerEngagementService.startVehicleNegotiation({
        carIdOrSlug: car.slug || car.id,
        buyerName: nameClean,
        buyerEmail: emailClean,
        buyerPhone: buyerPhone.trim() || undefined,
        initialOffer: parsedOffer,
        message: openingNote.trim() || undefined,
      });
      setSessionSecret(result.sessionSecret);
      setNegotiation(result.negotiation);
    } catch (err: any) {
      if (err instanceof BuyerEngagementApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err?.message || 'Unable to start AI bargaining right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!negotiation || !sessionSecret) return;

    const offerVal = parseOfferInput(chatOfferInput);
    const msgVal = chatMessageInput.trim();
    if (!offerVal && !msgVal) {
      setErrorMsg('Enter an offer amount or message to continue bargaining.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await buyerEngagementService.sendNegotiationMessage(negotiation.id, {
        sessionSecret,
        offerAmount: offerVal,
        message: msgVal || undefined,
      });
      setNegotiation(res.negotiation);
      setChatOfferInput('');
      setChatMessageInput('');
    } catch (err: any) {
      if (err instanceof BuyerEngagementApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err?.message || 'Failed to send your offer. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isFinalized =
    negotiation?.status === 'accepted' ||
    negotiation?.status === 'rejected' ||
    negotiation?.status === 'closed' ||
    isSold;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[90vh] text-gray-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#071A2B] px-5 py-4 text-white flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-widest text-[#EF233C]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Bargain with AI</span>
              </span>
              {negotiation && (
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${
                    STATUS_LABELS[negotiation.status].className
                  }`}
                >
                  {STATUS_LABELS[negotiation.status].label}
                </span>
              )}
            </div>
            <h3 className="text-base sm:text-lg font-extrabold font-display truncate">
              {car.title}
            </h3>
            <p className="text-xs text-gray-300 mt-0.5 tabular-nums">
              Listed Price: <strong className="text-white">{FORMAT_CURRENCY(car.price)}</strong> ·{' '}
              {car.dealer.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bargaining modal"
            className="p-1.5 text-gray-300 hover:text-white hover:bg-white/10 rounded-lg transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Error Banner */}
        {errorMsg && (
          <div className="mx-5 mt-4 p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800">
            <AlertCircle className="w-4 h-4 text-[#EF233C] shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!negotiation ? (
          /* STEP 1: LEAD CAPTURE & OPENING OFFER */
          <form onSubmit={handleStartNegotiation} className="p-5 sm:p-6 space-y-4 overflow-y-auto">
            <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-700 leading-relaxed flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <p>
                Enter your details to open a direct AI-guided negotiation on this vehicle. Your
                offers are logged directly with{' '}
                <strong className="text-[#071A2B]">{car.dealer.name}</strong> and reviewed by the
                dealer, who can accept, decline, or issue a counter-offer.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Full Name <span className="text-[#EF233C]">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    placeholder="e.g. Chinedu Okafor"
                    className="w-full h-11 pl-9 pr-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 focus:bg-white focus:border-[#071A2B] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Email Address <span className="text-[#EF233C]">*</span>
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-11 pl-9 pr-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 focus:bg-white focus:border-[#071A2B] outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Phone Number <span className="text-gray-400 font-normal">(optional)</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                    placeholder="e.g. 0803 123 4567"
                    className="w-full h-11 pl-9 pr-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 focus:bg-white focus:border-[#071A2B] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Opening Offer (NGN) <span className="text-gray-400 font-normal">(optional)</span>
                </label>
                <div className="relative">
                  <BadgeDollarSign className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={openingOfferInput}
                    onChange={(e) => setOpeningOfferInput(e.target.value)}
                    placeholder={`e.g. ${Math.round(car.price * 0.94).toLocaleString('en-NG')}`}
                    className="w-full h-11 pl-9 pr-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 tabular-nums focus:bg-white focus:border-[#071A2B] outline-none"
                  />
                </div>
              </div>
            </div>

            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-1.5">
                Quick Opening Offer Presets
              </span>
              <div className="flex flex-wrap gap-2">
                {quickOffers.map((item) => (
                  <button
                    key={item.pct}
                    type="button"
                    onClick={() => setOpeningOfferInput(item.amount.toLocaleString('en-NG'))}
                    className="h-9 px-3 rounded-lg border border-gray-200 bg-gray-50 hover:bg-[#071A2B] hover:text-white hover:border-[#071A2B] text-xs font-bold tabular-nums transition cursor-pointer"
                  >
                    {FORMAT_CURRENCY(item.amount)} ({item.pct}%)
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 mb-1">
                Message for Dealer &amp; AI <span className="text-gray-400 font-normal">(optional)</span>
              </label>
              <textarea
                rows={2}
                value={openingNote}
                onChange={(e) => setOpeningNote(e.target.value)}
                placeholder="Ask about inspection readiness, payment timing, or explain your offer..."
                className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:border-[#071A2B] outline-none resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || isSold}
              className="w-full h-12 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Starting Negotiation...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Start AI Bargaining</span>
                </>
              )}
            </button>
          </form>
        ) : (
          /* STEP 2: LIVE BARGAINING CONVERSATION */
          <>
            <div className="px-5 py-3 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3 flex-wrap">
                {negotiation.latestOfferAmount && (
                  <span className="font-bold text-[#071A2B] tabular-nums">
                    Your Latest Offer: {FORMAT_CURRENCY(negotiation.latestOfferAmount)}
                  </span>
                )}
                {negotiation.dealerCounterAmount && (
                  <span className="font-bold text-blue-700 tabular-nums">
                    Dealer Counter: {FORMAT_CURRENCY(negotiation.dealerCounterAmount)}
                  </span>
                )}
                {negotiation.agreedPrice && (
                  <span className="font-bold text-emerald-700 tabular-nums">
                    Agreed Price: {FORMAT_CURRENCY(negotiation.agreedPrice)}
                  </span>
                )}
              </div>
              <span className="text-[11px] text-gray-500">
                Logged for {car.dealer.name}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#F7F8FA]">
              {negotiation.messages.map((msg) => {
                const isBuyer = msg.sender === 'buyer';
                const isDealer = msg.sender === 'dealer';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isBuyer ? 'items-end' : 'items-start'}`}
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 px-1">
                      {isBuyer ? negotiation.buyerName : isDealer ? car.dealer.name : 'MANIFOLD AI'}
                    </span>
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed shadow-sm ${
                        isBuyer
                          ? 'bg-[#071A2B] text-white'
                          : isDealer
                          ? 'bg-emerald-50 border border-emerald-200 text-emerald-950 font-medium'
                          : 'bg-white border border-gray-200 text-gray-800'
                      }`}
                    >
                      {msg.offerAmount && (
                        <div
                          className={`text-[11px] font-extrabold tabular-nums mb-1 ${
                            isBuyer ? 'text-amber-300' : 'text-[#EF233C]'
                          }`}
                        >
                          Offer: {FORMAT_CURRENCY(msg.offerAmount)}
                        </div>
                      )}
                      <p className="whitespace-pre-line">{msg.text}</p>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {isFinalized ? (
              <div className="p-4 bg-emerald-50 border-t border-emerald-200 flex items-center gap-2.5 text-xs text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  This negotiation has been finalized ({negotiation.status}). Check your email (
                  <strong>{negotiation.buyerEmail}</strong>) for next steps with the dealer.
                </span>
              </div>
            ) : (
              <form
                onSubmit={handleSendTurn}
                className="p-4 bg-white border-t border-gray-200 space-y-2.5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={chatOfferInput}
                    onChange={(e) => setChatOfferInput(e.target.value)}
                    placeholder="New offer (NGN)"
                    className="h-11 px-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 tabular-nums focus:bg-white focus:border-[#071A2B] outline-none"
                  />
                  <input
                    type="text"
                    value={chatMessageInput}
                    onChange={(e) => setChatMessageInput(e.target.value)}
                    placeholder="Ask a question or justify your offer..."
                    className="sm:col-span-2 h-11 px-3 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:border-[#071A2B] outline-none"
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] text-gray-500">
                    The dealer reviews submitted offers to accept or counter.
                  </span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="h-11 px-5 bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow transition inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Sending...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>Send Offer</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
};
