import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Flame,
  OctagonAlert,
  RefreshCw,
  Trophy,
  XCircle,
} from 'lucide-react';
import { findMissedDueDates, getLocalDateKey, timestampToMillis } from '../lib/partnerService';
import type {
  AlarmRecord,
  PartnerDayRecord,
  PartnerDayResult,
  UserStats,
  WakeLogRecord,
  WakeMethod,
} from '../types/riseup';

interface ProgressScreenProps {
  stats: UserStats | null;
  alarms: AlarmRecord[];
  wakeLogs: WakeLogRecord[];
  partnerDays: PartnerDayRecord[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

interface DaySummary {
  dateKey: string;
  dateObj: Date;
  status: PartnerDayResult | 'none';
  method?: WakeMethod;
  habitLabel?: string;
}

const METHOD_LABELS: Record<WakeMethod, string> = {
  read_photo: 'Page photo check',
  exercise_motion: 'Motion sensor count',
  sing_mic: 'Sustained voice check',
  pray_timer: 'Timer & random taps',
  fallback_timer: 'Timer & random taps',
  quick_checkin: 'Check-in completed',
  emergency_stop: 'Emergency stop (10s hold)',
};

const HABIT_LABELS: Record<string, string> = {
  read: 'Read',
  pray: 'Pray',
  sing: 'Sing',
  exercise: 'Exercise',
  custom: 'Custom habit',
};

function buildLast30Days(
  alarms: AlarmRecord[],
  wakeLogs: WakeLogRecord[],
  partnerDays: PartnerDayRecord[]
): DaySummary[] {
  const dayMap = new Map<string, { status: PartnerDayResult; method?: WakeMethod; habitLabel?: string; ts: number }>();

  // 1) Seed from partner days (includes reconciled 60-minute 'missed' days)
  for (const pd of partnerDays) {
    dayMap.set(pd.date, {
      status: pd.result,
      ts: timestampToMillis(pd.updatedAt) ?? 0,
    });
  }

  // 2) Overlay wake logs (more detailed — includes exact verification method)
  const sortedLogs = [...wakeLogs].sort(
    (a, b) => (timestampToMillis(a.createdAt) ?? 0) - (timestampToMillis(b.createdAt) ?? 0)
  );
  for (const log of sortedLogs) {
    const ms = timestampToMillis(log.createdAt);
    if (ms === null) continue;
    const dateKey = getLocalDateKey(new Date(ms));
    const logStatus: PartnerDayResult =
      log.outcome === 'success'
        ? 'success'
        : log.method === 'emergency_stop'
        ? 'emergency_stop'
        : 'missed';
    const habitLabel =
      log.habit === 'custom' && log.customHabitName
        ? log.customHabitName
        : HABIT_LABELS[log.habit] ?? 'Morning habit';
    dayMap.set(dateKey, {
      status: logStatus,
      method: log.method,
      habitLabel,
      ts: ms,
    });
  }

  // 3) Check live 60-minute missed alarms for users even without an Accountability Partner
  const existingAsRecords: PartnerDayRecord[] = Array.from(dayMap.entries()).map(([date, val]) => ({
    ownerId: 'self',
    date,
    result: val.status,
  }));
  const liveMissed = findMissedDueDates(alarms, existingAsRecords, Date.now());
  for (const dateKey of liveMissed) {
    if (!dayMap.has(dateKey)) {
      dayMap.set(dateKey, { status: 'missed', ts: 0 });
    }
  }

  // 4) Build exact 30-day window ending today (oldest -> newest for heatmap)
  const today = new Date();
  const list: DaySummary[] = [];
  for (let offset = 29; offset >= 0; offset -= 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const dateKey = getLocalDateKey(d);
    const entry = dayMap.get(dateKey);
    list.push({
      dateKey,
      dateObj: d,
      status: entry?.status ?? 'none',
      method: entry?.method,
      habitLabel: entry?.habitLabel,
    });
  }
  return list;
}

function formatReadableDate(dateKey: string, dateObj: Date): string {
  const todayKey = getLocalDateKey();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (dateKey === todayKey) return 'Today';
  if (dateKey === getLocalDateKey(yesterday)) return 'Yesterday';
  return dateObj.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function StatusBadge({ status }: { status: PartnerDayResult }) {
  if (status === 'success') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C6FF00]">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        Success
      </span>
    );
  }
  if (status === 'emergency_stop') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FBBF24]">
        <OctagonAlert className="h-4 w-4 shrink-0" />
        Emergency stop
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FF4D6D]">
      <XCircle className="h-4 w-4 shrink-0" />
      Missed
    </span>
  );
}

