import { DAY_LABELS } from '../lib/habits';
import type { AlarmRecord } from '../types/riseup';
import type { AlarmNextOccurrence } from './types';

export function formatTimeParts12h(time24: string): { display: string; period: 'AM' | 'PM' } {
  const [hStr = '07', mStr = '00'] = time24.split(':');
  const h = Number.parseInt(hStr, 10);
  const m = Number.parseInt(mStr, 10);
  const period: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return {
    display: `${h12}:${String(m).padStart(2, '0')}`,
    period,
  };
}

export function formatDaysLabel(days: number[]): string {
  if (days.length === 0) return 'Once';
  if (days.length === 7) return 'Every day';
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 5 && sorted.every((d, i) => d === i + 1)) return 'Weekdays';
  if (sorted.length === 2 && sorted[0] === 0 && sorted[1] === 6) return 'Weekends';
  return sorted.map((d) => DAY_LABELS[d]).join(', ');
}

export function getNextAlarmOccurrence(
  alarms: AlarmRecord[],
  now: Date = new Date()
): AlarmNextOccurrence | null {
  const enabledAlarms = alarms.filter((a) => a.enabled);
  if (enabledAlarms.length === 0) return null;

  let best: AlarmNextOccurrence | null = null;

  for (const alarm of enabledAlarms) {
    const [hourStr = '7', minuteStr = '0'] = alarm.time.split(':');
    const hour = Number.parseInt(hourStr, 10);
    const minute = Number.parseInt(minuteStr, 10);

    for (let offset = 0; offset <= 7; offset++) {
      const candidate = new Date(now);
      candidate.setHours(hour, minute, 0, 0);
      candidate.setDate(candidate.getDate() + offset);

      if (candidate.getTime() <= now.getTime()) continue;

      if (alarm.days.length === 0 || alarm.days.includes(candidate.getDay())) {
        const msUntil = candidate.getTime() - now.getTime();
        if (!best || msUntil < best.msUntil) {
          best = { alarm, date: candidate, msUntil };
        }
        break;
      }
    }
  }

  return best;
}

export function formatCountdown(msUntil: number): string {
  const totalMinutes = Math.max(0, Math.ceil(msUntil / 60000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) return `In ${days}d ${hours}h`;
  if (hours > 0 && minutes > 0) return `In ${hours}h ${minutes}m`;
  if (hours > 0) return `In ${hours}h`;
  if (minutes <= 1) return 'In less than a minute';
  return `In ${minutes}m`;
}

export function getMinuteKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export function shouldAlarmFireNow(alarm: AlarmRecord, now: Date): boolean {
  if (!alarm.enabled) return false;
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  if (alarm.time !== `${hh}:${mm}`) return false;
  if (alarm.days.length === 0) return true;
  return alarm.days.includes(now.getDay());
}
