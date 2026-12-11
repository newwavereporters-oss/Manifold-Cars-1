import React from 'react';
import {
  CheckCircle2,
  Loader2,
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  Cloud,
  Check,
} from 'lucide-react';
import {
  CAR_LISTING_STEPS,
  CAR_LISTING_TOTAL_STEPS,
  DraftAutosaveState,
} from '../../services/carListingDraftService';

interface DraftAutosaveStatusBarProps {
  autosaveState: DraftAutosaveState;
  currentStep: number;
  completedSteps?: number[];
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
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-xs font-medium shrink-0"
      >
        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#071A2B]" />
        <span>Saving draft...</span>
      </div>
    );
  }

  if (autosaveState.status === 'error') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium shrink-0"
      >
        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
        <span>Offline backup saved</span>
        {onRetrySave && (
          <button
            type="button"
            onClick={onRetrySave}
            className="inline-flex items-center gap-1 font-semibold underline text-[#EF233C] hover:text-[#D90429] cursor-pointer"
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
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50/70 border border-emerald-200/80 text-emerald-800 text-xs font-medium shrink-0"
      >
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
        <span className="tabular-nums">Saved{timeLabel ? ` · ${timeLabel}` : ''}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 text-slate-500 text-xs font-medium shrink-0"
    >
      <Cloud className="w-3.5 h-3.5 text-slate-400" />
      <span>Autosave ready</span>
    </div>
  );
};

export const DraftAutosaveStatusBar: React.FC<DraftAutosaveStatusBarProps> = ({
  autosaveState,
  currentStep,
  completedSteps = [],
  onSelectStep,
  onRetrySave,
  restoredNotice,
  onDismissRestoredNotice,
  onDiscardDraft,
  discardLabel = 'Discard Draft',
}) => {
  const activeStepMeta =
    CAR_LISTING_STEPS.find((s) => s.step === currentStep) || CAR_LISTING_STEPS[0];
  const progressPercent = Math.round((currentStep / CAR_LISTING_TOTAL_STEPS) * 100);

  return (
    <div className="space-y-4">
      {restoredNotice && (
        <div className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm text-slate-700 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{restoredNotice}</span>
          </div>
          <div className="flex items-center gap-2">
            {onDiscardDraft && (
              <button
                type="button"
                onClick={onDiscardDraft}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{discardLabel}</span>
              </button>
            )}
            {onDismissRestoredNotice && (
              <button
                type="button"
                onClick={onDismissRestoredNotice}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Desktop 5-step progress indicator */}
      <div className="hidden md:block bg-white rounded-2xl border border-slate-200 px-6 py-4">
        <div className="flex items-center justify-between gap-6">
          <nav aria-label="Vehicle listing progress" className="flex-1 grid grid-cols-5 gap-2">
            {CAR_LISTING_STEPS.map((item, idx) => {
              const isActive = currentStep === item.step;
              const isCompleted = completedSteps.includes(item.step) || item.step < currentStep;

              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => onSelectStep(item.step)}
                  aria-current={isActive ? 'step' : undefined}
                  className="group text-left flex flex-col gap-2 cursor-pointer focus:outline-none"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 transition-colors tabular-nums ${
                        isActive
                          ? 'bg-[#071A2B] text-white'
                          : isCompleted
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border border-slate-200 group-hover:border-slate-300 group-hover:text-slate-700'
                      }`}
                    >
                      {isCompleted && !isActive ? (
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      ) : (
                        item.step
                      )}
                    </span>

                    {idx < CAR_LISTING_STEPS.length - 1 && (
                      <div
                        className={`h-px flex-1 transition-colors ${
                          item.step < currentStep ? 'bg-emerald-300' : 'bg-slate-200'
                        }`}
                      />
                    )}
                  </div>

                  <span
                    className={`text-xs leading-snug pr-2 transition-colors ${
                      isActive
                        ? 'font-bold text-[#071A2B]'
                        : isCompleted
                        ? 'font-semibold text-slate-700 group-hover:text-[#071A2B]'
                        : 'font-medium text-slate-500 group-hover:text-slate-700'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>

          <DraftAutosaveStatusBadge autosaveState={autosaveState} onRetrySave={onRetrySave} />
        </div>
      </div>

      {/* Compact mobile progress indicator */}
      <div className="md:hidden bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500 tabular-nums">
              Step {currentStep} of {CAR_LISTING_TOTAL_STEPS}
            </p>
            <p className="text-sm font-bold text-[#071A2B] truncate">{activeStepMeta.label}</p>
          </div>
          <DraftAutosaveStatusBadge autosaveState={autosaveState} onRetrySave={onRetrySave} />
        </div>

        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full bg-[#071A2B] transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {CAR_LISTING_STEPS.map((item) => {
            const isActive = currentStep === item.step;
            const isCompleted = completedSteps.includes(item.step) || item.step < currentStep;
            return (
              <button
                key={item.step}
                type="button"
                onClick={() => onSelectStep(item.step)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-[#071A2B] text-white'
                    : isCompleted
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-slate-50 text-slate-600 border border-slate-200'
                }`}
              >
                {item.step}. {item.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
