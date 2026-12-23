import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BellRing, Check, ListChecks, Plus, Trash2, Volume2, X } from 'lucide-react';
import { formatDaysLabel, formatTimeParts12h } from '../alarm';
import {
  DAY_SHORT,
  HABIT_CATALOG,
  HABIT_ORDER,
  TONE_OPTIONS,
} from '../lib/habits';
import type { AlarmInput, CustomHabitInput } from '../lib/firestoreService';
import type {
  AlarmRecord,
  AlarmTone,
  BuiltInHabitId,
  CustomHabitRecord,
  HabitId,
} from '../types/riseup';
import { CustomHabitModal } from './CustomHabitModal';
import { HabitIcon, HabitImage } from './HabitImage';

interface SetAlarmScreenProps {
  alarms: AlarmRecord[];
  customHabits: CustomHabitRecord[];
  defaultHabit: BuiltInHabitId;
  defaultVolume: number;
  editingAlarm: AlarmRecord | null;
  editorOpen: boolean;
  onOpenCreate: () => void;
  onOpenEdit: (alarm: AlarmRecord) => void;
  onCloseEditor: () => void;
  onSaveAlarm: (input: AlarmInput, alarmId?: string) => Promise<void>;
  onDeleteAlarm: (alarmId: string) => Promise<void>;
  onToggleAlarm: (alarm: AlarmRecord) => Promise<void>;
  onPreviewTone: (tone: AlarmTone, volume: number) => Promise<void>;
  onTestRing: (alarm: AlarmRecord) => void;
  onCreateCustomHabit: (input: CustomHabitInput) => Promise<CustomHabitRecord>;
  onUpdateCustomHabit: (habitId: string, input: CustomHabitInput) => Promise<void>;
  onDeleteCustomHabit: (habitId: string) => Promise<void>;
}

const TIME_PRESETS = ['05:00', '05:30', '06:00', '06:30', '07:00'];

function getHabitDisplay(alarm: AlarmRecord, customHabits: CustomHabitRecord[]): string {
  if (alarm.habit === 'custom') {
    const match = customHabits.find((h) => h.id === alarm.customHabitId);
    return match?.name || alarm.customHabitName || 'Other';
  }
  return HABIT_CATALOG[alarm.habit].label;
}

