import React from 'react';
import { Video, MessageCircle } from 'lucide-react';
import {
  DEALER_MARKETING_WHATSAPP_NUMBER,
  DEALER_MARKETING_WHATSAPP_URL,
} from '../../utils/carMedia';

interface DealerVideoMarketingNoticeProps {
  compact?: boolean;
}

export const DealerVideoMarketingNotice: React.FC<DealerVideoMarketingNoticeProps> = ({
  compact = false,
}) => {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-[#071A2B] flex items-center justify-center shrink-0 mt-0.5">
          <Video className="w-4 h-4 text-[#EF233C]" />
        </div>
        <div className="space-y-0.5 min-w-0">
          <p className="text-xs font-semibold text-[#071A2B]">
            Need a walkaround video filmed or edited for your dealership?
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            {compact
              ? `Optional for publishing — reach our production desk on WhatsApp (${DEALER_MARKETING_WHATSAPP_NUMBER}) anytime.`
              : `Video walkthroughs build buyer confidence, though you can submit with photos now and add a link later. WhatsApp media desk: ${DEALER_MARKETING_WHATSAPP_NUMBER}.`}
          </p>
        </div>
      </div>

      <a
        href={DEALER_MARKETING_WHATSAPP_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[#071A2B] text-xs font-semibold transition shrink-0"
      >
        <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
        <span>Book Video Crew</span>
      </a>
    </div>
  );
};
