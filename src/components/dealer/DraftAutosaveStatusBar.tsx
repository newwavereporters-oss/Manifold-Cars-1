import React from 'react';
import {
  CheckCircle2,
  Loader2,
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  Cloud,
} from 'lucide-react';
import {
  CAR_LISTING_STEPS,
  DraftAutosaveState,
} from '../../services/carListingDraftService';

interface DraftAutosaveStatusBarProps {
  autosaveState: DraftAutosaveState;
  currentStep: number;
  onSelectStep: (step: number) => void;
  onRetrySave: () => void;
  restoredNotice?: string | null;
  onDismissRestoredNotice?: () => void;
  onDiscardDraft?: () => void;
  discardLabel?: string;
}

function formatSavedTime(iso: string | null): string {
  if (!iso) return '';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const DraftAutosaveStatusBadge: React.FC<{
  autosaveState: DraftAutosaveState;
  onRetrySave?: () => void;
}> = ({ autosaveState, onRetrySave }) => {
  if (autosaveState.status === 'saving') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold"
      >
        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#071A2B]" />
        <span>Saving…</span>
      </div>
    );
  }

  if (autosaveState.status === 'error') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-bold"
      >
        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
        <span>Save failed — retrying</span>
        {onRetrySave && (
          <button
            type="button"
            onClick={onRetrySave}
            className="inline-flex items-center gap-1 underline text-[#EF233C] hover:text-[#D90429] ml-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Retry</span>
          </button>
        )}
      </div>
    );
  }

  if (autosaveState.status === 'saved') {
    const timeLabel = formatSavedTime(autosaveState.lastSavedAt);
    return (
      <div
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold"
      >
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
        <span>Saved{timeLabel ? ` · ${timeLabel}` : ''}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gray-100 border border-gray-200 text-gray-500 text-[11px] font-semibold"
    >
      <Cloud className="w-3.5 h-3.5 text-gray-400" />
      <span>Autosave active</span>
    </div>
  );
};

export const DraftAutosaveStatusBar: React.FC<DraftAutosaveStatusBarProps> = ({
  autosaveState,
  currentStep,
  onSelectStep,
  onRetrySave,
  restoredNotice,
  onDismissRestoredNotice,
  onDiscardDraft,
  discardLabel = 'Discard Draft',
}) => {
  return (
    <div className="space-y-3">
      {restoredNotice && (
        <div className="p-3.5 rounded-2xl bg-sky-50 border border-sky-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-sky-900 font-medium">
            <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
            <span>{restoredNotice}</span>
          </div>
          <div className="flex items-center gap-2">
            {onDiscardDraft && (
              <button
                type="button"
                onClick={onDiscardDraft}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-sky-200 hover:bg-sky-100 text-[11px] font-bold text-sky-900 transition cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{discardLabel}</span>
              </button>
            )}
            {onDismissRestoredNotice && (
              <button
                type="button"
                onClick={onDismissRestoredNotice}
                className="px-2 py-1 text-[11px] font-semibold text-sky-700 hover:text-sky-950 cursor-pointer"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Compact Section / Step Switcher */}
      <div className="bg-white rounded-2xl p-3 border border-gray-200 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Vehicle listing sections" className="flex flex-wrap items-center gap-1.5">
            {CAR_LISTING_STEPS.map((item) => {
              const isActive = currentStep === item.step;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => onSelectStep(item.step)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition flex items-center gap-1.5 cursor-pointer ${
                    isActive
                      ? 'bg-[#071A2B] text-white shadow-sm'
                      : 'bg-gray-50 text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full text-[10px] font-extrabold flex items-center justify-center ${
                      isActive ? 'bg-[#EF233C] text-white' : 'bg-gray-200 text-gray-700'
                    }`}
                  >
                    {item.step}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <DraftAutosaveStatusBadge autosaveState={autosaveState} onRetrySave={onRetrySave} />
        </div>
      </div>
    </div>
  );
};
