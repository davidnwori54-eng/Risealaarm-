import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, BellRing, Check, ExternalLink, ShieldAlert, Volume2 } from 'lucide-react';
import { formatTimeParts12h, type AlarmTriggerPayload } from '../alarm';
import { HABIT_CATALOG } from '../lib/habits';
import type { WakeMethod } from '../types/riseup';
import { HabitIcon, HabitImage } from './HabitImage';
import { ExerciseMotionProof } from './proofs/ExerciseMotionProof';
import { ReadPhotoProof } from './proofs/ReadPhotoProof';
import { SingMicProof } from './proofs/SingMicProof';

interface RingingScreenProps {
  trigger: AlarmTriggerPayload;
  displayName: string;
  onUnlockSound: () => Promise<void>;
  onStopSoundNow: () => void;
  onRestartSound: () => Promise<void>;
  onFinishSuccess: (durationSeconds: number, method: WakeMethod) => Promise<void>;
  onFinishEmergencyStop: (durationSeconds: number) => Promise<void>;
}

const HOLD_DURATION_MS = 10000;
const CHECKIN_SECONDS = 120;
const REQUIRED_PROMPTS = 3;
const PROMPT_WINDOW_SECONDS = 15;

function generateRandomPromptTimes(): number[] {
  const randomInRange = (min: number, max: number) =>
    min + Math.floor(Math.random() * (max - min + 1));
  return [
    randomInRange(20, 38),
    randomInRange(54, 72),
    randomInRange(88, 106),
  ];
}

