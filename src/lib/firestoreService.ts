import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, isFirestoreOfflineError } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import type {
  AlarmRecord,
  AlarmTone,
  AwakeBehavior,
  BuiltInHabitId,
  CustomHabitRecord,
  HabitId,
  HabitSourceLink,
  UserProfile,
  UserSettings,
  UserStats,
  WakeLogRecord,
  WakeMethod,
} from '../types/riseup';

const ALARM_TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const VALID_BUILTIN_HABITS: readonly BuiltInHabitId[] = ['read', 'pray', 'sing', 'exercise'];
const VALID_HABITS: readonly HabitId[] = ['read', 'pray', 'sing', 'exercise', 'custom'];
const VALID_TONES: readonly AlarmTone[] = [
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

export const DEFAULT_USER_SETTINGS: Omit<UserSettings, 'userId'> = {
  awakeBehavior: 'keep_ringing',
  alarmVolume: 100,
  vibrateEnabled: true,
};

function sanitizeText(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

function sanitizeSafeId(value: string, maxLength = 128): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLength);
}

function sanitizeVolume(value?: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return 100;
  return Math.max(10, Math.min(100, Math.round(value)));
}

function sanitizeDays(days: number[]): number[] {
  const unique = Array.from(new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)));
  return unique.sort((a, b) => a - b).slice(0, 7);
}

function sanitizeHabits(habits: BuiltInHabitId[]): BuiltInHabitId[] {
  const filtered = Array.from(
    new Set(habits.filter((h) => VALID_BUILTIN_HABITS.includes(h)))
  ).slice(0, 4);
  return filtered.length > 0 ? filtered : ['read'];
}

function sanitizeGoals(goals: string[]): string[] {
  return Array.from(
    new Set(goals.map((g) => sanitizeText(g, 60)).filter((g) => g.length > 0))
  ).slice(0, 5);
}

function sanitizeSteps(steps: string[]): string[] {
  return steps
    .map((s) => sanitizeText(s, 160))
    .filter((s) => s.length > 0)
    .slice(0, 7);
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizeSources(sources: HabitSourceLink[]): HabitSourceLink[] {
  const seen = new Set<string>();
  const out: HabitSourceLink[] = [];
  for (const s of sources) {
    const url = typeof s.url === 'string' ? s.url.trim().slice(0, 500) : '';
    if (!url || !isSafeHttpUrl(url) || seen.has(url)) continue;
    seen.add(url);
    const title = sanitizeText(s.title || 'Web source', 120) || 'Web source';
    out.push({ title, url });
    if (out.length >= 8) break;
  }
  return out;
}

export function createSafeId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${randomPart}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const delays = [0, 700, 1500];
  let lastError: unknown;

  for (const delayMs of delays) {
    if (delayMs > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, delayMs));
    }
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) return null;
      return snap.data() as UserProfile;
    } catch (error) {
      lastError = error;
      if (!isFirestoreOfflineError(error)) {
        handleFirestoreError(error, OperationType.GET, path);
      }
    }
  }

  // Re-throw offline error cleanly without logging a fatal permission error spam
  const offlineErr = new Error(
    lastError instanceof Error ? lastError.message : 'Failed to get document because the client is offline.'
  );
  (offlineErr as { code?: string }).code = 'unavailable';
  throw offlineErr;
}

