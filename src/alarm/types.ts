import type {
  AlarmRecord,
  AlarmTone,
  AwakeBehavior,
  CustomHabitProofType,
  HabitId,
  HabitSourceLink,
} from '../types/riseup';

export interface AlarmTriggerPayload {
  alarmId: string;
  time: string;
  habit: HabitId;
  customHabitId?: string;
  customHabitName?: string;
  customHabitNotes?: string;
  customProofType?: CustomHabitProofType;
  steps?: string[];
  sources?: HabitSourceLink[];
  stepsSource?: 'gemini' | 'manual' | 'none';
  label: string;
  tone: AlarmTone;
  volume: number; // 10..100
  vibrateEnabled: boolean;
  awakeBehavior: AwakeBehavior;
  triggeredAt: number;
  isTest: boolean;
}

export interface AlarmNextOccurrence {
  alarm: AlarmRecord;
  date: Date;
  msUntil: number;
}

export interface AlarmRingOptions {
  volume?: number; // 10..100
  vibrateEnabled?: boolean;
}

/**
 * Platform-agnostic alarm engine contract.
 * Web/PWA uses WebAlarmEngine (open-app interval scheduler + Web Audio API).
 * When wrapping with Capacitor for Android/iOS, implement CapacitorAlarmEngine
 * against @capacitor/local-notifications and a native foreground alarm service.
 */
export interface AlarmEngine {
  readonly mode: 'web' | 'capacitor';
  syncAlarms(alarms: AlarmRecord[], options?: { vibrateEnabled?: boolean }): void;
  start(onTrigger: (payload: AlarmTriggerPayload) => void): void;
  stop(): void;
  triggerNow(alarm: AlarmRecord, isTest?: boolean, overrides?: Partial<AlarmTriggerPayload>): void;
  startRinging(tone: AlarmTone, options?: AlarmRingOptions): Promise<void>;
  stopRinging(): void;
  setVolume(volume: number): void;
  previewTone(tone: AlarmTone, volume?: number): Promise<void>;
  unlockAudio(): Promise<void>;
}