function formatMMSS(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const RingingScreen: React.FC<RingingScreenProps> = ({
  trigger,
  displayName,
  onUnlockSound,
  onStopSoundNow,
  onRestartSound,
  onFinishSuccess,
  onFinishEmergencyStop,
}) => {
  const habitMeta = HABIT_CATALOG[trigger.habit];
  const habitDisplayName =
    trigger.habit === 'custom' && trigger.customHabitName
      ? trigger.customHabitName
      : habitMeta.label;
  const timeParts = formatTimeParts12h(trigger.time);
  const steps = trigger.steps ?? [];
  const sources = trigger.sources ?? [];

  const [phase, setPhase] = useState<'ringing' | 'checkin' | 'done'>('ringing');
  const [doneOutcome, setDoneOutcome] = useState<'success' | 'missed' | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [soundPromptVisible, setSoundPromptVisible] = useState(true);
  const [soundSilencedByAwake, setSoundSilencedByAwake] = useState(false);
  const [soundPausedForMic, setSoundPausedForMic] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Proof mode: built-in habits unchanged; custom habits use chosen proofType (defaulting to timer_taps)
  const initialProofMode: 'read_photo' | 'exercise_motion' | 'sing_mic' | 'timer_taps' =
    trigger.habit === 'read'
      ? 'read_photo'
      : trigger.habit === 'exercise'
      ? 'exercise_motion'
      : trigger.habit === 'sing'
      ? 'sing_mic'
      : trigger.habit === 'custom'
      ? trigger.customProofType === 'photo'
        ? 'read_photo'
        : trigger.customProofType === 'motion'
        ? 'exercise_motion'
        : trigger.customProofType === 'voice'
        ? 'sing_mic'
        : 'timer_taps'
      : 'timer_taps';
  const [proofMode, setProofMode] = useState<
    'read_photo' | 'exercise_motion' | 'sing_mic' | 'timer_taps'
  >(initialProofMode);
  const [usedFallback, setUsedFallback] = useState(false);
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [completedMethodLabel, setCompletedMethodLabel] = useState<string | null>(null);

  // Hold-for-10-seconds emergency stop state
  const [holdProgress, setHoldProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const holdStartRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const emergencyFiredRef = useRef(false);

  // 2-minute habit check-in with random "tap to confirm" prompts
  const [checkinStarted, setCheckinStarted] = useState(false);
  const [timerRemaining, setTimerRemaining] = useState(CHECKIN_SECONDS);
  const [confirmedCount, setConfirmedCount] = useState(0);
  const [activePromptIdx, setActivePromptIdx] = useState<number | null>(null);
  const [promptSecondsLeft, setPromptSecondsLeft] = useState(PROMPT_WINDOW_SECONDS);
  const [promptMissed, setPromptMissed] = useState(false);
  const [missedCount, setMissedCount] = useState(0);

  const checkinElapsedRef = useRef(0);
  const promptTargetsRef = useRef<number[]>([]);
  const activePromptIdxRef = useRef<number | null>(null);
  const promptWindowRef = useRef(PROMPT_WINDOW_SECONDS);
  const confirmedCountRef = useRef(0);
  const missedAlertFiredRef = useRef(false);
  const onRestartSoundRef = useRef(onRestartSound);
  const phaseRef = useRef(phase);

  useEffect(() => {
    onRestartSoundRef.current = onRestartSound;
  }, [onRestartSound]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // Lock body scroll while ringing takeover is mounted
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - trigger.triggeredAt) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [trigger.triggeredAt]);

  // Single 1s ticker for the 2-minute check-in + random confirmation prompts
  useEffect(() => {
    if (!checkinStarted || phase === 'done') return;

    const id = window.setInterval(() => {
      checkinElapsedRef.current += 1;
      const remaining = Math.max(0, CHECKIN_SECONDS - checkinElapsedRef.current);
      setTimerRemaining(remaining);

      if (activePromptIdxRef.current === null) {
        const nextIdx = confirmedCountRef.current;
        const target = promptTargetsRef.current[nextIdx];
        if (
          nextIdx < REQUIRED_PROMPTS &&
          typeof target === 'number' &&
          checkinElapsedRef.current >= target
        ) {
          activePromptIdxRef.current = nextIdx;
          promptWindowRef.current = PROMPT_WINDOW_SECONDS;
          missedAlertFiredRef.current = false;
          setActivePromptIdx(nextIdx);
          setPromptSecondsLeft(PROMPT_WINDOW_SECONDS);
          setPromptMissed(false);
          setPhase('checkin');
          try {
            navigator.vibrate?.([200, 120, 200]);
          } catch {
            // Ignore vibration failures
          }
        }
      } else {
        if (promptWindowRef.current > 0) {
          promptWindowRef.current -= 1;
          setPromptSecondsLeft(promptWindowRef.current);
        }
        if (promptWindowRef.current === 0 && !missedAlertFiredRef.current) {
          missedAlertFiredRef.current = true;
          setPromptMissed(true);
          setMissedCount((prev) => prev + 1);
          setSoundSilencedByAwake(false);
          setPhase('checkin');
          void onRestartSoundRef.current();
        }
      }
    }, 1000);

    return () => window.clearInterval(id);
  }, [checkinStarted, phase]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const cancelHold = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    holdStartRef.current = null;
    setIsHolding(false);
    if (!emergencyFiredRef.current) {
      setHoldProgress(0);
    }
  };

  const triggerEmergencyStop = async () => {
    if (emergencyFiredRef.current) return;
    emergencyFiredRef.current = true;
    cancelHold();
    setHoldProgress(1);
    setIsSubmitting(true);
    const dur = Math.max(1, Math.floor((Date.now() - trigger.triggeredAt) / 1000));
    try {
      await onFinishEmergencyStop(dur);
      setDoneOutcome('missed');
      setPhase('done');
    } finally {
      setIsSubmitting(false);
    }
  };

  const startHold = () => {
    if (emergencyFiredRef.current || isSubmitting || phase === 'done') return;
    if (!soundSilencedByAwake) {
      void onUnlockSound();
    }
    setSoundPromptVisible(false);
    setIsHolding(true);
    holdStartRef.current = performance.now();

    const tick = (now: number) => {
      if (holdStartRef.current === null) return;
      const elapsed = now - holdStartRef.current;
      const ratio = Math.min(1, elapsed / HOLD_DURATION_MS);
      setHoldProgress(ratio);
      if (ratio >= 1) {
        void triggerEmergencyStop();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  };

  const startTimerTaps = () => {
    promptTargetsRef.current = generateRandomPromptTimes();
    checkinElapsedRef.current = 0;
    confirmedCountRef.current = 0;
    activePromptIdxRef.current = null;
    promptWindowRef.current = PROMPT_WINDOW_SECONDS;
    missedAlertFiredRef.current = false;
    setTimerRemaining(CHECKIN_SECONDS);
    setConfirmedCount(0);
    setActivePromptIdx(null);
    setPromptSecondsLeft(PROMPT_WINDOW_SECONDS);
    setPromptMissed(false);
    setMissedCount(0);
    setCheckinStarted(true);
  };

  const handleFallbackToTimer = (reason: string) => {
    setUsedFallback(true);
    setFallbackReason(reason);
    setProofMode('timer_taps');
    if (soundPausedForMic) {
      setSoundPausedForMic(false);
      if (trigger.awakeBehavior !== 'stop_on_awake' && !soundSilencedByAwake) {
        void onRestartSoundRef.current();
      }
    }
    if (!checkinStarted) {
      startTimerTaps();
    }
  };

  const handleMicListeningChange = (listening: boolean) => {
    setSoundPausedForMic(listening);
    if (listening) {
      onStopSoundNow();
    } else if (
      phaseRef.current !== 'done' &&
      !soundSilencedByAwake &&
      trigger.awakeBehavior !== 'stop_on_awake'
    ) {
      void onRestartSoundRef.current();
    }
  };

  const handleTapAwake = () => {
    if (proofMode === 'timer_taps' && !checkinStarted) {
      startTimerTaps();
    }

    if (trigger.awakeBehavior === 'stop_on_awake' && !promptMissed) {
      // Option (a): stop sound immediately, keep habit proof running
      onStopSoundNow();
      setSoundSilencedByAwake(true);
      setSoundPromptVisible(false);
    } else {
      // Option (b, default): keep ringing loudly until habit check finishes
      void onUnlockSound();
    }
    setPhase('checkin');
  };

  const handleConfirmPrompt = () => {
    if (activePromptIdxRef.current === null) return;
    const wasMissed = promptMissed;
    activePromptIdxRef.current = null;
    missedAlertFiredRef.current = false;
    confirmedCountRef.current += 1;

    setActivePromptIdx(null);
    setPromptMissed(false);
    setConfirmedCount(confirmedCountRef.current);

    if (wasMissed && trigger.awakeBehavior === 'stop_on_awake') {
      onStopSoundNow();
      setSoundSilencedByAwake(true);
    }
  };

  const canFinishCheckin =
    timerRemaining === 0 && confirmedCount >= REQUIRED_PROMPTS && activePromptIdx === null;

  const completeWithMethod = async (method: WakeMethod, label: string) => {
    if (isSubmitting || phase === 'done') return;
    setIsSubmitting(true);
    setCompletedMethodLabel(label);
    const dur = Math.max(1, Math.floor((Date.now() - trigger.triggeredAt) / 1000));
    try {
      await onFinishSuccess(dur, method);
      setDoneOutcome('success');
      setPhase('done');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCompleteCheckin = async () => {
    if (!canFinishCheckin) return;
    const method: WakeMethod =
      trigger.habit === 'pray' && !usedFallback ? 'pray_timer' : 'fallback_timer';
    await completeWithMethod(
      method,
      usedFallback ? 'Timer & random taps fallback' : 'Timer & random taps'
    );
  };

  const secondsLeftToHold = Math.ceil((1 - holdProgress) * (HOLD_DURATION_MS / 1000));
  const progressPct = Math.min(100, ((CHECKIN_SECONDS - timerRemaining) / CHECKIN_SECONDS) * 100);

  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex flex-col justify-between overflow-y-auto bg-[#06090F] text-[#F4F7FB]"
      role="alertdialog"
      aria-modal="true"
      aria-label="Alarm ringing"
    >
      {/* Background habit photograph with intense dark scrim */}
      <HabitImage
        habit={trigger.habit}
        className="pointer-events-none fixed inset-0 h-full w-full opacity-25"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-t from-[#06090F] via-[#06090F]/85 to-[#06090F]/70"
      />

      {/* Top bar */}
      <header className="relative z-10 mx-auto flex w-full max-w-2xl items-center justify-between px-6 pt-safe">
        <span className="text-sm font-semibold text-[#F4F7FB]">
          {promptMissed
            ? 'Missed check · Alarm restarted'
            : soundPausedForMic
            ? 'Alarm paused · Listening to voice'
            : soundSilencedByAwake
            ? 'Alarm paused · Finish check-in'
            : trigger.isTest
            ? 'Test alarm ringing'
            : 'Morning alarm ringing'}
        </span>
        <span className="font-mono text-sm tabular-nums text-[#8FA0B8]">
          {formatMMSS(elapsedSeconds)}
        </span>
      </header>

      {/* Main focal center */}
      <main className="relative z-10 mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-6 py-5 text-center">
        {phase === 'ringing' && (
          <div className="flex w-full flex-col items-center animate-fade-up">
            {/* Pulsing alarm beacon */}
            <div className="relative flex h-24 w-24 items-center justify-center">
              <div
                aria-hidden="true"
                className="animate-ring-pulse absolute inset-0 rounded-full bg-[#FF4D2E]/35"
              />
              <div className="signal-glow relative flex h-16 w-16 items-center justify-center rounded-full bg-[#FF4D2E] text-white">
                <BellRing className="animate-ring-shake h-8 w-8" />
              </div>
            </div>

            <div className="mt-6 flex items-baseline justify-center gap-2">
              <span className="tabular-clock text-[clamp(4.5rem,18vw,8rem)] font-bold leading-none text-[#F4F7FB]">
                {timeParts.display}
              </span>
              <span className="font-display text-3xl font-semibold text-[#8FA0B8] sm:text-4xl">
                {timeParts.period}
              </span>
            </div>

            <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-[#F4F7FB] sm:text-4xl">
              Rise up, {displayName}
            </h1>

            <div className="mt-3 flex items-center gap-2 text-base font-medium text-[#C6FF00]">
              <HabitIcon habit={trigger.habit} className="h-5 w-5" />
              <span>
                {habitDisplayName}
                {trigger.label ? ` · ${trigger.label}` : ''}
              </span>
            </div>
            <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-[#CBD5E1]">
              {habitMeta.promptCopy}
            </p>

            {/* Saved habit steps preview on ringing screen */}
            {steps.length > 0 && (
              <div className="mt-5 w-full max-w-md rounded-2xl border border-white/10 bg-[#0D131D]/85 p-4 text-left backdrop-blur-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#C6FF00]">Your morning steps</p>
                  {trigger.stepsSource === 'gemini' && sources.length === 0 && (
                    <span className="text-[11px] font-medium text-[#FFB800]">
                      AI suggestions, not from web search
                    </span>
                  )}
                </div>
                <ol className="mt-2 space-y-2 text-sm text-[#E2E8F0]">
                  {steps.map((s, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-0.5 shrink-0 font-mono text-xs text-[#8FA0B8]">
                        {idx + 1}.
                      </span>
                      <span className="min-w-0 flex-1 break-words leading-relaxed">{s}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {soundPromptVisible && (
              <button
                type="button"
                onClick={() => {
                  void onUnlockSound();
                  setSoundPromptVisible(false);
                }}
                className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/8 px-4 text-xs font-medium text-[#CBD5E1] hover:bg-white/15"
              >
                <Volume2 className="h-4 w-4 text-[#C6FF00]" />
                Tap if sound is muted by your browser
              </button>
            )}
          </div>
        )}

        {phase === 'checkin' && proofMode !== 'timer_taps' && (
          <div className="w-full space-y-5 animate-fade-up">
            <div>
              <p className="text-sm font-medium text-[#C6FF00]">
                {habitDisplayName} · Proof check
                {!soundSilencedByAwake && !soundPausedForMic ? ' · Alarm ringing' : ''}
              </p>
              <h1 className="mt-1.5 font-display text-3xl font-bold tracking-tight text-[#F4F7FB] sm:text-4xl">
                {proofMode === 'read_photo'
                  ? trigger.habit === 'custom'
                    ? `Show a photo for ${habitDisplayName}`
                    : 'Show a page you are reading'
                  : proofMode === 'exercise_motion'
                  ? 'Get moving to stop the alarm'
                  : trigger.habit === 'custom'
                  ? 'Use your voice to prove you are up'
                  : 'Sing or hum to prove you are up'}
              </h1>
            </div>

            {proofMode === 'read_photo' && (
              <ReadPhotoProof
                customHabitName={trigger.habit === 'custom' ? habitDisplayName : undefined}
                customHabitNotes={trigger.habit === 'custom' ? trigger.customHabitNotes : undefined}
                onVerified={() => {
                  void completeWithMethod(
                    'read_photo',
                    trigger.habit === 'custom' ? `${habitDisplayName} photo check` : 'Page photo check'
                  );
                }}
                onFallback={handleFallbackToTimer}
              />
            )}

            {proofMode === 'exercise_motion' && (
              <ExerciseMotionProof
                onVerified={() => {
                  void completeWithMethod('exercise_motion', 'Motion sensor count');
                }}
                onFallback={handleFallbackToTimer}
              />
            )}

            {proofMode === 'sing_mic' && (
              <SingMicProof
                onListeningChange={handleMicListeningChange}
                onVerified={() => {
                  void completeWithMethod('sing_mic', 'Sustained voice check');
                }}
                onFallback={handleFallbackToTimer}
              />
            )}

            {steps.length > 0 && (
              <div className="rounded-2xl border border-white/12 bg-[#0D131D]/90 p-4 text-left">
                <p className="text-xs font-semibold text-[#C6FF00]">Steps for {habitDisplayName}</p>
                <ol className="mt-2 space-y-2 text-sm text-[#E2E8F0]">
                  {steps.map((s, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="mt-0.5 shrink-0 font-mono text-xs text-[#C6FF00]">
                        {idx + 1}.
                      </span>
                      <span className="min-w-0 flex-1 break-words leading-relaxed">{s}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => setPhase('ringing')}
              className="min-h-[44px] w-full rounded-2xl text-sm font-medium text-[#8FA0B8] hover:text-[#F4F7FB]"
            >
              Back to alarm view
            </button>
          </div>
        )}

        {phase === 'checkin' && proofMode === 'timer_taps' && (
          <div className="w-full space-y-5 animate-fade-up">
            <div>
              <p className="text-sm font-medium text-[#C6FF00]">
                {habitDisplayName} · 2-minute check-in
                {!soundSilencedByAwake ? ' · Alarm ringing' : ''}
              </p>
              <h1 className="mt-1.5 font-display text-4xl font-bold tracking-tight text-[#F4F7FB] sm:text-5xl">
                {promptMissed
                  ? 'Missed check — alarm restarted!'
                  : activePromptIdx !== null
                  ? 'Tap to confirm you are awake'
                  : canFinishCheckin
                  ? 'Check-in complete!'
                  : `Stay awake · ${formatMMSS(timerRemaining)}`}
              </h1>
              {fallbackReason && (
                <p className="mt-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-[#CBD5E1]">
                  {fallbackReason}
                </p>
              )}
            </div>

            {/* Countdown ring & progress bar */}
            <div className="space-y-3">
              <div className="mx-auto flex h-24 w-28 items-center justify-center rounded-2xl border border-white/15 bg-[#0D131D]/90 px-4">
                <span className="tabular-clock text-5xl font-bold text-[#C6FF00]">
                  {timerRemaining > 0 ? formatMMSS(timerRemaining) : <Check className="h-12 w-12" />}
                </span>
              </div>
              <div className="mx-auto h-2 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full transition-all duration-500 ${
                    promptMissed ? 'bg-[#FF4D2E]' : 'bg-[#C6FF00]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-xs font-medium text-[#8FA0B8]">
                Confirmed {confirmedCount} of {REQUIRED_PROMPTS} random checks
                {missedCount > 0 ? ` · Missed ${missedCount}` : ''}
              </p>
            </div>

            {/* Active random confirmation prompt */}
            {activePromptIdx !== null && (
              <div
                className={`space-y-3 rounded-2xl border p-4 ${
                  promptMissed
                    ? 'border-[#FF4D2E] bg-[#24100C]/95'
                    : 'border-[#C6FF00]/70 bg-[#141E09]/95'
                }`}
              >
                <div className="flex items-center justify-center gap-2 text-sm font-semibold">
                  {promptMissed ? (
                    <>
                      <AlertTriangle className="h-4 w-4 text-[#FF4D2E]" />
                      <span className="text-[#FFB4A6]">
                        You missed this prompt. Tap below to confirm you are up.
                      </span>
                    </>
                  ) : (
                    <span className="text-[#C6FF00]">
                      Random check {activePromptIdx + 1} of {REQUIRED_PROMPTS} · Respond within{' '}
                      <span className="font-mono tabular-nums">{promptSecondsLeft}s</span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleConfirmPrompt}
                  className={`min-h-[62px] w-full rounded-2xl text-lg font-bold transition-transform active:scale-[0.97] ${
                    promptMissed
                      ? 'signal-glow bg-[#FF4D2E] text-white'
                      : 'volt-glow bg-[#C6FF00] text-[#06090F]'
                  }`}
                >
                  Tap to Confirm I&rsquo;m Awake ({activePromptIdx + 1}/{REQUIRED_PROMPTS})
                </button>
              </div>
            )}

            {/* Full habit steps & sources shown during check-in */}
            {steps.length > 0 ? (
              <div className="rounded-2xl border border-white/12 bg-[#0D131D]/90 p-4 text-left">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#C6FF00]">
                    Steps for {habitDisplayName}
                  </p>
                  {trigger.stepsSource === 'gemini' && sources.length === 0 && (
                    <span className="text-[11px] font-medium text-[#FFB800]">
                      AI suggestions, not from web search
                    </span>
                  )}
                </div>
                <ol className="mt-2 space-y-2.5 text-sm text-[#E2E8F0]">
                  {steps.map((s, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="mt-0.5 shrink-0 font-mono text-xs text-[#C6FF00]">
                        {idx + 1}.
                      </span>
                      <span className="min-w-0 flex-1 break-words leading-relaxed">{s}</span>
                    </li>
                  ))}
                </ol>
                {sources.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-white/8 pt-2.5">
                    {sources.map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-start gap-1 break-words text-xs text-[#00E5FF] hover:underline"
                      >
                        <span className="break-words">{src.title}</span>
                        <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="mx-auto max-w-sm text-sm text-[#CBD5E1]">{habitMeta.promptCopy}</p>
            )}

            <div className="space-y-2.5">
              {activePromptIdx === null && (
                <button
                  type="button"
                  disabled={!canFinishCheckin || isSubmitting}
                  onClick={() => {
                    void handleCompleteCheckin();
                  }}
                  className="volt-glow min-h-[60px] w-full rounded-2xl bg-[#C6FF00] text-lg font-bold text-[#06090F] transition-transform active:scale-[0.98] disabled:bg-white/15 disabled:text-[#8FA0B8] disabled:shadow-none"
                >
                  {isSubmitting
                    ? 'Saving wake-up...'
                    : canFinishCheckin
                    ? soundSilencedByAwake
                      ? 'Finish Check & Keep Streak'
                      : 'Stop Alarm & Keep Streak'
                    : timerRemaining > 0
                    ? `Keep going · ${formatMMSS(timerRemaining)} left`
                    : `Confirm remaining checks (${confirmedCount}/${REQUIRED_PROMPTS})`}
                </button>
              )}
              {activePromptIdx === null && !canFinishCheckin && (
                <p className="text-xs text-[#8FA0B8]">
                  Random &ldquo;tap to confirm&rdquo; checks pop up during the 2 minutes. Missing one restarts the alarm sound.
                </p>
              )}
              <button
                type="button"
                onClick={() => setPhase('ringing')}
                className="min-h-[44px] w-full rounded-2xl text-sm font-medium text-[#8FA0B8] hover:text-[#F4F7FB]"
              >
                Back to alarm view
              </button>
            </div>
          </div>
        )}

        {phase === 'done' && (
          <div className="w-full space-y-5 animate-fade-up">
            <div
              className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full ${
                doneOutcome === 'success'
                  ? 'bg-[#C6FF00] text-[#06090F]'
                  : 'bg-[#FF4D2E]/20 text-[#FF4D2E]'
              }`}
            >
              {doneOutcome === 'success' ? (
                <Check className="h-10 w-10 stroke-[3]" />
              ) : (
                <ShieldAlert className="h-10 w-10" />
              )}
            </div>
            <h1 className="font-display text-5xl font-bold tracking-tight text-[#F4F7FB]">
              {doneOutcome === 'success' ? 'You are up!' : 'Emergency stop triggered'}
            </h1>
            <p className="mx-auto max-w-sm text-base text-[#CBD5E1]">
              {trigger.isTest
                ? doneOutcome === 'success'
                  ? `Test complete (${completedMethodLabel ?? 'Habit check'}). Your live streak was not modified.`
                  : 'You held for 10 seconds. On a real alarm, this resets your streak to 0.'
                : doneOutcome === 'success'
                ? `Wake-up recorded via ${completedMethodLabel ?? 'habit check'} and your streak has been updated.`
                : 'Alarm stopped and your streak has been reset to 0.'}
            </p>
          </div>
        )}
      </main>

      {/* Bottom thumb zone actions */}
      {phase !== 'done' && (
        <footer className="relative z-10 mx-auto w-full max-w-xl space-y-3.5 px-6 pb-safe">
          {phase === 'ringing' && (
            <button
              type="button"
              onClick={handleTapAwake}
              className="volt-glow min-h-[64px] w-full rounded-2xl bg-[#C6FF00] px-6 text-lg font-bold text-[#06090F] transition-transform active:scale-[0.98]"
            >
              {checkinStarted
                ? `Resume Check-In (${formatMMSS(timerRemaining)})`
                : `I’m Awake — Start ${habitDisplayName}`}
            </button>
          )}

          {/* Hold-for-10-seconds Emergency Stop (always available in both awakeBehavior modes) */}
          <div className="space-y-2">
            <button
              type="button"
              disabled={isSubmitting}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                startHold();
              }}
              onPointerUp={cancelHold}
              onPointerLeave={cancelHold}
              onPointerCancel={cancelHold}
              onContextMenu={(e) => e.preventDefault()}
              className="relative min-h-[60px] w-full select-none overflow-hidden rounded-2xl border border-[#FF4D2E]/50 bg-[#1A0D0B]/90 px-6 text-sm font-semibold text-[#FFB4A6] touch-none transition-transform active:scale-[0.99]"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 bg-[#FF4D2E] transition-none"
                style={{
                  width: `${holdProgress * 100}%`,
                  opacity: isHolding ? 0.9 : 0.65,
                }}
              />
              <span className="relative z-10 flex items-center justify-center gap-2 text-white">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                {isHolding
                  ? `Keep holding · ${secondsLeftToHold}s left`
                  : trigger.isTest
                  ? 'Hold 10s for Emergency Stop (test)'
                  : 'Hold 10s for Emergency Stop · Breaks streak'}
              </span>
            </button>
            <p className="text-center text-xs text-[#8FA0B8]">
              {trigger.isTest
                ? 'Release early to cancel. Real alarms reset your streak on emergency stop.'
                : 'Release early to cancel. Completing this stop resets your streak to 0.'}
            </p>
          </div>
        </footer>
      )}
    </div>,
    document.body
  );
};
