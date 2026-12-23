export type BuiltInHabitId = 'read' | 'pray' | 'sing' | 'exercise';

export type HabitId = BuiltInHabitId | 'custom';

export type AlarmTone =
  | 'pulse'
  | 'horizon'
  | 'chime'
  | 'siren'
  | 'baby_cry'
  | 'rooster'
  | 'klaxon'
  | 'foghorn'
  | 'buzzer'
  | 'radar';

export type AwakeBehavior = 'stop_on_awake' | 'keep_ringing';

export type WakeOutcome = 'none' | 'success' | 'missed';

export type WakeMethod =
  | 'quick_checkin'
  | 'emergency_stop'
  | 'read_photo'
  | 'exercise_motion'
  | 'sing_mic'
  | 'pray_timer'
  | 'fallback_timer';

export interface HabitSourceLink {
  title: string;
  url: string;
}

export type CustomHabitProofType = 'photo' | 'motion' | 'voice' | 'timer';

export interface CustomHabitRecord {
  id: string;
  userId: string;
  name: string;
  notes: string;
  steps: string[];
  sources: HabitSourceLink[];
  stepsSource: 'gemini' | 'manual' | 'none';
  proofType?: CustomHabitProofType;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserSettings {
  userId: string;
  awakeBehavior: AwakeBehavior;
  alarmVolume: number; // 10..100
  vibrateEnabled: boolean;
  updatedAt?: unknown;
}

export interface UserProfile {
  userId: string;
  email: string;
  displayName: string;
  goals: string[];
  selectedHabits: BuiltInHabitId[];
  onboardingComplete: boolean;
  timezone: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserStats {
  userId: string;
  streak: number;
  longestStreak: number;
  totalWins: number;
  totalMisses: number;
  lastOutcome: WakeOutcome;
  lastWakeAt?: unknown;
  updatedAt?: unknown;
}

export interface AlarmRecord {
  id: string;
  userId: string;
  time: string; // HH:mm 24-hour format
  days: number[]; // 0 = Sun .. 6 = Sat; empty = ring once
  habit: HabitId;
  customHabitId?: string;
  customHabitName?: string;
  label: string;
  tone: AlarmTone;
  volume?: number; // 10..100 override; falls back to settings.alarmVolume (100)
  enabled: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WakeLogRecord {
  id: string;
  userId: string;
  alarmId: string;
  habit: HabitId;
  customHabitName?: string;
  outcome: 'success' | 'missed';
  method: WakeMethod;
  durationSeconds: number;
  createdAt?: unknown;
}

export type PartnerInviteStatus = 'pending' | 'accepted' | 'declined' | 'revoked';

export type PartnerDayResult = 'success' | 'emergency_stop' | 'missed';

export interface PartnerInviteRecord {
  token: string;
  ownerId: string;
  ownerName: string;
  status: PartnerInviteStatus;
  acceptedBy?: string;
  createdAt?: unknown;
  expiresAt?: unknown;
  respondedAt?: unknown;
}

export interface PartnerSummaryRecord {
  ownerId: string;
  displayName: string;
  currentStreak: number;
  partnerId: string;
  partnerName: string;
  activeInviteToken: string;
  nextDueDeadlineAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PartnerDayRecord {
  ownerId: string;
  date: string; // YYYY-MM-DD
  result: PartnerDayResult;
  updatedAt?: unknown;
}

export type AppScreen = 'home' | 'alarms' | 'progress' | 'partner' | 'settings';

