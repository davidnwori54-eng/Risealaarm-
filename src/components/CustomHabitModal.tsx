import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ExternalLink,
  ListChecks,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
  Camera,
  Activity,
  Mic,
  Timer,
} from 'lucide-react';
import type { CustomHabitInput } from '../lib/firestoreService';
import {
  buildDefaultHabitSteps,
  generateHabitSteps,
  HABIT_STEPS_TIMEOUT_MS,
} from '../lib/habitStepsApi';
import { PROOF_TYPE_OPTIONS, suggestProofType } from '../lib/proofSuggestion';
import type {
  CustomHabitProofType,
  CustomHabitRecord,
  HabitSourceLink,
} from '../types/riseup';

interface CustomHabitModalProps {
  initial: CustomHabitRecord | null;
  onClose: () => void;
  onSave: (
    input: CustomHabitInput,
    existingId?: string
  ) => Promise<CustomHabitRecord | void>;
  onDelete?: (habitId: string) => Promise<void>;
}

const TIMEOUT_SECONDS = Math.round(HABIT_STEPS_TIMEOUT_MS / 1000);

interface AutoResizeTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string;
}

const AutoResizeTextarea: React.FC<AutoResizeTextareaProps> = ({
  value,
  className = '',
  rows = 2,
  ...rest
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={rows}
      value={value}
      className={className}
      {...rest}
    />
  );
};