export async function fetchUserStats(uid: string): Promise<UserStats | null> {
  const path = `users/${uid}/stats/current`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'stats', 'current'));
    if (!snap.exists()) return null;
    return snap.data() as UserStats;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchRecentWakeLogs(
  uid: string,
  maxLogs = 120
): Promise<WakeLogRecord[]> {
  const path = `users/${uid}/wakeLogs`;
  try {
    const q = query(
      collection(db, 'users', uid, 'wakeLogs'),
      where('userId', '==', uid),
      limit(Math.max(1, Math.min(200, maxLogs)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<WakeLogRecord, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeUserStats(
  uid: string,
  onData: (stats: UserStats | null) => void
): Unsubscribe {
  const path = `users/${uid}/stats/current`;
  return onSnapshot(
    doc(db, 'users', uid, 'stats', 'current'),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserStats) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeUserSettings(
  uid: string,
  onData: (settings: UserSettings) => void
): Unsubscribe {
  const path = `users/${uid}/settings/preferences`;
  return onSnapshot(
    doc(db, 'users', uid, 'settings', 'preferences'),
    (snap) => {
      if (snap.exists()) {
        onData(snap.data() as UserSettings);
      } else {
        onData({ userId: uid, ...DEFAULT_USER_SETTINGS });
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveUserSettings(
  uid: string,
  input: {
    awakeBehavior: AwakeBehavior;
    alarmVolume: number;
    vibrateEnabled: boolean;
  }
): Promise<void> {
  const path = `users/${uid}/settings/preferences`;
  const settingsRef = doc(db, 'users', uid, 'settings', 'preferences');
  const payload = {
    userId: uid,
    awakeBehavior:
      input.awakeBehavior === 'stop_on_awake' ? 'stop_on_awake' : 'keep_ringing',
    alarmVolume: sanitizeVolume(input.alarmVolume),
    vibrateEnabled: Boolean(input.vibrateEnabled),
    updatedAt: serverTimestamp(),
  };

  try {
    const existing = await getDoc(settingsRef);
    if (existing.exists()) {
      await updateDoc(settingsRef, {
        awakeBehavior: payload.awakeBehavior,
        alarmVolume: payload.alarmVolume,
        vibrateEnabled: payload.vibrateEnabled,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(settingsRef, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeCustomHabits(
  uid: string,
  onData: (habits: CustomHabitRecord[]) => void
): Unsubscribe {
  const path = `users/${uid}/customHabits`;
  const q = query(
    collection(db, 'users', uid, 'customHabits'),
    where('userId', '==', uid),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: CustomHabitRecord[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CustomHabitRecord, 'id'>),
      }));
      items.sort((a, b) => a.name.localeCompare(b.name));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export interface CustomHabitInput {
  name: string;
  notes: string;
  steps: string[];
  sources: HabitSourceLink[];
  stepsSource: 'gemini' | 'manual' | 'none';
  proofType?: 'photo' | 'motion' | 'voice' | 'timer';
}

function sanitizeProofType(
  value?: string
): 'photo' | 'motion' | 'voice' | 'timer' {
  if (value === 'photo' || value === 'motion' || value === 'voice' || value === 'timer') {
    return value;
  }
  return 'timer';
}

export async function createCustomHabit(
  uid: string,
  input: CustomHabitInput
): Promise<CustomHabitRecord> {
  const name = sanitizeText(input.name, 50);
  if (!name) throw new Error('Please enter a habit name.');
  const notes = sanitizeText(input.notes, 200);
  const steps = sanitizeSteps(input.steps);
  const sources = sanitizeSources(input.sources);
  const stepsSource: 'gemini' | 'manual' | 'none' =
    steps.length === 0 ? 'none' : input.stepsSource;
  const proofType = sanitizeProofType(input.proofType);

  const habitId = createSafeId('habit');
  const path = `users/${uid}/customHabits/${habitId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'customHabits', habitId), {
      userId: uid,
      name,
      notes,
      steps,
      sources,
      stepsSource,
      proofType,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: habitId,
      userId: uid,
      name,
      notes,
      steps,
      sources,
      stepsSource,
      proofType,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCustomHabit(
  uid: string,
  habitId: string,
  input: CustomHabitInput
): Promise<void> {
  const name = sanitizeText(input.name, 50);
  if (!name) throw new Error('Please enter a habit name.');
  const notes = sanitizeText(input.notes, 200);
  const steps = sanitizeSteps(input.steps);
  const sources = sanitizeSources(input.sources);
  const stepsSource: 'gemini' | 'manual' | 'none' =
    steps.length === 0 ? 'none' : input.stepsSource;
  const proofType = sanitizeProofType(input.proofType);

  const path = `users/${uid}/customHabits/${habitId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'customHabits', habitId), {
      name,
      notes,
      steps,
      sources,
      stepsSource,
      proofType,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCustomHabit(uid: string, habitId: string): Promise<void> {
  const path = `users/${uid}/customHabits/${habitId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'customHabits', habitId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserAlarms(
  uid: string,
  onData: (alarms: AlarmRecord[]) => void
): Unsubscribe {
  const path = `users/${uid}/alarms`;
  const q = query(collection(db, 'users', uid, 'alarms'), where('userId', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const items: AlarmRecord[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AlarmRecord, 'id'>),
      }));
      items.sort((a, b) => a.time.localeCompare(b.time));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveOnboardingProfile(params: {
  uid: string;
  email: string;
  displayName: string;
  goals: string[];
  selectedHabits: BuiltInHabitId[];
  existingProfile: UserProfile | null;
}): Promise<UserProfile> {
  const { uid, email, existingProfile } = params;
  const displayName = sanitizeText(params.displayName, 60) || 'Riser';
  const goals = sanitizeGoals(params.goals);
  const selectedHabits = sanitizeHabits(params.selectedHabits);
  const timezone =
    sanitizeText(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', 64) || 'UTC';

  const userRef = doc(db, 'users', uid);
  const statsRef = doc(db, 'users', uid, 'stats', 'current');
  const settingsRef = doc(db, 'users', uid, 'settings', 'preferences');
  const path = `users/${uid}`;

  try {
    if (!existingProfile) {
      const batch = writeBatch(db);
      batch.set(userRef, {
        userId: uid,
        email: sanitizeText(email, 254),
        displayName,
        goals,
        selectedHabits,
        onboardingComplete: true,
        timezone,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(statsRef, {
        userId: uid,
        streak: 0,
        longestStreak: 0,
        totalWins: 0,
        totalMisses: 0,
        lastOutcome: 'none',
        updatedAt: serverTimestamp(),
      });
      batch.set(settingsRef, {
        userId: uid,
        ...DEFAULT_USER_SETTINGS,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } else {
      await updateDoc(userRef, {
        displayName,
        goals,
        selectedHabits,
        onboardingComplete: true,
        timezone,
        updatedAt: serverTimestamp(),
      });
      const statsSnap = await getDoc(statsRef);
      if (!statsSnap.exists()) {
        await setDoc(statsRef, {
          userId: uid,
          streak: 0,
          longestStreak: 0,
          totalWins: 0,
          totalMisses: 0,
          lastOutcome: 'none',
          updatedAt: serverTimestamp(),
        });
      }
      const settingsSnap = await getDoc(settingsRef);
      if (!settingsSnap.exists()) {
        await setDoc(settingsRef, {
          userId: uid,
          ...DEFAULT_USER_SETTINGS,
          updatedAt: serverTimestamp(),
        });
      }
    }

    return {
      userId: uid,
      email: sanitizeText(email, 254),
      displayName,
      goals,
      selectedHabits,
      onboardingComplete: true,
      timezone,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface AlarmInput {
  time: string;
  days: number[];
  habit: HabitId;
  customHabitId?: string;
  customHabitName?: string;
  label: string;
  tone: AlarmTone;
  volume?: number;
  enabled: boolean;
}

function validateAlarmInput(input: AlarmInput) {
  if (!ALARM_TIME_RE.test(input.time)) {
    throw new Error('Alarm time must use HH:mm 24-hour format.');
  }
  const habit = VALID_HABITS.includes(input.habit) ? input.habit : 'read';
  const tone = VALID_TONES.includes(input.tone) ? input.tone : 'pulse';
  const customHabitId =
    habit === 'custom' && input.customHabitId ? sanitizeSafeId(input.customHabitId) : '';
  const customHabitName =
    habit === 'custom' && input.customHabitName
      ? sanitizeText(input.customHabitName, 50)
      : '';
  return {
    time: input.time,
    days: sanitizeDays(input.days),
    habit,
    customHabitId,
    customHabitName,
    label: sanitizeText(input.label, 60),
    tone,
    volume: sanitizeVolume(input.volume),
    enabled: Boolean(input.enabled),
  };
}

export async function createAlarm(uid: string, input: AlarmInput): Promise<string> {
  const valid = validateAlarmInput(input);
  const alarmId = createSafeId('alarm');
  const path = `users/${uid}/alarms/${alarmId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'alarms', alarmId), {
      userId: uid,
      ...valid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return alarmId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAlarm(
  uid: string,
  alarmId: string,
  input: AlarmInput
): Promise<void> {
  const valid = validateAlarmInput(input);
  const path = `users/${uid}/alarms/${alarmId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'alarms', alarmId), {
      ...valid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleAlarmEnabled(
  uid: string,
  alarmId: string,
  enabled: boolean
): Promise<void> {
  const path = `users/${uid}/alarms/${alarmId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'alarms', alarmId), {
      enabled: Boolean(enabled),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAlarm(uid: string, alarmId: string): Promise<void> {
  const path = `users/${uid}/alarms/${alarmId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'alarms', alarmId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordWakeOutcome(params: {
  uid: string;
  alarmId: string;
  habit: HabitId;
  customHabitName?: string;
  outcome: 'success' | 'missed';
  method: WakeMethod;
  durationSeconds: number;
  currentStats: UserStats | null;
}): Promise<void> {
  const { uid, alarmId, habit, customHabitName, outcome, method } = params;
  const safeDuration = Math.max(0, Math.min(86400, Math.round(params.durationSeconds)));
  const safeAlarmId = sanitizeSafeId(alarmId) || 'manual-test';
  const safeHabitName = customHabitName ? sanitizeText(customHabitName, 50) : '';
  const logId = createSafeId('wake');

  const logRef = doc(db, 'users', uid, 'wakeLogs', logId);
  const statsRef = doc(db, 'users', uid, 'stats', 'current');
  const path = `users/${uid}/wakeLogs/${logId}`;

  try {
    const existingStats = params.currentStats ?? (await fetchUserStats(uid));
    const batch = writeBatch(db);

    const logData: Record<string, unknown> = {
      userId: uid,
      alarmId: safeAlarmId,
      habit,
      outcome,
      method,
      durationSeconds: safeDuration,
      createdAt: serverTimestamp(),
    };
    if (safeHabitName) {
      logData.customHabitName = safeHabitName;
    }
    batch.set(logRef, logData);

    if (!existingStats) {
      await setDoc(statsRef, {
        userId: uid,
        streak: 0,
        longestStreak: 0,
        totalWins: 0,
        totalMisses: 0,
        lastOutcome: 'none',
        updatedAt: serverTimestamp(),
      });
      const nextStreak = outcome === 'success' ? 1 : 0;
      const updatePayload =
        outcome === 'success'
          ? {
              streak: nextStreak,
              longestStreak: nextStreak,
              totalWins: 1,
              lastOutcome: 'success' as const,
              lastWakeAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }
          : {
              streak: 0,
              totalMisses: 1,
              lastOutcome: 'missed' as const,
              lastWakeAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
      batch.update(statsRef, updatePayload);
    } else if (outcome === 'success') {
      const nextStreak = existingStats.streak + 1;
      const nextLongest = Math.max(existingStats.longestStreak, nextStreak);
      batch.update(statsRef, {
        streak: nextStreak,
        longestStreak: nextLongest,
        totalWins: existingStats.totalWins + 1,
        lastOutcome: 'success',
        lastWakeAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(statsRef, {
        streak: 0,
        totalMisses: existingStats.totalMisses + 1,
        lastOutcome: 'missed',
        lastWakeAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
