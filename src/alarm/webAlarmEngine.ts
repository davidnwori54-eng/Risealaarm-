import type { AlarmRecord, AlarmTone } from '../types/riseup';
import { AlarmAudioController } from './audio';
import { getMinuteKey, shouldAlarmFireNow } from './schedule';
import type { AlarmEngine, AlarmRingOptions, AlarmTriggerPayload } from './types';

export class WebAlarmEngine implements AlarmEngine {
  public readonly mode = 'web' as const;
  private alarms: AlarmRecord[] = [];
  private timer: number | null = null;
  private firedKeys = new Set<string>();
  private onTrigger: ((payload: AlarmTriggerPayload) => void) | null = null;
  private audio = new AlarmAudioController();

  public syncAlarms(alarms: AlarmRecord[]): void {
    this.alarms = alarms;
  }

  public start(onTrigger: (payload: AlarmTriggerPayload) => void): void {
    this.onTrigger = onTrigger;
    if (this.timer !== null) return;

    const check = () => {
      const now = new Date();
      const minuteKey = getMinuteKey(now);

      for (const alarm of this.alarms) {
        if (!shouldAlarmFireNow(alarm, now)) continue;
        const dedupeKey = `${alarm.id}:${minuteKey}`;
        if (this.firedKeys.has(dedupeKey)) continue;

        this.firedKeys.add(dedupeKey);
        this.pruneFiredKeys();
        this.emitTrigger(alarm, false);
        break;
      }
    };

    check();
    this.timer = window.setInterval(check, 1000);
  }

  public stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.onTrigger = null;
    this.audio.stopLoop();
  }

  public triggerNow(
    alarm: AlarmRecord,
    isTest = true,
    overrides?: Partial<AlarmTriggerPayload>
  ): void {
    this.emitTrigger(alarm, isTest, overrides);
  }

  public async startRinging(tone: AlarmTone, options?: AlarmRingOptions): Promise<void> {
    await this.audio.startLoop(tone, options);
  }

  public stopRinging(): void {
    this.audio.stopLoop();
  }

  public setVolume(volume: number): void {
    this.audio.setVolume(volume);
  }

  public async previewTone(tone: AlarmTone, volume?: number): Promise<void> {
    await this.audio.preview(tone, volume);
  }

  public async unlockAudio(): Promise<void> {
    await this.audio.unlock();
  }

  private emitTrigger(
    alarm: AlarmRecord,
    isTest: boolean,
    overrides?: Partial<AlarmTriggerPayload>
  ): void {
    if (!this.onTrigger) return;
    this.onTrigger({
      alarmId: alarm.id,
      time: alarm.time,
      habit: alarm.habit,
      customHabitId: alarm.customHabitId,
      customHabitName: alarm.customHabitName,
      label: alarm.label,
      tone: alarm.tone,
      volume: alarm.volume ?? 100,
      vibrateEnabled: true,
      awakeBehavior: 'keep_ringing',
      triggeredAt: Date.now(),
      isTest,
      ...overrides,
    });
  }

  private pruneFiredKeys(): void {
    if (this.firedKeys.size > 60) {
      const entries = Array.from(this.firedKeys);
      this.firedKeys = new Set(entries.slice(entries.length - 30));
    }
  }
}