export const CustomHabitModal: React.FC<CustomHabitModalProps> = ({
  initial,
  onClose,
  onSave,
  onDelete,
}) => {
  const [name, setName] = useState(initial?.name ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [steps, setSteps] = useState<string[]>(initial?.steps ?? []);
  const [sources, setSources] = useState<HabitSourceLink[]>(initial?.sources ?? []);
  const [stepsSource, setStepsSource] = useState<'gemini' | 'manual' | 'none'>(
    initial?.stepsSource ?? 'none'
  );
  const [proofType, setProofType] = useState<CustomHabitProofType>(
    initial?.proofType ?? 'timer'
  );
  const [proofManuallyPicked, setProofManuallyPicked] = useState<boolean>(
    Boolean(initial)
  );
  const [newStepText, setNewStepText] = useState('');

  const suggestedProof = suggestProofType(name);

  useEffect(() => {
    if (!proofManuallyPicked && name.trim().length >= 2) {
      setProofType(suggestedProof);
    }
  }, [name, proofManuallyPicked, suggestedProof]);

  const [generating, setGenerating] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(TIMEOUT_SECONDS);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!generating) {
      setSecondsLeft(TIMEOUT_SECONDS);
      return;
    }
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [generating]);

  const cancelGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
  };

  const handleGenerateSteps = async (targetName = name, targetNotes = notes) => {
    const cleanName = targetName.trim();
    if (cleanName.length < 2) {
      setError('Enter a habit name (at least 2 characters) first.');
      return null;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setInfo(null);
    setSearchFailed(false);
    setSecondsLeft(TIMEOUT_SECONDS);
    setGenerating(true);
    try {
      const result = await generateHabitSteps({
        habitName: cleanName,
        notes: targetNotes,
        signal: controller.signal,
      });
      setSteps(result.steps);
      setSources(result.sources);
      setStepsSource('gemini');
      setSearchFailed(false);

      if (result.mode === 'search' && result.sources.length > 0) {
        setInfo(
          `Found ${result.steps.length} steps with ${result.sources.length} web source${
            result.sources.length === 1 ? '' : 's'
          }. Review or edit them before saving.`
        );
      } else {
        setInfo(
          'AI suggestions, not from web search. Review or edit them before saving.'
        );
      }
      return result;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not reach search or AI right now. Use simple default steps or type your own below.';
      setSearchFailed(true);
      setError(msg);
      return null;
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setGenerating(false);
      }
    }
  };

  const handleUseDefaultSteps = () => {
    const defaults = buildDefaultHabitSteps(name);
    setSteps(defaults);
    setSources([]);
    setStepsSource('manual');
    setSearchFailed(false);
    setError(null);
    setInfo('Simple default starter steps added. Edit or remove any step before saving.');
  };

  const handleAddManualStep = () => {
    const text = newStepText.trim().slice(0, 160);
    if (!text || steps.length >= 7) return;
    setSteps((prev) => [...prev, text]);
    setNewStepText('');
    setError(null);
    if (stepsSource === 'none') {
      setStepsSource('manual');
    }
  };

  const handleUpdateStep = (idx: number, val: string) => {
    setSteps((prev) => prev.map((s, i) => (i === idx ? val.slice(0, 160) : s)));
  };

  const handleRemoveStep = (idx: number) => {
    setSteps((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanName = name.trim().slice(0, 50);
    if (!cleanName) {
      setError('Please enter a habit name.');
      return;
    }

    // Never block saving on step generation — cancel any in-flight request first.
    if (generating) {
      cancelGeneration();
    }

    const cleanedSteps = steps
      .map((s) => s.trim().slice(0, 160))
      .filter((s) => s.length > 0)
      .slice(0, 7);

    setSaving(true);
    try {
      await onSave(
        {
          name: cleanName,
          notes: notes.trim().slice(0, 200),
          steps: cleanedSteps,
          sources,
          stepsSource: cleanedSteps.length === 0 ? 'none' : stepsSource,
          proofType,
        },
        initial?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save habit.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!initial || !onDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    cancelGeneration();
    setSaving(true);
    try {
      await onDelete(initial.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete habit.');
      setSaving(false);
    }
  };

  const isAiWithoutSearch =
    steps.length > 0 && stepsSource === 'gemini' && sources.length === 0;

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end justify-center bg-black/85 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={initial ? 'Edit custom habit' : 'Add custom habit'}
    >
      <form
        onSubmit={(e) => {
          void handleSave(e);
        }}
        className="flex h-[100dvh] w-full max-w-xl flex-col overflow-hidden bg-[#0D131D] sm:h-auto sm:max-h-[92dvh] sm:rounded-3xl sm:border sm:border-white/12 animate-fade-up"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/8 px-5 pb-3.5 pt-safe sm:px-6 sm:py-4">
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F7FB] sm:text-3xl">
            {initial ? 'Edit Habit' : 'New Habit'}
          </h2>
          <button
            type="button"
            onClick={() => {
              cancelGeneration();
              onClose();
            }}
            aria-label="Close habit editor"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#8FA0B8] hover:bg-white/10 hover:text-[#F4F7FB]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6 sm:py-6">
          <div>
            <label htmlFor="custom-habit-name" className="text-sm font-medium text-[#8FA0B8]">
              Habit name
            </label>
            <input
              id="custom-habit-name"
              type="text"
              required
              maxLength={50}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Journal, Stretch, Hydrate, Walk the dog"
              className="mt-2 min-h-[52px] w-full rounded-2xl border border-white/15 bg-[#06090F] px-4 text-base text-[#F4F7FB] placeholder:text-[#5B6B82] focus:border-[#C6FF00] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="custom-habit-notes" className="text-sm font-medium text-[#8FA0B8]">
              Details (optional)
            </label>
            <textarea
              id="custom-habit-notes"
              rows={2}
              maxLength={200}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any preference, e.g. beginner friendly, 5 minutes, no equipment"
              className="mt-2 w-full resize-none rounded-2xl border border-white/12 bg-[#06090F] px-4 py-3 text-sm text-[#F4F7FB] placeholder:text-[#5B6B82] focus:border-[#C6FF00] focus:outline-none"
            />
          </div>

          {/* Proof check selector */}
          <div className="space-y-3 border-t border-white/8 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#F4F7FB]">Alarm proof check</h3>
                <p className="text-xs text-[#8FA0B8]">
                  Choose how to verify this habit. Timer &amp; taps fallback and emergency stop always stay available.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {PROOF_TYPE_OPTIONS.map((opt) => {
                const selected = proofType === opt.id;
                const isSuggested = name.trim().length >= 2 && suggestedProof === opt.id;
                const Icon =
                  opt.id === 'photo'
                    ? Camera
                    : opt.id === 'motion'
                    ? Activity
                    : opt.id === 'voice'
                    ? Mic
                    : Timer;

                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setProofManuallyPicked(true);
                      setProofType(opt.id);
                    }}
                    className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                      selected
                        ? 'border-[#C6FF00] bg-[#C6FF00]/10 text-[#F4F7FB]'
                        : 'border-white/12 bg-[#06090F]/70 text-[#CBD5E1] hover:border-white/25'
                    }`}
                  >
                    <Icon
                      className={`mt-0.5 h-5 w-5 shrink-0 ${
                        selected ? 'text-[#C6FF00]' : 'text-[#8FA0B8]'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{opt.label}</span>
                        {isSuggested && (
                          <span className="text-[11px] font-semibold text-[#C6FF00]">
                            Suggested
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs leading-snug text-[#8FA0B8]">
                        {opt.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search / AI fallback / Simple defaults / Manual entry */}
          <div className="space-y-3 border-t border-white/8 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#F4F7FB]">
                  Starter steps ({steps.length}/7)
                </h3>
                <p className="text-xs text-[#8FA0B8]">
                  Tries web search first, then AI without search (15s max). You can always edit or save without steps.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {generating ? (
                  <button
                    type="button"
                    onClick={cancelGeneration}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/8 px-4 text-xs font-semibold text-[#F4F7FB] hover:bg-white/15"
                  >
                    <Loader2 className="h-4 w-4 animate-spin text-[#C6FF00]" />
                    Stop ({secondsLeft}s)
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={name.trim().length < 2}
                    onClick={() => {
                      void handleGenerateSteps();
                    }}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#C6FF00]/45 bg-[#C6FF00]/10 px-4 text-xs font-semibold text-[#C6FF00] transition-colors hover:bg-[#C6FF00]/15 disabled:opacity-50"
                  >
                    <Search className="h-4 w-4" />
                    {steps.length > 0 ? 'Refresh steps' : 'Find steps'}
                  </button>
                )}
                {steps.length === 0 && !generating && (
                  <button
                    type="button"
                    onClick={handleUseDefaultSteps}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/6 px-3.5 text-xs font-semibold text-[#E2E8F0] hover:bg-white/12"
                  >
                    <ListChecks className="h-4 w-4 text-[#C6FF00]" />
                    Use default steps
                  </button>
                )}
              </div>
            </div>

            {isAiWithoutSearch && (
              <p className="rounded-xl border border-[#FFB800]/35 bg-[#FFB800]/10 px-3.5 py-2 text-xs font-semibold text-[#FFD166]">
                AI suggestions, not from web search
              </p>
            )}

            {info && !isAiWithoutSearch && (
              <p className="text-xs font-medium text-[#C6FF00]">{info}</p>
            )}
            {error && (
              <div role="alert" className="space-y-2.5 rounded-xl border border-[#FF4D2E]/35 bg-[#FF4D2E]/10 px-3.5 py-3">
                <p className="text-xs font-medium leading-relaxed text-[#FFB4A6]">{error}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {name.trim().length >= 2 && !generating && (
                    <button
                      type="button"
                      onClick={() => {
                        void handleGenerateSteps();
                      }}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-semibold text-[#F4F7FB] hover:bg-white/15"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Retry
                    </button>
                  )}
                  {searchFailed && steps.length === 0 && (
                    <button
                      type="button"
                      onClick={handleUseDefaultSteps}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#C6FF00] px-3 text-xs font-bold text-[#06090F]"
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                      Use simple default steps
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Editable step list (multi-line auto-sizing so full text shows on small screens) */}
            {steps.length > 0 && (
              <div className="space-y-2.5">
                {steps.map((stepText, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <span className="mt-3 w-5 shrink-0 text-right font-mono text-xs text-[#8FA0B8]">
                      {idx + 1}.
                    </span>
                    <AutoResizeTextarea
                      rows={2}
                      maxLength={160}
                      aria-label={`Step ${idx + 1}`}
                      value={stepText}
                      onChange={(e) => handleUpdateStep(idx, e.target.value)}
                      className="min-h-[48px] min-w-0 flex-1 resize-none break-words rounded-xl border border-white/12 bg-[#06090F] px-3.5 py-2.5 text-sm leading-relaxed text-[#F4F7FB] focus:border-[#C6FF00] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveStep(idx)}
                      aria-label={`Remove step ${idx + 1}`}
                      className="flex h-[46px] w-[42px] shrink-0 items-center justify-center rounded-xl text-[#8FA0B8] hover:bg-white/8 hover:text-[#FF6B52]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Add manual step */}
            {steps.length < 7 && (
              <div className="flex items-start gap-2">
                <AutoResizeTextarea
                  rows={2}
                  maxLength={160}
                  aria-label="New habit step"
                  value={newStepText}
                  onChange={(e) => setNewStepText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleAddManualStep();
                    }
                  }}
                  placeholder="Type a step and tap Add..."
                  className="min-h-[48px] min-w-0 flex-1 resize-none break-words rounded-xl border border-white/10 bg-[#06090F] px-3.5 py-2.5 text-sm leading-relaxed text-[#F4F7FB] placeholder:text-[#5B6B82] focus:border-[#C6FF00] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddManualStep}
                  disabled={!newStepText.trim()}
                  className="inline-flex min-h-[46px] shrink-0 items-center gap-1.5 rounded-xl bg-white/10 px-4 text-xs font-semibold text-[#F4F7FB] hover:bg-white/15 disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                  Add
                </button>
              </div>
            )}

            {/* Grounded sources */}
            {sources.length > 0 && (
              <div className="rounded-2xl border border-white/8 bg-[#06090F]/80 p-3.5">
                <p className="text-xs font-medium text-[#8FA0B8]">Sources from Google Search</p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                  {sources.map((src) => (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-start gap-1 break-words text-xs font-medium text-[#00E5FF] hover:underline"
                    >
                      <span className="break-words">{src.title}</span>
                      <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/8 px-5 py-4 pb-safe sm:px-6">
          {initial && onDelete ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                void handleDelete();
              }}
              className={`inline-flex min-h-[52px] items-center gap-2 rounded-2xl px-4 text-sm font-semibold transition-colors ${
                confirmDelete
                  ? 'bg-[#FF4D2E] text-white'
                  : 'bg-white/6 text-[#FF6B52] hover:bg-[#FF4D2E]/15'
              }`}
            >
              <Trash2 className="h-4 w-4" />
              {confirmDelete ? 'Confirm delete' : 'Delete'}
            </button>
          ) : (
            <div />
          )}

          <button
            type="submit"
            disabled={saving}
            className="volt-glow inline-flex min-h-[52px] min-w-[160px] items-center justify-center gap-2 rounded-2xl bg-[#C6FF00] px-7 text-base font-bold text-[#06090F] transition-transform active:scale-[0.98] disabled:opacity-60"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Saving...
              </>
            ) : generating ? (
              'Save Now'
            ) : (
              'Save Habit'
            )}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
};
