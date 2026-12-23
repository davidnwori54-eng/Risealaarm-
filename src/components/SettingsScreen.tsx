import React, { useState } from 'react';
import {
  Check,
  Edit3,
  ListChecks,
  LogOut,
  Plus,
  Smartphone,
  Volume2,
} from 'lucide-react';
import type { CustomHabitInput } from '../lib/firestoreService';
import { isNativeAndroid } from '../lib/runtimeConfig';
import type {
  AlarmTone,
  AwakeBehavior,
  CustomHabitRecord,
  UserProfile,
  UserSettings,
} from '../types/riseup';
import { AndroidPermissionsCard } from './AndroidPermissionsCard';
import { CustomHabitModal } from './CustomHabitModal';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsScreenProps {
  profile: UserProfile;
  settings: UserSettings;
  customHabits: CustomHabitRecord[];
  onSaveSettings: (next: {
    awakeBehavior: AwakeBehavior;
    alarmVolume: number;
    vibrateEnabled: boolean;
  }) => Promise<void>;
  onPreviewVolume: (tone: AlarmTone, volume: number) => Promise<void>;
  onCreateHabit: (input: CustomHabitInput) => Promise<CustomHabitRecord>;
  onUpdateHabit: (habitId: string, input: CustomHabitInput) => Promise<void>;
  onDeleteHabit: (habitId: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  profile,
  settings,
  customHabits,
  onSaveSettings,
  onPreviewVolume,
  onCreateHabit,
  onUpdateHabit,
  onDeleteHabit,
  onSignOut,
}) => {
  const [habitModalOpen, setHabitModalOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<CustomHabitRecord | null>(null);
  const [localVolume, setLocalVolume] = useState<number | null>(null);
  const [savingMsg, setSavingMsg] = useState<string | null>(null);

  const displayedVolume = localVolume ?? settings.alarmVolume;

  const commitSettings = async (patch: Partial<{
    awakeBehavior: AwakeBehavior;
    alarmVolume: number;
    vibrateEnabled: boolean;
  }>) => {
    setSavingMsg(null);
    await onSaveSettings({
      awakeBehavior: patch.awakeBehavior ?? settings.awakeBehavior,
      alarmVolume: patch.alarmVolume ?? settings.alarmVolume,
      vibrateEnabled: patch.vibrateEnabled ?? settings.vibrateEnabled,
    });
    setSavingMsg('Saved for your next alarm');
    window.setTimeout(() => setSavingMsg(null), 2200);
  };

  return (
    <div className="space-y-8 animate-fade-up">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#8FA0B8]">Preferences</p>
          <h1 className="mt-1 font-display text-4xl font-bold tracking-tight text-[#F4F7FB] sm:text-5xl">
            Settings
          </h1>
        </div>
        {savingMsg && (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[#C6FF00]">
            <Check className="h-4 w-4" />
            {savingMsg}
          </span>
        )}
      </div>

      {isNativeAndroid() && <AndroidPermissionsCard />}

      {/* When I tap I'm awake */}
      <section className="space-y-4 rounded-3xl border border-white/10 bg-[#0D131D] p-6 sm:p-8">
        <div>
          <h2 className="font-display text-3xl font-bold tracking-tight text-[#F4F7FB]">
            When I tap &ldquo;I&rsquo;m awake&rdquo;
          </h2>
          <p className="mt-1.5 text-sm text-[#8FA0B8]">
            Changes apply from your next alarm. The 10-second hold emergency stop stays available in both options.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              void commitSettings({ awakeBehavior: 'keep_ringing' });
            }}
            aria-pressed={settings.awakeBehavior === 'keep_ringing'}
            className={`flex flex-col items-start gap-2 rounded-2xl border p-5 text-left transition-all active:scale-[0.99] ${
              settings.awakeBehavior === 'keep_ringing'
                ? 'border-[#C6FF00] bg-[#C6FF00]/10'
                : 'border-white/10 bg-[#06090F] hover:border-white/25'
            }`}
          >
            <div className="flex w-full items-center justify-between gap-3">
              <span className="text-base font-bold text-[#F4F7FB]">
                Keep ringing until I finish
              </span>
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                  settings.awakeBehavior === 'keep_ringing'
                    ? 'bg-[#C6FF00] text-[#06090F]'
                    : 'border border-white/25'
                }`}
              >
                {settings.awakeBehavior === 'keep_ringing' && (
                  <Check className="h-4 w-4 stroke-[3]" />
                )}
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[#8FA0B8]">
              The alarm keeps looping loudly until your habit check-in is complete. Default and hardest to sleep through.
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              void commitSettings({ awakeBehavior: 'stop_on_awake' });
            }}
            aria-pressed={settings.awakeBehavior === 'stop_on_awake'}
            className={`flex flex-col items-start gap-2 rounded-2xl border p-5 text-left transition-all active:scale-[0.99] ${
              settings.awakeBehavior === 'stop_on_awake'
                ? 'border-[#C6FF00] bg-[#C6FF00]/10'
                : 'border-white/10 bg-[#06090F] hover:border-white/25'
            }`}
          >
            <div className="flex w-full items-center justify-between gap-3">
              <span className="text-base font-bold text-[#F4F7FB]">
                Stop the alarm right away
              </span>
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                  settings.awakeBehavior === 'stop_on_awake'
                    ? 'bg-[#C6FF00] text-[#06090F]'
                    : 'border border-white/25'
                }`}
              >
                {settings.awakeBehavior === 'stop_on_awake' && (
                  <Check className="h-4 w-4 stroke-[3]" />
                )}
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[#8FA0B8]">
              Silences the alarm as soon as you tap I&rsquo;m awake, then shows your habit steps to finish and keep your streak.
            </p>
          </button>
        </div>
      </section>

      {/* Audio volume & vibration */}
      <section className="space-y-6 rounded-3xl border border-white/10 bg-[#0D131D] p-6 sm:p-8">
        <div>
          <h2 className="font-display text-3xl font-bold tracking-tight text-[#F4F7FB]">
            Alarm Volume & Vibration
          </h2>
          <p className="mt-1.5 text-sm text-[#8FA0B8]">
            Alarms loop at maximum app output (100%) by default. Make sure your phone volume is also turned up.
          </p>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <label
              htmlFor="settings-volume"
              className="inline-flex items-center gap-2 text-sm font-medium text-[#CBD5E1]"
            >
              <Volume2 className="h-4 w-4 text-[#C6FF00]" />
              Default alarm volume
            </label>
            <span className="font-mono text-base font-semibold tabular-nums text-[#C6FF00]">
              {displayedVolume}%
            </span>
          </div>
          <input
            id="settings-volume"
            type="range"
            min={10}
            max={100}
            step={5}
            value={displayedVolume}
            onChange={(e) => setLocalVolume(Number(e.target.value))}
            onPointerUp={() => {
              if (localVolume !== null) {
                const v = localVolume;
                setLocalVolume(null);
                void commitSettings({ alarmVolume: v });
              }
            }}
            onKeyUp={() => {
              if (localVolume !== null) {
                const v = localVolume;
                setLocalVolume(null);
                void commitSettings({ alarmVolume: v });
              }
            }}
            className="h-3 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-[#C6FF00]"
          />
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-[#8FA0B8]">
              10% quiet · 100% maximum loudness
            </span>
            <button
              type="button"
              onClick={() => {
                void onPreviewVolume('baby_cry', displayedVolume);
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white/8 px-4 text-xs font-semibold text-[#F4F7FB] hover:bg-white/15"
            >
              <Volume2 className="h-4 w-4 text-[#C6FF00]" />
              Test Loudness (Crying Baby)
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-5">
          <div className="flex items-center gap-3">
            <Smartphone className="h-5 w-5 text-[#C6FF00]" />
            <div>
              <p className="text-sm font-semibold text-[#F4F7FB]">Vibrate while ringing</p>
              <p className="text-xs text-[#8FA0B8]">
                Active on phones and browsers that support vibration
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.vibrateEnabled}
            aria-label="Toggle vibration while ringing"
            onClick={() => {
              void commitSettings({ vibrateEnabled: !settings.vibrateEnabled });
            }}
            className={`relative flex h-9 w-16 shrink-0 items-center rounded-full p-1 transition-colors ${
              settings.vibrateEnabled ? 'bg-[#C6FF00]' : 'bg-white/15'
            }`}
          >
            <span
              className={`h-7 w-7 rounded-full bg-[#06090F] transition-transform ${
                settings.vibrateEnabled ? 'translate-x-7' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </section>

      {/* Custom ("Other") Habits */}
      <section className="space-y-4 rounded-3xl border border-white/10 bg-[#0D131D] p-6 sm:p-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-3xl font-bold tracking-tight text-[#F4F7FB]">
              Your Custom Habits (&ldquo;Other&rdquo;)
            </h2>
            <p className="mt-1 text-sm text-[#8FA0B8]">
              Create any morning habit with Google Search-grounded starter steps. Pick them when setting alarms.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingHabit(null);
              setHabitModalOpen(true);
            }}
            className="volt-glow inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#C6FF00] px-5 text-sm font-bold text-[#06090F] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Add Habit
          </button>
        </div>

        {customHabits.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/15 bg-[#06090F]/50 px-5 py-8 text-center">
            <ListChecks className="mx-auto h-7 w-7 text-[#5B6B82]" />
            <p className="mt-2.5 text-sm font-medium text-[#CBD5E1]">
              No custom habits yet
            </p>
            <p className="mt-1 text-xs text-[#8FA0B8]">
              Add habits like Journaling, Stretching, Hydrating, or Meditation and RiseUp will fetch safe starter steps.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#06090F]">
            {customHabits.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold text-[#F4F7FB]">
                    {item.name}
                  </p>
                  <p className="mt-0.5 text-xs text-[#8FA0B8]">
                    {item.steps.length > 0
                      ? `${item.steps.length} step${item.steps.length === 1 ? '' : 's'} saved`
                      : 'No steps added yet'}
                    {item.sources.length > 0
                      ? ` · ${item.sources.length} source${item.sources.length === 1 ? '' : 's'}`
                      : item.steps.length > 0 && item.stepsSource === 'gemini'
                      ? ' · AI suggestions, not from web search'
                      : ''}
                    {' · Timer & taps'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingHabit(item);
                    setHabitModalOpen(true);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/8 px-4 text-xs font-semibold text-[#F4F7FB] hover:bg-white/15 shrink-0"
                >
                  <Edit3 className="h-3.5 w-3.5 text-[#C6FF00]" />
                  Edit
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Account & Install */}
      <section className="flex flex-col gap-4 rounded-3xl border border-white/10 bg-[#0D131D] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-base font-semibold text-[#F4F7FB] truncate">
            {profile.displayName}
          </p>
          <p className="text-sm text-[#8FA0B8] truncate">{profile.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => {
              void onSignOut();
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-medium text-[#CBD5E1] hover:border-[#FF4D2E]/50 hover:text-[#FF6B52]"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </section>

      {habitModalOpen && (
        <CustomHabitModal
          key={editingHabit?.id ?? 'new-habit'}
          initial={editingHabit}
          onClose={() => {
            setHabitModalOpen(false);
            setEditingHabit(null);
          }}
          onSave={async (input, existingId) => {
            if (existingId) {
              await onUpdateHabit(existingId, input);
            } else {
              return onCreateHabit(input);
            }
          }}
          onDelete={onDeleteHabit}
        />
      )}
    </div>
  );
};
