import React, { useEffect, useMemo, useState } from 'react';
import { BellRing, Clock, Flame, Plus, Volume2 } from 'lucide-react';
import {
  formatCountdown,
  formatDaysLabel,
  formatTimeParts12h,
  getNextAlarmOccurrence,
} from '../alarm';
import { HABIT_CATALOG } from '../lib/habits';
import type {
  AlarmRecord,
  CustomHabitRecord,
  UserProfile,
  UserStats,
} from '../types/riseup';
import { HabitIcon, HabitImage } from './HabitImage';
import { PWAInstallButton } from './PWAInstallButton';

interface HomeScreenProps {
  profile: UserProfile;
  stats: UserStats | null;
  alarms: AlarmRecord[];
  customHabits: CustomHabitRecord[];
  audioUnlocked: boolean;
  onUnlockAudio: () => Promise<void>;
  onToggleAlarm: (alarm: AlarmRecord) => Promise<void>;
  onOpenNewAlarm: () => void;
  onEditAlarm: (alarm: AlarmRecord) => void;
  onTestRing: (alarm?: AlarmRecord) => void;
}

function getAlarmHabitTitle(alarm: AlarmRecord, customHabits: CustomHabitRecord[]): string {
  if (alarm.habit === 'custom') {
    const matched = customHabits.find((h) => h.id === alarm.customHabitId);
    return matched?.name || alarm.customHabitName || 'Other';
  }
  return HABIT_CATALOG[alarm.habit].label;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  profile,
  stats,
  alarms,
  customHabits,
  audioUnlocked,
  onUnlockAudio,
  onToggleAlarm,
  onOpenNewAlarm,
  onEditAlarm,
  onTestRing,
}) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const nextOccurrence = useMemo(() => getNextAlarmOccurrence(alarms, now), [alarms, now]);
  const nextHabitTitle = nextOccurrence
    ? getAlarmHabitTitle(nextOccurrence.alarm, customHabits)
    : null;
  const nextTimeParts = nextOccurrence ? formatTimeParts12h(nextOccurrence.alarm.time) : null;

  const streak = stats?.streak ?? 0;
  const longestStreak = stats?.longestStreak ?? 0;
  const totalWins = stats?.totalWins ?? 0;
  const lastOutcome = stats?.lastOutcome ?? 'none';

  const greetingHour = now.getHours();
  const greeting =
    greetingHour < 12 ? 'Good morning' : greetingHour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="space-y-8 animate-fade-up">
      {/* Greeting header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#8FA0B8]">
            {greeting}, {profile.displayName}
          </p>
          <h1 className="mt-1 font-display text-4xl font-bold tracking-tight text-[#F4F7FB] sm:text-5xl">
            Ready for tomorrow
          </h1>
        </div>
        {!audioUnlocked && (
          <div className="flex flex-col items-start gap-1.5 sm:items-end">
            <button
              type="button"
              onClick={() => {
                void onUnlockAudio();
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#C6FF00]/35 bg-[#C6FF00]/10 px-4 text-sm font-medium text-[#C6FF00] transition-colors hover:bg-[#C6FF00]/15"
            >
              <Volume2 className="h-4 w-4 shrink-0" />
              Enable alarm sound
            </button>
            <p className="text-xs text-[#8FA0B8]">
              Browsers require one tap before alarms can play sound automatically.
            </p>
          </div>
        )}
      </div>

      {/* Main 2-column grid on desktop */}
      <div className="grid items-stretch gap-6 lg:grid-cols-12">
        {/* Dominant focal anchor: Next Alarm card */}
        <section className="relative flex min-h-[280px] flex-col justify-between overflow-hidden rounded-3xl border border-white/10 bg-[#0D131D] p-6 sm:p-8 lg:col-span-7">
          {nextOccurrence && nextHabitTitle ? (
            <>
              <HabitImage
                habit={nextOccurrence.alarm.habit}
                className="pointer-events-none absolute inset-0 h-full w-full opacity-35"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06090F] via-[#06090F]/80 to-[#06090F]/55"
              />

              <div className="relative z-10 flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-[#C6FF00]">
                    Next alarm · {formatCountdown(nextOccurrence.msUntil)}
                  </p>
                  <div className="mt-2 flex items-baseline gap-2.5">
                    <span className="tabular-clock text-[clamp(4.25rem,11vw,6.25rem)] font-bold leading-none text-[#F4F7FB]">
                      {nextTimeParts?.display}
                    </span>
                    <span className="font-display text-3xl font-semibold text-[#8FA0B8]">
                      {nextTimeParts?.period}
                    </span>
                  </div>
                </div>
              </div>

              <div className="relative z-10 mt-8 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-base font-semibold text-[#F4F7FB]">
                    <HabitIcon habit={nextOccurrence.alarm.habit} className="h-5 w-5 text-[#C6FF00]" />
                    <span>{nextHabitTitle}</span>
                    {nextOccurrence.alarm.label && (
                      <>
                        <span className="text-[#5B6B82]">·</span>
                        <span className="text-[#CBD5E1] font-normal">{nextOccurrence.alarm.label}</span>
                      </>
                    )}
                  </div>
                  <p className="text-sm text-[#8FA0B8]">
                    {formatDaysLabel(nextOccurrence.alarm.days)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onTestRing(nextOccurrence.alarm)}
                  className="inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-2xl bg-white/10 px-5 text-sm font-semibold text-[#F4F7FB] backdrop-blur-md transition-all hover:bg-white/15 active:scale-[0.98] whitespace-nowrap shrink-0"
                >
                  <BellRing className="h-4 w-4 text-[#C6FF00]" />
                  Test Ring Now
                </button>
              </div>
            </>
          ) : (
            <div className="relative z-10 flex h-full flex-col justify-between">
              <div>
                <p className="text-sm font-medium text-[#8FA0B8]">No alarm armed</p>
                <h2 className="mt-2 font-display text-5xl font-bold leading-tight text-[#F4F7FB]">
                  Set your first morning alarm
                </h2>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-[#8FA0B8]">
                  Pick a time, choose your days, and pair it with reading, prayer, singing, exercise, or your own habit.
                </p>
              </div>
              <div className="mt-8 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={onOpenNewAlarm}
                  className="volt-glow inline-flex min-h-[56px] items-center justify-center gap-2.5 rounded-2xl bg-[#C6FF00] px-7 text-base font-bold text-[#06090F] transition-transform active:scale-[0.98]"
                >
                  <Plus className="h-5 w-5" />
                  Set Alarm
                </button>
                <button
                  type="button"
                  onClick={() => onTestRing()}
                  className="inline-flex min-h-[56px] items-center justify-center gap-2.5 rounded-2xl border border-white/15 bg-white/5 px-6 text-base font-medium text-[#F4F7FB] transition-colors hover:bg-white/10"
                >
                  <BellRing className="h-5 w-5 text-[#C6FF00]" />
                  Try Ringing Screen
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Streak focal card */}
        <section className="flex flex-col justify-between rounded-3xl border border-white/10 bg-[#0D131D] p-6 sm:p-8 lg:col-span-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm font-medium text-[#8FA0B8]">Current streak</p>
              <div className="mt-2 flex items-baseline gap-2.5">
                <span className="tabular-clock text-[clamp(4.5rem,12vw,6.25rem)] font-bold leading-none text-[#C6FF00]">
                  {streak}
                </span>
                <span className="font-display text-2xl font-semibold text-[#8FA0B8]">
                  {streak === 1 ? 'day' : 'days'}
                </span>
              </div>
            </div>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#C6FF00]/12 text-[#C6FF00]">
              <Flame className="h-6 w-6" />
            </div>
          </div>

          <div className="mt-8 grid grid-cols-3 gap-4 border-t border-white/10 pt-5">
            <div>
              <p className="font-display text-3xl font-bold tabular-nums text-[#F4F7FB]">
                {longestStreak}
              </p>
              <p className="mt-0.5 text-xs text-[#8FA0B8]">Best streak</p>
            </div>
            <div>
              <p className="font-display text-3xl font-bold tabular-nums text-[#F4F7FB]">
                {totalWins}
              </p>
              <p className="mt-0.5 text-xs text-[#8FA0B8]">Wake-ups</p>
            </div>
            <div>
              <p className="font-display text-2xl font-bold text-[#F4F7FB]">
                {lastOutcome === 'success'
                  ? 'Won'
                  : lastOutcome === 'missed'
                  ? 'Missed'
                  : '—'}
              </p>
              <p className="mt-0.5 text-xs text-[#8FA0B8]">Last result</p>
            </div>
          </div>
        </section>
      </div>

      {/* Alarm list preview + open-app note */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-3xl font-bold tracking-tight text-[#F4F7FB]">
            Your Alarms
          </h2>
          <button
            type="button"
            onClick={onOpenNewAlarm}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white/8 px-4 text-sm font-semibold text-[#F4F7FB] transition-colors hover:bg-white/15"
          >
            <Plus className="h-4 w-4 text-[#C6FF00]" />
            Add alarm
          </button>
        </div>

        {alarms.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-white/15 bg-[#0D131D]/60 px-6 py-10 text-center">
            <Clock className="mx-auto h-8 w-8 text-[#5B6B82]" />
            <p className="mt-3 text-base font-medium text-[#CBD5E1]">
              No alarms scheduled yet
            </p>
            <p className="mt-1 text-sm text-[#8FA0B8]">
              Keep RiseUp open on your phone or desktop to test your alarm ringing right on time.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/8 rounded-3xl border border-white/10 bg-[#0D131D]">
            {alarms.map((alarm) => {
              const parts = formatTimeParts12h(alarm.time);
              const habitTitle = getAlarmHabitTitle(alarm, customHabits);
              return (
                <div
                  key={alarm.id}
                  className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6"
                >
                  <button
                    type="button"
                    onClick={() => onEditAlarm(alarm)}
                    className="flex min-w-0 flex-1 items-center gap-4 text-left"
                  >
                    <div className="shrink-0">
                      <span
                        className={`tabular-clock text-4xl font-bold leading-none sm:text-5xl ${
                          alarm.enabled ? 'text-[#F4F7FB]' : 'text-[#5B6B82]'
                        }`}
                      >
                        {parts.display}
                      </span>
                      <span className="ml-1 font-display text-lg font-medium text-[#8FA0B8]">
                        {parts.period}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p
                        className={`truncate text-sm font-semibold ${
                          alarm.enabled ? 'text-[#F4F7FB]' : 'text-[#64748B]'
                        }`}
                      >
                        {habitTitle}
                        {alarm.label ? ` · ${alarm.label}` : ''}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[#8FA0B8]">
                        {formatDaysLabel(alarm.days)}
                      </p>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onTestRing(alarm)}
                      aria-label={`Test ring ${alarm.time} alarm`}
                      className="hidden min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-[#8FA0B8] hover:bg-white/8 hover:text-[#C6FF00] sm:inline-flex"
                    >
                      <BellRing className="h-4 w-4" />
                      Test
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={alarm.enabled}
                      aria-label={`Toggle ${alarm.time} alarm`}
                      onClick={() => {
                        void onToggleAlarm(alarm);
                      }}
                      className={`relative flex h-9 w-16 items-center rounded-full p-1 transition-colors ${
                        alarm.enabled ? 'bg-[#C6FF00]' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`h-7 w-7 rounded-full bg-[#06090F] transition-transform ${
                          alarm.enabled ? 'translate-x-7' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[#8FA0B8]">
            Alarms ring automatically while RiseUp stays open. Native background alarms arrive with the Capacitor mobile build.
          </p>
          <div className="sm:w-auto">
            <PWAInstallButton compact />
          </div>
        </div>
      </section>
    </div>
  );
};
