import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { GOAL_OPTIONS, HABIT_CATALOG, HABIT_ORDER } from '../lib/habits';
import type { BuiltInHabitId } from '../types/riseup';
import { HabitIcon, HabitImage } from './HabitImage';

interface OnboardingScreenProps {
  initialName: string;
  onComplete: (data: {
    displayName: string;
    goals: string[];
    selectedHabits: BuiltInHabitId[];
  }) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({
  initialName,
  onComplete,
  onSignOut,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [displayName, setDisplayName] = useState(initialName.trim().slice(0, 60));
  const [goals, setGoals] = useState<string[]>(['Stop hitting snooze']);
  const [selectedHabits, setSelectedHabits] = useState<BuiltInHabitId[]>(['read']);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleGoal = (goal: string) => {
    setGoals((prev) => {
      if (prev.includes(goal)) {
        return prev.filter((g) => g !== goal);
      }
      if (prev.length >= 5) return prev;
      return [...prev, goal];
    });
  };

  const toggleHabit = (habit: BuiltInHabitId) => {
    setSelectedHabits((prev) => {
      if (prev.includes(habit)) {
        if (prev.length === 1) return prev;
        return prev.filter((h) => h !== habit);
      }
      return [...prev, habit];
    });
  };

  const handleNext = async () => {
    setError(null);
    if (step === 1) {
      if (!displayName.trim()) {
        setError('Please enter the name RiseUp should greet you with.');
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (goals.length === 0) {
        setError('Pick at least one morning goal to continue.');
        return;
      }
      setStep(3);
      return;
    }
    setIsSaving(true);
    try {
      await onComplete({
        displayName: displayName.trim().slice(0, 60),
        goals: goals.slice(0, 5),
        selectedHabits,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your setup. Try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#06090F] text-[#F4F7FB]">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-6 pt-8 pt-safe">
        <span className="font-display text-2xl font-bold tracking-tight">RiseUp</span>
        <button
          type="button"
          onClick={() => {
            void onSignOut();
          }}
          className="min-h-[44px] px-2 text-sm font-medium text-[#8FA0B8] hover:text-[#F4F7FB]"
        >
          Sign out
        </button>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-6 py-8">
        {/* Progress bar */}
        <div className="mb-10 flex items-center gap-3">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10"
            >
              <div
                className="h-full bg-[#C6FF00] transition-transform duration-300 ease-out origin-left"
                style={{ transform: `scaleX(${step >= idx ? 1 : 0})` }}
              />
            </div>
          ))}
        </div>

        <div key={step} className="animate-fade-up">
          <p className="text-sm font-medium text-[#C6FF00]">Step {step} of 3</p>

          {step === 1 && (
            <div className="mt-3 max-w-xl">
              <h1 className="font-display text-5xl font-bold leading-tight tracking-tight sm:text-6xl">
                What should we call you?
              </h1>
              <p className="mt-4 text-base text-[#8FA0B8]">
                This shows on your morning wake-up screen when your alarm rings.
              </p>
              <label htmlFor="displayName" className="sr-only">
                Your name
              </label>
              <input
                id="displayName"
                type="text"
                autoFocus
                maxLength={60}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    void handleNext();
                  }
                }}
                placeholder="Your first name"
                className="mt-8 w-full rounded-2xl border border-white/15 bg-[#0D131D] px-5 py-4 text-xl font-medium text-[#F4F7FB] placeholder:text-[#5B6B82] focus:border-[#C6FF00] focus:outline-none"
              />
            </div>
          )}

          {step === 2 && (
            <div>
              <h1 className="font-display text-5xl font-bold leading-tight tracking-tight sm:text-6xl">
                What brings you up early?
              </h1>
              <p className="mt-4 text-base text-[#8FA0B8]">
                Select up to 5 goals that matter most right now.
              </p>
              <div className="mt-8 grid gap-3 sm:grid-cols-2">
                {GOAL_OPTIONS.map((goal) => {
                  const selected = goals.includes(goal);
                  return (
                    <button
                      key={goal}
                      type="button"
                      onClick={() => toggleGoal(goal)}
                      className={`flex min-h-[60px] items-center justify-between gap-4 rounded-2xl border px-5 py-4 text-left text-base font-medium transition-all active:scale-[0.98] ${
                        selected
                          ? 'border-[#C6FF00] bg-[#C6FF00]/12 text-[#F4F7FB]'
                          : 'border-white/10 bg-[#0D131D] text-[#CBD5E1] hover:border-white/25'
                      }`}
                    >
                      <span>{goal}</span>
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                          selected ? 'bg-[#C6FF00] text-[#06090F]' : 'border border-white/20'
                        }`}
                      >
                        {selected && <Check className="h-4 w-4 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <h1 className="font-display text-5xl font-bold leading-tight tracking-tight sm:text-6xl">
                Choose your morning habits
              </h1>
              <p className="mt-4 text-base text-[#8FA0B8]">
                Pick one or more habits. Each alarm ties to a habit you start before it stops.
              </p>
              <div className="mt-8 grid gap-4 sm:grid-cols-2">
                {HABIT_ORDER.map((habitId) => {
                  const habit = HABIT_CATALOG[habitId];
                  const selected = selectedHabits.includes(habitId);
                  return (
                    <button
                      key={habitId}
                      type="button"
                      onClick={() => toggleHabit(habitId)}
                      className={`group relative flex h-44 flex-col justify-end overflow-hidden rounded-3xl border p-5 text-left transition-all active:scale-[0.98] ${
                        selected
                          ? 'border-[#C6FF00] ring-1 ring-[#C6FF00]/40'
                          : 'border-white/10 hover:border-white/25'
                      }`}
                    >
                      <HabitImage
                        habit={habitId}
                        className="absolute inset-0 h-full w-full transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#06090F] via-[#06090F]/70 to-black/20" />

                      <div className="relative z-10 flex w-full items-end justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2 text-[#F4F7FB]">
                            <HabitIcon habit={habitId} className="h-5 w-5" />
                            <span className="font-display text-3xl font-bold tracking-tight">
                              {habit.label}
                            </span>
                          </div>
                          <p className="mt-1 text-sm text-[#CBD5E1]">{habit.shortAction}</p>
                        </div>
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                            selected
                              ? 'bg-[#C6FF00] text-[#06090F]'
                              : 'border border-white/30 bg-black/40'
                          }`}
                        >
                          {selected && <Check className="h-4 w-4 stroke-[3]" />}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="mt-5 text-sm font-medium text-[#FF6B52]">
              {error}
            </p>
          )}
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-6 pb-8 pb-safe">
        {step > 1 ? (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setStep((s) => (s === 3 ? 2 : 1));
            }}
            className="inline-flex min-h-[56px] items-center gap-2 rounded-2xl border border-white/15 bg-[#0D131D] px-6 text-base font-medium text-[#F4F7FB] hover:border-white/30"
          >
            <ArrowLeft className="h-5 w-5" />
            Back
          </button>
        ) : (
          <div />
        )}

        <button
          type="button"
          disabled={isSaving}
          onClick={() => {
            void handleNext();
          }}
          className="volt-glow inline-flex min-h-[56px] min-w-[180px] items-center justify-center gap-2.5 rounded-2xl bg-[#C6FF00] px-8 text-base font-bold text-[#06090F] transition-transform active:scale-[0.98] disabled:opacity-60"
        >
          <span>{step === 3 ? (isSaving ? 'Saving...' : 'Enter RiseUp') : 'Continue'}</span>
          <ArrowRight className="h-5 w-5" />
        </button>
      </footer>
    </div>
  );
};