export const SetAlarmScreen: React.FC<SetAlarmScreenProps> = ({
  alarms,
  customHabits,
  defaultHabit,
  defaultVolume,
  editingAlarm,
  editorOpen,
  onOpenCreate,
  onOpenEdit,
  onCloseEditor,
  onSaveAlarm,
  onDeleteAlarm,
  onToggleAlarm,
  onPreviewTone,
  onTestRing,
  onCreateCustomHabit,
  onUpdateCustomHabit,
  onDeleteCustomHabit,
}) => {
  return (
    <div className="space-y-8 animate-fade-up">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#8FA0B8]">Schedule</p>
          <h1 className="mt-1 font-display text-4xl font-bold tracking-tight text-[#F4F7FB] sm:text-5xl">
            Alarms
          </h1>
        </div>
        <button
          type="button"
          onClick={onOpenCreate}
          className="volt-glow inline-flex min-h-[54px] items-center justify-center gap-2.5 rounded-2xl bg-[#C6FF00] px-6 text-base font-bold text-[#06090F] transition-transform active:scale-[0.98]"
        >
          <Plus className="h-5 w-5" />
          New Alarm
        </button>
      </div>

      {alarms.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-white/15 bg-[#0D131D]/70 px-6 py-14 text-center">
          <h2 className="font-display text-3xl font-bold text-[#F4F7FB]">No alarms yet</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm text-[#8FA0B8]">
            Create your first morning alarm and assign a built-in or custom habit to start right away.
          </p>
          <button
            type="button"
            onClick={onOpenCreate}
            className="mt-6 inline-flex min-h-[52px] items-center gap-2 rounded-2xl bg-[#C6FF00] px-6 text-sm font-bold text-[#06090F]"
          >
            <Plus className="h-4 w-4" />
            Create alarm
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {alarms.map((alarm) => {
            const parts = formatTimeParts12h(alarm.time);
            const habitTitle = getHabitDisplay(alarm, customHabits);
            const toneMeta = TONE_OPTIONS.find((t) => t.id === alarm.tone);
            return (
              <article
                key={alarm.id}
                className={`flex flex-col justify-between rounded-3xl border p-6 transition-colors ${
                  alarm.enabled
                    ? 'border-white/12 bg-[#0D131D]'
                    : 'border-white/8 bg-[#0D131D]/60'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => onOpenEdit(alarm)}
                    className="text-left"
                  >
                    <div className="flex items-baseline gap-1.5">
                      <span
                        className={`tabular-clock text-6xl font-bold leading-none ${
                          alarm.enabled ? 'text-[#F4F7FB]' : 'text-[#5B6B82]'
                        }`}
                      >
                        {parts.display}
                      </span>
                      <span className="font-display text-2xl font-medium text-[#8FA0B8]">
                        {parts.period}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-[#8FA0B8]">
                      {formatDaysLabel(alarm.days)} · {toneMeta?.label ?? alarm.tone} · {alarm.volume ?? defaultVolume}%
                    </p>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={alarm.enabled}
                    aria-label={`Toggle ${alarm.time} alarm`}
                    onClick={() => {
                      void onToggleAlarm(alarm);
                    }}
                    className={`relative flex h-9 w-16 shrink-0 items-center rounded-full p-1 transition-colors ${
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

                <div className="mt-6 flex items-center justify-between gap-3 border-t border-white/8 pt-4">
                  <button
                    type="button"
                    onClick={() => onOpenEdit(alarm)}
                    className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[#F4F7FB] hover:text-[#C6FF00]"
                  >
                    <HabitIcon habit={alarm.habit} className="h-4 w-4 shrink-0 text-[#C6FF00]" />
                    <span className="truncate">
                      {habitTitle}
                      {alarm.label ? ` · ${alarm.label}` : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onTestRing(alarm)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/8 px-3.5 text-xs font-semibold text-[#F4F7FB] hover:bg-white/15 whitespace-nowrap shrink-0"
                  >
                    <BellRing className="h-3.5 w-3.5 text-[#C6FF00]" />
                    Test Ring
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editorOpen && (
        <AlarmEditorModal
          key={editingAlarm?.id ?? 'new'}
          initial={editingAlarm}
          customHabits={customHabits}
          defaultHabit={defaultHabit}
          defaultVolume={defaultVolume}
          onClose={onCloseEditor}
          onSave={onSaveAlarm}
          onDelete={onDeleteAlarm}
          onPreviewTone={onPreviewTone}
          onCreateCustomHabit={onCreateCustomHabit}
          onUpdateCustomHabit={onUpdateCustomHabit}
          onDeleteCustomHabit={onDeleteCustomHabit}
        />
      )}
    </div>
  );
};

interface AlarmEditorModalProps {
  initial: AlarmRecord | null;
  customHabits: CustomHabitRecord[];
  defaultHabit: BuiltInHabitId;
  defaultVolume: number;
  onClose: () => void;
  onSave: (input: AlarmInput, alarmId?: string) => Promise<void>;
  onDelete: (alarmId: string) => Promise<void>;
  onPreviewTone: (tone: AlarmTone, volume: number) => Promise<void>;
  onCreateCustomHabit: (input: CustomHabitInput) => Promise<CustomHabitRecord>;
  onUpdateCustomHabit: (habitId: string, input: CustomHabitInput) => Promise<void>;
  onDeleteCustomHabit: (habitId: string) => Promise<void>;
}

const AlarmEditorModal: React.FC<AlarmEditorModalProps> = ({
  initial,
  customHabits,
  defaultHabit,
  defaultVolume,
  onClose,
  onSave,
  onDelete,
  onPreviewTone,
  onCreateCustomHabit,
  onUpdateCustomHabit,
  onDeleteCustomHabit,
}) => {
  const [time, setTime] = useState(initial?.time ?? '06:00');
  const [days, setDays] = useState<number[]>(initial?.days ?? [1, 2, 3, 4, 5]);
  const [habit, setHabit] = useState<HabitId>(initial?.habit ?? defaultHabit);
  const [customHabitId, setCustomHabitId] = useState(initial?.customHabitId ?? '');
  const [label, setLabel] = useState(initial?.label ?? '');
  const [tone, setTone] = useState<AlarmTone>(initial?.tone ?? 'baby_cry');
  const [volume, setVolume] = useState<number>(initial?.volume ?? defaultVolume);
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Inline custom habit modal
  const [habitModalOpen, setHabitModalOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<CustomHabitRecord | null>(null);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const toggleDay = (dayIndex: number) => {
    setDays((prev) =>
      prev.includes(dayIndex) ? prev.filter((d) => d !== dayIndex) : [...prev, dayIndex].sort()
    );
  };

  const selectedCustomHabit =
    habit === 'custom' ? customHabits.find((h) => h.id === customHabitId) ?? null : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time)) {
      setError('Pick a valid wake-up time.');
      return;
    }
    if (habit === 'custom' && !customHabitId) {
      setError('Select one of your custom habits or tap Add Habit to create one.');
      return;
    }
    setSaving(true);
    try {
      await onSave(
        {
          time,
          days,
          habit,
          customHabitId: habit === 'custom' ? customHabitId : '',
          customHabitName: habit === 'custom' ? selectedCustomHabit?.name ?? '' : '',
          label: label.trim().slice(0, 60),
          tone,
          volume,
          enabled,
        },
        initial?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save alarm.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!initial) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    try {
      await onDelete(initial.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete alarm.');
      setSaving(false);
    }
  };

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[100] flex items-end justify-center bg-black/85 p-0 backdrop-blur-sm sm:items-center sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={initial ? 'Edit alarm' : 'New alarm'}
      >
        <form
          onSubmit={(e) => {
            void handleSubmit(e);
          }}
          className="flex h-[100dvh] w-full max-w-xl flex-col overflow-hidden bg-[#0D131D] sm:h-auto sm:max-h-[92dvh] sm:rounded-3xl sm:border sm:border-white/12 animate-fade-up"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/8 px-5 pb-3.5 pt-safe sm:px-6 sm:py-4">
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F7FB] sm:text-3xl">
              {initial ? 'Edit Alarm' : 'New Alarm'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close alarm editor"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#8FA0B8] hover:bg-white/10 hover:text-[#F4F7FB]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6 sm:py-6">
            {/* Time selector */}
            <div>
              <label htmlFor="alarm-time" className="text-sm font-medium text-[#8FA0B8]">
                Wake-up time
              </label>
              <input
                id="alarm-time"
                type="time"
                required
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="tabular-clock mt-2 w-full rounded-2xl border border-white/15 bg-[#06090F] px-3 py-3 text-center text-5xl font-bold text-[#C6FF00] focus:border-[#C6FF00] focus:outline-none [color-scheme:dark] sm:px-5 sm:py-4 sm:text-6xl"
              />
              <div className="mt-3 flex flex-wrap gap-2">
                {TIME_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTime(preset)}
                    className={`min-h-[40px] rounded-xl px-3.5 text-sm font-medium tabular-nums transition-colors ${
                      time === preset
                        ? 'bg-[#C6FF00] text-[#06090F]'
                        : 'bg-white/6 text-[#CBD5E1] hover:bg-white/12'
                    }`}
                  >
                    {formatTimeParts12h(preset).display}
                  </button>
                ))}
              </div>
            </div>

            {/* Days of week */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-[#8FA0B8]">Repeat days</span>
                <span className="text-xs text-[#C6FF00]">{formatDaysLabel(days)}</span>
              </div>
              <div className="mt-2.5 grid grid-cols-7 gap-2">
                {DAY_SHORT.map((letter, idx) => {
                  const active = days.includes(idx);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => toggleDay(idx)}
                      aria-pressed={active}
                      className={`min-h-[48px] rounded-xl text-sm font-bold transition-all active:scale-95 ${
                        active
                          ? 'bg-[#C6FF00] text-[#06090F]'
                          : 'border border-white/10 bg-[#06090F] text-[#8FA0B8] hover:text-[#F4F7FB]'
                      }`}
                    >
                      {letter}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  onClick={() => setDays([])}
                  className="min-h-[40px] rounded-xl bg-white/6 px-3.5 text-xs font-medium text-[#CBD5E1] hover:bg-white/12"
                >
                  Once
                </button>
                <button
                  type="button"
                  onClick={() => setDays([1, 2, 3, 4, 5])}
                  className="min-h-[40px] rounded-xl bg-white/6 px-3.5 text-xs font-medium text-[#CBD5E1] hover:bg-white/12"
                >
                  Weekdays
                </button>
                <button
                  type="button"
                  onClick={() => setDays([0, 1, 2, 3, 4, 5, 6])}
                  className="min-h-[40px] rounded-xl bg-white/6 px-3.5 text-xs font-medium text-[#CBD5E1] hover:bg-white/12"
                >
                  Every day
                </button>
              </div>
            </div>

            {/* Habit choice + Other */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-[#8FA0B8]">Morning habit to start</span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingHabit(null);
                    setHabitModalOpen(true);
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#C6FF00]/12 px-3 text-xs font-semibold text-[#C6FF00] hover:bg-[#C6FF00]/20"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Other Habit
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {HABIT_ORDER.map((habitId) => {
                  const meta = HABIT_CATALOG[habitId];
                  const selected = habit === habitId;
                  return (
                    <button
                      key={habitId}
                      type="button"
                      onClick={() => setHabit(habitId)}
                      className={`relative flex h-24 items-end overflow-hidden rounded-2xl border p-3.5 text-left transition-all ${
                        selected
                          ? 'border-[#C6FF00] ring-1 ring-[#C6FF00]/50'
                          : 'border-white/10 hover:border-white/25'
                      }`}
                    >
                      <HabitImage habit={habitId} className="absolute inset-0 h-full w-full" />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#06090F] via-[#06090F]/70 to-black/25" />
                      <div className="relative z-10 flex w-full items-center justify-between">
                        <span className="flex items-center gap-1.5 font-display text-2xl font-bold text-[#F4F7FB]">
                          <HabitIcon habit={habitId} className="h-4 w-4" />
                          {meta.label}
                        </span>
                        {selected && (
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#C6FF00] text-[#06090F]">
                            <Check className="h-3.5 w-3.5 stroke-[3]" />
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Other / Custom habits row */}
              {customHabits.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {customHabits.map((ch) => {
                    const selected = habit === 'custom' && customHabitId === ch.id;
                    return (
                      <div
                        key={ch.id}
                        className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 transition-all ${
                          selected
                            ? 'border-[#C6FF00] bg-[#C6FF00]/12'
                            : 'border-white/10 bg-[#06090F] hover:border-white/25'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setHabit('custom');
                            setCustomHabitId(ch.id);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <ListChecks className="h-4 w-4 shrink-0 text-[#C6FF00]" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[#F4F7FB]">
                              {ch.name}
                            </p>
                            <p className="text-[11px] text-[#8FA0B8]">
                              {ch.steps.length > 0
                                ? `${ch.steps.length} steps · Timer & taps`
                                : 'Other · Timer & taps'}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingHabit(ch);
                            setHabitModalOpen(true);
                          }}
                          className="rounded-lg px-2 py-1 text-xs font-medium text-[#8FA0B8] hover:bg-white/10 hover:text-[#F4F7FB]"
                        >
                          Edit
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Volume slider */}
            <div className="space-y-2 rounded-2xl border border-white/10 bg-[#06090F] p-4">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="alarm-volume"
                  className="inline-flex items-center gap-2 text-sm font-medium text-[#CBD5E1]"
                >
                  <Volume2 className="h-4 w-4 text-[#C6FF00]" />
                  Alarm volume
                </label>
                <span className="font-mono text-sm font-semibold tabular-nums text-[#C6FF00]">
                  {volume}%
                </span>
              </div>
              <input
                id="alarm-volume"
                type="range"
                min={10}
                max={100}
                step={5}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="h-3 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-[#C6FF00]"
              />
            </div>

            {/* 10 Loud Alarm tones */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-[#8FA0B8]">
                  Alarm sound ({TONE_OPTIONS.length} loud tones)
                </span>
                <span className="text-xs text-[#8FA0B8]">Tap Play to preview</span>
              </div>
              <div className="mt-2.5 grid max-h-64 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {TONE_OPTIONS.map((opt) => {
                  const selected = tone === opt.id;
                  return (
                    <div
                      key={opt.id}
                      className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 ${
                        selected
                          ? 'border-[#C6FF00]/70 bg-[#C6FF00]/10'
                          : 'border-white/10 bg-[#06090F]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setTone(opt.id)}
                        className="flex min-w-0 flex-1 flex-col text-left"
                      >
                        <span className="truncate text-sm font-semibold text-[#F4F7FB]">
                          {opt.label}
                        </span>
                        <span className="truncate text-[11px] text-[#8FA0B8]">
                          {opt.intensity} · {opt.description}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTone(opt.id);
                          void onPreviewTone(opt.id, volume);
                        }}
                        aria-label={`Preview ${opt.label}`}
                        className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl bg-white/8 px-2.5 text-xs font-medium text-[#F4F7FB] hover:bg-white/15"
                      >
                        <Volume2 className="h-3.5 w-3.5 text-[#C6FF00]" />
                        Play
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Label & Armed toggle */}
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label htmlFor="alarm-label" className="text-sm font-medium text-[#8FA0B8]">
                  Label (optional)
                </label>
                <input
                  id="alarm-label"
                  type="text"
                  maxLength={60}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Morning reading"
                  className="mt-2 min-h-[50px] w-full rounded-2xl border border-white/12 bg-[#06090F] px-4 text-base text-[#F4F7FB] placeholder:text-[#5B6B82] focus:border-[#C6FF00] focus:outline-none"
                />
              </div>
              <div>
                <span className="block text-sm font-medium text-[#8FA0B8]">Status</span>
                <button
                  type="button"
                  onClick={() => setEnabled((prev) => !prev)}
                  className={`mt-2 min-h-[50px] w-full rounded-2xl border text-sm font-semibold transition-colors ${
                    enabled
                      ? 'border-[#C6FF00]/50 bg-[#C6FF00]/12 text-[#C6FF00]'
                      : 'border-white/12 bg-[#06090F] text-[#8FA0B8]'
                  }`}
                >
                  {enabled ? 'Armed' : 'Paused'}
                </button>
              </div>
            </div>

            {error && (
              <p role="alert" className="text-sm font-medium text-[#FF6B52]">
                {error}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/8 px-5 py-4 pb-safe sm:px-6">
            {initial ? (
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
              className="volt-glow inline-flex min-h-[52px] min-w-[160px] items-center justify-center rounded-2xl bg-[#C6FF00] px-7 text-base font-bold text-[#06090F] transition-transform active:scale-[0.98] disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Alarm'}
            </button>
          </div>
        </form>
      </div>

      {habitModalOpen && (
        <CustomHabitModal
          key={editingHabit?.id ?? 'new-custom-habit'}
          initial={editingHabit}
          onClose={() => {
            setHabitModalOpen(false);
            setEditingHabit(null);
          }}
          onSave={async (input, existingId) => {
            if (existingId) {
              await onUpdateCustomHabit(existingId, input);
            } else {
              const created = await onCreateCustomHabit(input);
              setHabit('custom');
              setCustomHabitId(created.id);
              return created;
            }
          }}
          onDelete={async (hid) => {
            await onDeleteCustomHabit(hid);
            if (customHabitId === hid) {
              setHabit(defaultHabit);
              setCustomHabitId('');
            }
          }}
        />
      )}
    </>,
    document.body
  );
};