export const ProgressScreen: React.FC<ProgressScreenProps> = ({
  stats,
  alarms,
  wakeLogs,
  partnerDays,
  loading,
  onRefresh,
}) => {
  const [filter, setFilter] = useState<'all' | PartnerDayResult>('all');
  const [selectedKey, setSelectedKey] = useState<string>(() => getLocalDateKey());

  const days = useMemo(
    () => buildLast30Days(alarms, wakeLogs, partnerDays),
    [alarms, wakeLogs, partnerDays]
  );

  const counts = useMemo(() => {
    let success = 0;
    let emergencyStop = 0;
    let missed = 0;
    for (const d of days) {
      if (d.status === 'success') success += 1;
      else if (d.status === 'emergency_stop') emergencyStop += 1;
      else if (d.status === 'missed') missed += 1;
    }
    return { success, emergencyStop, missed };
  }, [days]);

  const selectedDay = useMemo(
    () => days.find((d) => d.dateKey === selectedKey) ?? days[days.length - 1],
    [days, selectedKey]
  );

  const historyList = useMemo(() => {
    const recorded = [...days].reverse().filter((d) => d.status !== 'none');
    if (filter === 'all') return recorded;
    return recorded.filter((d) => d.status === filter);
  }, [days, filter]);

  const currentStreak = stats?.streak ?? 0;
  const bestStreak = stats?.longestStreak ?? 0;

  return (
    <div className="space-y-8 animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#F4F7FB]">
            Progress
          </h1>
          <p className="mt-1.5 text-sm text-[#8FA0B8]">
            Your last 30 days of wake-ups, emergency stops, and missed alarms.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void onRefresh();
          }}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/12 bg-white/5 px-4 text-sm font-medium text-[#F4F7FB] transition-colors hover:bg-white/10"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Hero Streaks */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-3xl border border-[#C6FF00]/25 bg-[#0E1420] p-6">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#C6FF00]">
            <Flame className="h-4 w-4" />
            Current Streak
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="tabular-clock text-6xl font-bold text-[#F4F7FB]">{currentStreak}</span>
            <span className="text-base text-[#8FA0B8]">
              {currentStreak === 1 ? 'day' : 'days'}
            </span>
          </div>
        </div>

        <div className="rounded-3xl border border-white/10 bg-[#0E1420] p-6">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#8FA0B8]">
            <Trophy className="h-4 w-4 text-[#FBBF24]" />
            Best Streak
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="tabular-clock text-6xl font-bold text-[#F4F7FB]">{bestStreak}</span>
            <span className="text-base text-[#8FA0B8]">{bestStreak === 1 ? 'day' : 'days'}</span>
          </div>
        </div>
      </section>

      {/* 30-day counts */}
      <section className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-[#C6FF00]/20 bg-[#0E1420] p-4 text-center">
          <p className="tabular-clock text-3xl font-bold text-[#C6FF00]">{counts.success}</p>
          <p className="mt-1 text-xs font-medium text-[#CBD5E1]">Success</p>
        </div>
        <div className="rounded-2xl border border-[#FBBF24]/25 bg-[#0E1420] p-4 text-center">
          <p className="tabular-clock text-3xl font-bold text-[#FBBF24]">{counts.emergencyStop}</p>
          <p className="mt-1 text-xs font-medium text-[#CBD5E1]">Emergency stop</p>
        </div>
        <div className="rounded-2xl border border-[#FF4D6D]/25 bg-[#0E1420] p-4 text-center">
          <p className="tabular-clock text-3xl font-bold text-[#FF4D6D]">{counts.missed}</p>
          <p className="mt-1 text-xs font-medium text-[#CBD5E1]">Missed</p>
        </div>
      </section>

      {/* 30-Day Heatmap Grid */}
      <section className="rounded-3xl border border-white/10 bg-[#0E1420] p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold text-[#F4F7FB]">30-Day History</h2>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#8FA0B8]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#C6FF00]" />
              Success
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#FBBF24]" />
              Emergency stop
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#FF4D6D]" />
              Missed
            </span>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-6 gap-2 sm:grid-cols-10">
          {days.map((day) => {
            const isSelected = day.dateKey === selectedDay?.dateKey;
            const tileClass =
              day.status === 'success'
                ? 'bg-[#C6FF00] text-[#06090F] border-[#C6FF00]'
                : day.status === 'emergency_stop'
                ? 'bg-[#FBBF24] text-[#06090F] border-[#FBBF24]'
                : day.status === 'missed'
                ? 'bg-[#FF4D6D] text-[#06090F] border-[#FF4D6D]'
                : 'bg-[#06090F]/70 text-[#8FA0B8] border-white/10 hover:border-white/25';

            return (
              <button
                key={day.dateKey}
                type="button"
                onClick={() => setSelectedKey(day.dateKey)}
                aria-label={`${formatReadableDate(day.dateKey, day.dateObj)}: ${
                  day.status === 'none' ? 'No record' : day.status.replace('_', ' ')
                }`}
                className={`flex h-11 flex-col items-center justify-center rounded-xl border text-xs font-bold transition-transform active:scale-95 ${tileClass} ${
                  isSelected ? 'ring-2 ring-[#F4F7FB] ring-offset-2 ring-offset-[#0E1420]' : ''
                }`}
              >
                <span>{day.dateObj.getDate()}</span>
              </button>
            );
          })}
        </div>

        {selectedDay && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#06090F]/70 px-4 py-3.5 text-sm">
            <div>
              <p className="font-semibold text-[#F4F7FB]">
                {formatReadableDate(selectedDay.dateKey, selectedDay.dateObj)}
                <span className="ml-2 font-mono text-xs font-normal text-[#8FA0B8]">
                  {selectedDay.dateKey}
                </span>
              </p>
              <p className="mt-0.5 text-xs text-[#8FA0B8]">
                {selectedDay.status === 'none'
                  ? 'No alarm result recorded on this day.'
                  : `${selectedDay.habitLabel ? `${selectedDay.habitLabel} · ` : ''}${
                      selectedDay.method
                        ? METHOD_LABELS[selectedDay.method]
                        : selectedDay.status === 'missed'
                        ? 'No result within 60 minutes of alarm'
                        : 'Recorded wake-up result'
                    }`}
              </p>
            </div>
            {selectedDay.status !== 'none' ? (
              <StatusBadge status={selectedDay.status} />
            ) : (
              <span className="text-xs font-medium text-[#8FA0B8]">No record</span>
            )}
          </div>
        )}
      </section>

      {/* Filterable chronological list */}
      <section className="rounded-3xl border border-white/10 bg-[#0E1420] p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold text-[#F4F7FB]">Daily Log</h2>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['all', 'All'],
                ['success', 'Success'],
                ['emergency_stop', 'Emergency stop'],
                ['missed', 'Missed'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`min-h-[38px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
                  filter === key
                    ? 'border-[#C6FF00] bg-[#C6FF00] text-[#06090F]'
                    : 'border-white/12 bg-white/5 text-[#CBD5E1] hover:bg-white/10'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {historyList.length === 0 ? (
          <div className="mt-5 rounded-2xl border border-dashed border-white/12 bg-[#06090F]/40 p-6 text-center text-sm text-[#8FA0B8]">
            {filter === 'all'
              ? 'No wake-up results recorded in the last 30 days yet.'
              : `No "${filter.replace('_', ' ')}" days in the last 30 days.`}
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#06090F]/60">
            {historyList.map((day) => (
              <li
                key={day.dateKey}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#F4F7FB]">
                    {formatReadableDate(day.dateKey, day.dateObj)}
                  </p>
                  <p className="text-xs text-[#8FA0B8]">
                    {day.habitLabel ? `${day.habitLabel} · ` : ''}
                    {day.method
                      ? METHOD_LABELS[day.method]
                      : day.status === 'missed'
                      ? 'Missed (60+ min past due)'
                      : 'Recorded result'}
                  </p>
                </div>
                {day.status !== 'none' && <StatusBadge status={day.status} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
