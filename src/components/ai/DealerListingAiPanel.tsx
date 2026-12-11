import React, { useState } from 'react';
import {
  Sparkles,
  Loader2,
  Copy,
  Check,
  AlertCircle,
  RefreshCw,
  Wand2,
  PenLine,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  aiService,
  ListingActionType,
  ListingAssistantNotes,
  ListingCopyResponse,
  ListingLength,
  ListingTone,
} from '../../services/aiService';

interface DealerListingAiPanelProps {
  carId?: string;
  make: string;
  model: string;
  trim?: string;
  year?: number;
  bodyType?: string;
  condition?: string;
  mileage?: number;
  transmission?: string;
  fuelType?: string;
  driveType?: string;
  engine?: string;
  horsepower?: number | null;
  exteriorColor?: string;
  interiorColor?: string;
  seats?: number;
  doors?: number;
  price?: number;
  previousPrice?: number | null;
  location?: string;
  state?: string;
  currentDescription: string;
  onApplyDescription: (nextDescription: string) => void;
}

export const DealerListingAiPanel: React.FC<DealerListingAiPanelProps> = ({
  carId,
  make,
  model,
  trim,
  year,
  bodyType,
  condition,
  mileage,
  transmission,
  fuelType,
  driveType,
  engine,
  horsepower,
  exteriorColor,
  interiorColor,
  seats,
  doors,
  price,
  previousPrice,
  location,
  state,
  currentDescription,
  onApplyDescription,
}) => {
  const [entryMode, setEntryMode] = useState<'manual' | 'ai'>('manual');
  const [tone, setTone] = useState<ListingTone>('executive_concierge');
  const [length, setLength] = useState<ListingLength>('standard');

  // Optional factual assistant notes (only real facts the dealer chooses to share)
  const [keyFeatures, setKeyFeatures] = useState('');
  const [mechanicalCondition, setMechanicalCondition] = useState('');
  const [serviceHistory, setServiceHistory] = useState('');
  const [highlights, setHighlights] = useState('');
  const [upgrades, setUpgrades] = useState('');
  const [knownDefects, setKnownDefects] = useState('');

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ListingCopyResponse | null>(null);
  const [pendingManualOverwrite, setPendingManualOverwrite] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showSeoDetails, setShowSeoDetails] = useState(false);

  const canGenerate = Boolean(make.trim() && model.trim());
  const wordCount = currentDescription.trim()
    ? currentDescription.trim().split(/\s+/).length
    : 0;

  const vehicleFactSummary = [
    year ? String(year) : '',
    make.trim(),
    model.trim(),
    trim?.trim() || '',
    condition?.trim() || '',
    mileage !== undefined && Number.isFinite(mileage)
      ? `${mileage.toLocaleString()} km`
      : '',
    location?.trim() ? `${location.trim()}${state ? `, ${state}` : ''}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const buildAssistantNotes = (): ListingAssistantNotes | undefined => {
    const notes: ListingAssistantNotes = {};
    if (keyFeatures.trim()) notes.keyFeatures = keyFeatures.trim();
    if (mechanicalCondition.trim()) notes.mechanicalCondition = mechanicalCondition.trim();
    if (serviceHistory.trim()) notes.serviceHistory = serviceHistory.trim();
    if (highlights.trim()) notes.highlights = highlights.trim();
    if (upgrades.trim()) notes.upgrades = upgrades.trim();
    if (knownDefects.trim()) notes.knownDefects = knownDefects.trim();
    return Object.keys(notes).length > 0 ? notes : undefined;
  };

  const runAction = async (action: ListingActionType) => {
    if (!canGenerate) {
      setError('Complete Brand / Make and Vehicle Model in Step 1 before generating a description.');
      return;
    }

    if (
      action !== 'generate' &&
      action !== 'regenerate' &&
      !currentDescription.trim() &&
      !result?.description
    ) {
      setError('Generate or enter a description first before refining it.');
      return;
    }

    setGenerating(true);
    setError(null);
    setPendingManualOverwrite(null);

    try {
      const hadExistingManualText =
        action === 'generate' &&
        !result &&
        currentDescription.trim().length > 0;

      const sourceText = currentDescription.trim() || result?.description || undefined;
      const res = await aiService.generateListingCopy({
        carId,
        make: make.trim(),
        model: model.trim(),
        trim: trim?.trim() || undefined,
        year,
        bodyType: bodyType?.trim() || undefined,
        condition: condition?.trim() || undefined,
        mileage,
        transmission: transmission?.trim() || undefined,
        fuelType: fuelType?.trim() || undefined,
        driveType: driveType?.trim() || undefined,
        engine: engine?.trim() || undefined,
        horsepower: horsepower ?? undefined,
        exteriorColor: exteriorColor?.trim() || undefined,
        interiorColor: interiorColor?.trim() || undefined,
        seats,
        doors,
        price,
        previousPrice: previousPrice ?? undefined,
        location: location?.trim() || undefined,
        state: state?.trim() || undefined,
        action,
        currentDescription: sourceText,
        tone,
        targetBuyer: 'lagos_abuja_executive',
        length,
        approach: 'inspection_led',
        sellingAngle: 'verified_condition',
        callToAction: 'concierge_enquiry',
        assistantNotes: buildAssistantNotes(),
      });

      setResult(res);

      if (hadExistingManualText) {
        setPendingManualOverwrite(res.description);
      } else {
        onApplyDescription(res.description);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to generate listing description.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-6">
      {/* Intro Prompt */}
      <p className="text-sm text-slate-600 leading-relaxed">
        Give buyers a better understanding of your vehicle. You can write your own description or let our AI assistant help you create one.
      </p>

      {/* Two Clear Modes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="tablist" aria-label="Description mode">
        <button
          type="button"
          role="tab"
          aria-selected={entryMode === 'manual'}
          onClick={() => {
            setEntryMode('manual');
            setError(null);
          }}
          className={`p-4 rounded-xl border text-left transition-colors flex items-start gap-3 cursor-pointer ${
            entryMode === 'manual'
              ? 'border-[#071A2B] bg-slate-50/70'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
              entryMode === 'manual' ? 'bg-[#071A2B] text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            <PenLine className="w-4 h-4" />
          </div>
          <div>
            <span className="text-sm font-bold text-[#071A2B] block">
              Option A: Write my own description
            </span>
            <span className="text-xs text-slate-500 mt-0.5 block">
              Type your vehicle description directly in the editor.
            </span>
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={entryMode === 'ai'}
          onClick={() => {
            setEntryMode('ai');
            setError(null);
          }}
          className={`p-4 rounded-xl border text-left transition-colors flex items-start gap-3 cursor-pointer ${
            entryMode === 'ai'
              ? 'border-[#071A2B] bg-slate-50/70'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
              entryMode === 'ai' ? 'bg-[#071A2B] text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <span className="text-sm font-bold text-[#071A2B] block">
              Option B: Use AI writing assistant
            </span>
            <span className="text-xs text-slate-500 mt-0.5 block">
              Draft accurate copy strictly from your verified vehicle details.
            </span>
          </div>
        </button>
      </div>

      {/* OPTION A: Clean Manual Editor */}
      {entryMode === 'manual' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="vehicle-description-manual"
              className="block text-xs font-semibold text-slate-700"
            >
              Vehicle Description <span className="text-[#EF233C]">*</span>
            </label>
            <span className="text-xs text-slate-500 tabular-nums">
              {wordCount} {wordCount === 1 ? 'word' : 'words'} · {currentDescription.length} chars
            </span>
          </div>

          <textarea
            id="vehicle-description-manual"
            rows={7}
            value={currentDescription}
            onChange={(e) => onApplyDescription(e.target.value)}
            placeholder="Describe the vehicle accurately: condition, notable factory features, maintenance history, duty papers status (if applicable), and anything a serious buyer should know."
            className="w-full p-4 text-sm bg-white border border-slate-200 rounded-xl text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#071A2B] leading-relaxed"
          />

          <p className="text-xs text-slate-500">
            Keep details accurate and factual. Minimum 20 characters required before submitting.
          </p>
        </div>
      )}

      {/* OPTION B: Structured AI Writing Assistant */}
      {entryMode === 'ai' && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-5 sm:p-6 space-y-5">
          {/* Linked Step 1/2 specs summary (no duplicate re-entry) */}
          <div className="pb-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-slate-500 block">
                Using specifications already entered
              </span>
              <p className="text-sm font-semibold text-[#071A2B] mt-0.5">
                {vehicleFactSummary || 'Complete Step 1 specs to enable accurate generation'}
              </p>
            </div>
            <span className="text-xs text-slate-500 shrink-0">
              Only stated facts are included
            </span>
          </div>

          {/* Short Optional Factual Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Key Vehicle Features <span className="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={keyFeatures}
                onChange={(e) => setKeyFeatures(e.target.value)}
                placeholder="e.g. Panoramic sunroof, leather seats, 360 camera"
                className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#071A2B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Engine &amp; Mechanical Condition{' '}
                <span className="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={mechanicalCondition}
                onChange={(e) => setMechanicalCondition(e.target.value)}
                placeholder="e.g. Smooth engine, responsive gearbox, cold AC"
                className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#071A2B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Maintenance / Service History{' '}
                <span className="text-slate-400 font-normal">(if known)</span>
              </label>
              <input
                type="text"
                value={serviceHistory}
                onChange={(e) => setServiceHistory(e.target.value)}
                placeholder="e.g. Regular synthetic oil service every 5,000 km"
                className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#071A2B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Interior &amp; Exterior Highlights{' '}
                <span className="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={highlights}
                onChange={(e) => setHighlights(e.target.value)}
                placeholder="e.g. Clean leather upholstery, unmarked alloy rims"
                className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#071A2B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Special Accessories or Upgrades{' '}
                <span className="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={upgrades}
                onChange={(e) => setUpgrades(e.target.value)}
                placeholder="e.g. Two smart keys, Apple CarPlay module"
                className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#071A2B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Known Defects or Issues{' '}
                <span className="text-slate-400 font-normal">(if any)</span>
              </label>
              <input
                type="text"
                value={knownDefects}
                onChange={(e) => setKnownDefects(e.target.value)}
                placeholder="e.g. Minor scratch on rear bumper"
                className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#071A2B]"
              />
            </div>
          </div>

          {/* Subtle Tone/Length & Single Generate Action */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1">
            <div className="grid grid-cols-2 gap-3 sm:w-96">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tone
                </label>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value as ListingTone)}
                  className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-[#071A2B]"
                >
                  <option value="executive_concierge">Executive Concierge</option>
                  <option value="trust_transparent">Trust &amp; Transparent</option>
                  <option value="family_practical">Clear &amp; Practical</option>
                  <option value="value_focused">Value Focused</option>
                  <option value="performance_enthusiast">Enthusiast</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Length
                </label>
                <select
                  value={length}
                  onChange={(e) => setLength(e.target.value as ListingLength)}
                  className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-[#071A2B]"
                >
                  <option value="concise">Concise</option>
                  <option value="standard">Standard</option>
                  <option value="comprehensive">Detailed</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => runAction('generate')}
              disabled={generating || !canGenerate}
              className="h-10 px-5 bg-[#071A2B] hover:bg-[#0B2239] disabled:opacity-50 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-2 transition cursor-pointer shrink-0"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Generating...</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-4 h-4 text-[#EF233C]" />
                  <span>Generate Description</span>
                </>
              )}
            </button>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs sm:text-sm text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF233C]" />
              <span>{error}</span>
            </div>
          )}

          {/* Confirmation if dealer had pre-existing manual copy */}
          {pendingManualOverwrite && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-amber-900">
                  Your listing already has a description. Would you like to replace it with the generated draft?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onApplyDescription(pendingManualOverwrite);
                      setPendingManualOverwrite(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#071A2B] text-white text-xs font-semibold cursor-pointer"
                  >
                    Use Generated Draft
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingManualOverwrite(null)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-semibold cursor-pointer"
                  >
                    Keep Existing
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-700 bg-white p-3 rounded-lg border border-amber-200/70 whitespace-pre-line">
                {pendingManualOverwrite}
              </p>
            </div>
          )}

          {/* Editable Approved Description + Refine Actions */}
          {(result || currentDescription.trim().length > 0) && (
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="vehicle-description-ai-editor"
                  className="text-xs font-semibold text-[#071A2B]"
                >
                  Listing Description (editable — saved automatically)
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => runAction('regenerate')}
                    disabled={generating || !canGenerate}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Regenerate</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => runAction('shorter')}
                    disabled={generating || !canGenerate}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer disabled:opacity-50"
                  >
                    Shorter
                  </button>
                  <button
                    type="button"
                    onClick={() => runAction('improve_grammar')}
                    disabled={generating || !canGenerate}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer disabled:opacity-50"
                  >
                    Polish Grammar
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryMode('manual')}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#071A2B] hover:underline cursor-pointer"
                  >
                    Switch to manual writing
                  </button>
                </div>
              </div>

              <textarea
                id="vehicle-description-ai-editor"
                rows={6}
                value={currentDescription}
                onChange={(e) => onApplyDescription(e.target.value)}
                className="w-full p-3.5 text-sm bg-slate-50/50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-[#071A2B] leading-relaxed"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="tabular-nums">
                  {wordCount} {wordCount === 1 ? 'word' : 'words'} · {currentDescription.length} characters
                </span>

                {result && (
                  <button
                    type="button"
                    onClick={() => setShowSeoDetails((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#071A2B] cursor-pointer"
                  >
                    <span>View generated highlights &amp; SEO copy</span>
                    {showSeoDetails ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>

              {result && showSeoDetails && (
                <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-600">SEO Title &amp; Summary</span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(
                            'seo',
                            `${result.short_summary}\n\nSEO Title: ${result.seo_title}\nMeta: ${result.seo_meta_description}`
                          )
                        }
                        className="inline-flex items-center gap-1 text-slate-500 hover:text-[#071A2B] cursor-pointer"
                      >
                        {copiedField === 'seo' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedField === 'seo' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-slate-700">
                      <p className="font-semibold text-[#071A2B]">{result.seo_title}</p>
                      <p>{result.short_summary}</p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-600">Factual Highlights</span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(
                            'highlights',
                            result.selling_highlights.map((h) => `• ${h}`).join('\n')
                          )
                        }
                        className="inline-flex items-center gap-1 text-slate-500 hover:text-[#071A2B] cursor-pointer"
                      >
                        {copiedField === 'highlights' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedField === 'highlights' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <ul className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1 text-slate-700">
                      {result.selling_highlights.map((item, idx) => (
                        <li key={idx}>• {item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
