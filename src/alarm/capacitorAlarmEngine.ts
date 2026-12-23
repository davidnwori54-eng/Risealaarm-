import type { PluginListenerHandle } from '@capacitor/core';
import type { AlarmRecord, AlarmTone, HabitId } from '../types/riseup';
import { AlarmAudioController } from './audio';
import { RiseUpAlarm, type NativeTriggerEvent } from './capacitorBridge';
import type { AlarmEngine, AlarmRingOptions, AlarmTriggerPayload } from './types';

function toHabitId(raw?: string): HabitId {
  if (raw === 'read' || raw === 'exercise' || raw === 'sing' || raw === 'pray' || raw === 'custom') {
    return raw;
  }
  return 'read';
}

function toAlarmTone(raw?: string): AlarmTone {
  const valid: AlarmTone[] = [
    'pulse',
    'horizon',
    'chime',
    'siren',
    'baby_cry',
    'rooster',
    'klaxon',
    'foghorn',
    'buzzer',
    'radar',
  ];
  return valid.includes(raw as AlarmTone) ? (raw as AlarmTone) : 'baby_cry';
}

export class CapacitorAlarmEngine implements AlarmEngine {
  public readonly mode = 'capacitor' as const;
  private onTrigger: ((payload: AlarmTriggerPayload) => void) | null = null;
  private listener: PluginListenerHandle | null = null;
  private activeLabel = 'Wake up';
  private activeAlarmId = 'active';
  private fallbackAudio = new AlarmAudioController();
  private lastVibrateEnabled = true;

  public syncAlarms(alarms: AlarmRecord[], options?: { vibrateEnabled?: boolean }): void {
    if (typeof options?.vibrateEnabled === 'boolean') {
      this.lastVibrateEnabled = options.vibrateEnabled;
    }
    const payload = alarms.map((a) => ({
      id: a.id,
      time: a.time,
      days: a.days,
      habit: a.habit,
      customHabitId: a.customHabitId ?? '',
      customHabitName: a.customHabitName ?? '',
      label: a.label,
      tone: a.tone,
      volume: a.volume ?? 100,
      vibrateEnabled: this.lastVibrateEnabled,
      enabled: a.enabled,
    }));
    void RiseUpAlarm.syncAlarms({ alarms: payload }).catch(() => {
      // Never crash UI if native alarm sync is unavailable during boot
    });
  }

  public start(onTrigger: (payload: AlarmTriggerPayload) => void): void {
    this.onTrigger = onTrigger;

    const emitFromNative = (ev: NativeTriggerEvent) => {
      if (!this.onTrigger) return;
      const payload: AlarmTriggerPayload = {
        alarmId: ev.alarmId || 'native-alarm',
        time: ev.time || '07:00',
        habit: toHabitId(ev.habit),
        customHabitId: ev.customHabitId || undefined,
        customHabitName: ev.customHabitName || undefined,
        label: ev.label || 'Wake up',
        tone: toAlarmTone(ev.tone),
        volume: typeof ev.volume === 'number' ? ev.volume : 100,
        vibrateEnabled: ev.vibrateEnabled ?? this.lastVibrateEnabled,
        awakeBehavior: 'keep_ringing',
        triggeredAt: typeof ev.triggeredAt === 'number' ? ev.triggeredAt : Date.now(),
        isTest: Boolean(ev.isTest),
      };
      this.activeAlarmId = payload.alarmId;
      this.activeLabel = payload.label;
      void RiseUpAlarm.clearPendingTrigger().catch(() => {});
      this.onTrigger(payload);
    };

    void RiseUpAlarm.addListener('alarmTriggered', emitFromNative)
      .then((handle) => {
        this.listener = handle;
      })
      .catch(() => {});

    // Handle cold-start from a full-screen lockscreen notification
    void RiseUpAlarm.getPendingTrigger()
      .then(({ trigger }) => {
        if (trigger) {
          emitFromNative(trigger);
        }
      })
      .catch(() => {});
  }

  public stop(): void {
    if (this.listener) {
      void this.listener.remove().catch(() => {});
      this.listener = null;
    }
    this.onTrigger = null;
    this.stopRinging();
  }

  public triggerNow(
    alarm: AlarmRecord,
    isTest = true,
    overrides?: Partial<AlarmTriggerPayload>
  ): void {
    if (!this.onTrigger) return;
    const payload: AlarmTriggerPayload = {
      alarmId: alarm.id,
      time: alarm.time,
      habit: alarm.habit,
      customHabitId: alarm.customHabitId,
      customHabitName: alarm.customHabitName,
      label: alarm.label,
      tone: alarm.tone,
      volume: alarm.volume ?? 100,
      vibrateEnabled: this.lastVibrateEnabled,
      awakeBehavior: 'keep_ringing',
      triggeredAt: Date.now(),
      isTest,
      ...overrides,
    };
    this.activeAlarmId = payload.alarmId;
    this.activeLabel = payload.label;
    this.onTrigger(payload);
  }

  public async startRinging(tone: AlarmTone, options?: AlarmRingOptions): Promise<void> {
    try {
      await RiseUpAlarm.startRinging({
        alarmId: this.activeAlarmId,
        label: this.activeLabel,
        tone,
        volume: options?.volume ?? 100,
        vibrateEnabled: options?.vibrateEnabled ?? this.lastVibrateEnabled,
      });
    } catch {
      await this.fallbackAudio.startLoop(tone, options);
    }
  }

  public stopRinging(): void {
    void RiseUpAlarm.stopRinging().catch(() => {});
    this.fallbackAudio.stopLoop();
  }

  public setVolume(volume: number): void {
    void RiseUpAlarm.setVolume({ volume }).catch(() => {});
    this.fallbackAudio.setVolume(volume);
  }

  public async previewTone(tone: AlarmTone, volume?: number): Promise<void> {
    await this.fallbackAudio.preview(tone, volume);
  }

  public async unlockAudio(): Promise<void> {
    await this.fallbackAudio.unlock();
  }
}
