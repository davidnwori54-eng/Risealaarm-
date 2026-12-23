import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import type {
  AlarmRecord,
  PartnerDayRecord,
  PartnerDayResult,
  PartnerInviteRecord,
  PartnerSummaryRecord,
  UserStats,
} from '../types/riseup';

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MISSED_GRACE_MS = 60 * 60 * 1000; // 60 minutes

const INVITE_TOKEN_RE = /^[a-zA-Z0-9_-]{24,128}$/;

function sanitizeText(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function isValidInviteTokenFormat(token: string): boolean {
  return INVITE_TOKEN_RE.test(token);
}

/**
 * Generates an unguessable 32-byte CSPRNG URL-safe invite token (43 chars).
 */
export function generateInviteToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function buildInviteUrl(token: string): string {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://riseup.app';
  return `${origin}/?invite=${encodeURIComponent(token)}`;
}

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function timestampToMillis(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object') {
    const maybeTs = value as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
    if (typeof maybeTs.toMillis === 'function') {
      try {
        return maybeTs.toMillis();
      } catch {
        return null;
      }
    }
    if (typeof maybeTs.seconds === 'number') {
      return maybeTs.seconds * 1000 + Math.round((maybeTs.nanoseconds ?? 0) / 1e6);
    }
  }
  return null;
}

function parseAlarmTime(time: string): { hours: number; minutes: number } | null {
  const match = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(time);
  if (!match) return null;
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

/**
 * Returns the earliest upcoming (or currently pending today) alarm due time + 60 minutes,
 * stored as a single opaque timestamp so partners can detect missed alarms on the Spark plan
 * without seeing alarm times, habits, labels, goals, or email.
 */
export function computeNextDueDeadlineAtMs(
  alarms: AlarmRecord[],
  existingDays: PartnerDayRecord[],
  nowMs: number = Date.now()
): number | null {
  const enabledAlarms = alarms.filter((a) => a.enabled);
  if (enabledAlarms.length === 0) return null;

  const settledDates = new Set(existingDays.map((d) => d.date));
  const now = new Date(nowMs);
  let earliestDeadline: number | null = null;

  for (const alarm of enabledAlarms) {
    const parsed = parseAlarmTime(alarm.time);
    if (!parsed) continue;

    for (let offset = 0; offset <= 7; offset += 1) {
      const candidate = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + offset,
        parsed.hours,
        parsed.minutes,
        0,
        0
      );
      const dayOfWeek = candidate.getDay();
      const matchesDay =
        alarm.days.length === 0 ? offset === 0 || (offset === 1 && candidate.getTime() > nowMs) : alarm.days.includes(dayOfWeek);
      if (!matchesDay) continue;

      const dateKey = getLocalDateKey(candidate);
      if (offset === 0 && settledDates.has(dateKey)) {
        // Today already has a recorded result — skip to next day
        continue;
      }

      const deadlineMs = candidate.getTime() + MISSED_GRACE_MS;
      if (alarm.days.length === 0) {
        // For a one-time alarm, skip if it was created after the candidate time
        const createdMs = timestampToMillis(alarm.createdAt);
        if (createdMs !== null && candidate.getTime() < createdMs) {
          continue;
        }
      }

      if (offset === 0) {
        const createdMs = timestampToMillis(alarm.createdAt);
        if (createdMs !== null && candidate.getTime() < createdMs) {
          continue;
        }
      }

      if (earliestDeadline === null || deadlineMs < earliestDeadline) {
        earliestDeadline = deadlineMs;
      }
      break;
    }
  }

  return earliestDeadline;
}

/**
 * Finds calendar days (YYYY-MM-DD) within the last 7 days where an enabled alarm
 * was due more than 60 minutes ago and no result was recorded yet.
 */
export function findMissedDueDates(
  alarms: AlarmRecord[],
  existingDays: PartnerDayRecord[],
  nowMs: number = Date.now()
): string[] {
  const enabledAlarms = alarms.filter((a) => a.enabled);
  if (enabledAlarms.length === 0) return [];

  const recordedDates = new Set(existingDays.map((d) => d.date));
  const missed = new Set<string>();
  const now = new Date(nowMs);

  for (let offset = 0; offset >= -6; offset -= 1) {
    const dayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 0, 0, 0, 0);
    const dateKey = getLocalDateKey(dayDate);
    if (recordedDates.has(dateKey)) continue;

    const dayOfWeek = dayDate.getDay();

    for (const alarm of enabledAlarms) {
      const parsed = parseAlarmTime(alarm.time);
      if (!parsed) continue;

      const isScheduled =
        alarm.days.length === 0 ? offset === 0 : alarm.days.includes(dayOfWeek);
      if (!isScheduled) continue;

      const dueDate = new Date(
        dayDate.getFullYear(),
        dayDate.getMonth(),
        dayDate.getDate(),
        parsed.hours,
        parsed.minutes,
        0,
        0
      );
      const dueMs = dueDate.getTime();

      // Do not mark days before the alarm was created as missed
      const createdMs = timestampToMillis(alarm.createdAt);
      if (createdMs !== null && dueMs < createdMs) continue;
      // Without createdAt (optimistic local record), only check if already strictly past grace window
      if (createdMs === null && offset < 0) continue;

      if (nowMs - dueMs > MISSED_GRACE_MS) {
        missed.add(dateKey);
        break;
      }
    }
  }

  return Array.from(missed).sort();
}

export function isPartnerDayMissedRightNow(
  summary: PartnerSummaryRecord,
  days: PartnerDayRecord[],
  nowMs: number = Date.now()
): boolean {
  const todayKey = getLocalDateKey(new Date(nowMs));
  if (days.some((d) => d.date === todayKey)) return false;
  const deadlineMs = timestampToMillis(summary.nextDueDeadlineAt);
  if (deadlineMs === null) return false;
  const deadlineDateKey = getLocalDateKey(new Date(deadlineMs));
  return deadlineDateKey <= todayKey && nowMs > deadlineMs;
}

export async function fetchPartnerSummary(uid: string): Promise<PartnerSummaryRecord | null> {
  const path = `partnerSummaries/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'partnerSummaries', uid));
    return snap.exists() ? (snap.data() as PartnerSummaryRecord) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeMyPartnerSummary(
  uid: string,
  onData: (summary: PartnerSummaryRecord | null) => void
): Unsubscribe {
  const path = `partnerSummaries/${uid}`;
  return onSnapshot(
    doc(db, 'partnerSummaries', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as PartnerSummaryRecord) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribePartnersIFollow(
  partnerUid: string,
  onData: (summaries: PartnerSummaryRecord[]) => void
): Unsubscribe {
  const path = 'partnerSummaries';
  const q = query(
    collection(db, 'partnerSummaries'),
    where('partnerId', '==', partnerUid),
    limit(10)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as PartnerSummaryRecord);
      items.sort((a, b) => a.displayName.localeCompare(b.displayName));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function fetchPartnerDays(
  ownerId: string,
  maxDays = 30
): Promise<PartnerDayRecord[]> {
  const path = `partnerSummaries/${ownerId}/days`;
  try {
    const q = query(
      collection(db, 'partnerSummaries', ownerId, 'days'),
      orderBy('date', 'desc'),
      limit(Math.max(1, Math.min(60, maxDays)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PartnerDayRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPartnerInvite(token: string): Promise<PartnerInviteRecord | null> {
  if (!isValidInviteTokenFormat(token)) return null;
  const path = `partnerInvites/${token}`;
  try {
    const snap = await getDoc(doc(db, 'partnerInvites', token));
    return snap.exists() ? (snap.data() as PartnerInviteRecord) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createPartnerInvite(params: {
  uid: string;
  ownerName: string;
  currentStreak: number;
  existingSummary: PartnerSummaryRecord | null;
  nextDueDeadlineAtMs: number | null;
}): Promise<{ token: string; url: string; expiresAtMs: number }> {
  const { uid, currentStreak, existingSummary, nextDueDeadlineAtMs } = params;
  const ownerName = sanitizeText(params.ownerName, 60) || 'Riser';
  const safeStreak = Math.max(0, Math.min(100000, Math.round(currentStreak)));

  // Best-effort revoke previous pending invite so only one active link exists at a time
  if (
    existingSummary?.activeInviteToken &&
    isValidInviteTokenFormat(existingSummary.activeInviteToken)
  ) {
    try {
      const oldRef = doc(db, 'partnerInvites', existingSummary.activeInviteToken);
      const oldSnap = await getDoc(oldRef);
      if (oldSnap.exists() && (oldSnap.data() as PartnerInviteRecord).status === 'pending') {
        await updateDoc(oldRef, {
          status: 'revoked',
          respondedAt: serverTimestamp(),
        });
      }
    } catch {
      // Ignore if previous invite was already finalized or deleted
    }
  }

  const token = generateInviteToken();
  const expiresAtMs = Date.now() + INVITE_TTL_MS;
  const expiresAt = Timestamp.fromMillis(expiresAtMs);
  const summaryRef = doc(db, 'partnerSummaries', uid);
  const inviteRef = doc(db, 'partnerInvites', token);
  const path = `partnerInvites/${token}`;

  try {
    const batch = writeBatch(db);
    if (!existingSummary) {
      batch.set(summaryRef, {
        ownerId: uid,
        displayName: ownerName,
        currentStreak: safeStreak,
        partnerId: '',
        partnerName: '',
        activeInviteToken: token,
        nextDueDeadlineAt:
          nextDueDeadlineAtMs !== null ? Timestamp.fromMillis(nextDueDeadlineAtMs) : null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(summaryRef, {
        displayName: ownerName,
        currentStreak: safeStreak,
        activeInviteToken: token,
        nextDueDeadlineAt:
          nextDueDeadlineAtMs !== null ? Timestamp.fromMillis(nextDueDeadlineAtMs) : null,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(inviteRef, {
      token,
      ownerId: uid,
      ownerName,
      status: 'pending',
      createdAt: serverTimestamp(),
      expiresAt,
    });

    await batch.commit();
    return { token, url: buildInviteUrl(token), expiresAtMs };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function revokePartnerInvite(uid: string, token: string): Promise<void> {
  if (!isValidInviteTokenFormat(token)) return;
  const path = `partnerInvites/${token}`;
  try {
    const inviteRef = doc(db, 'partnerInvites', token);
    const snap = await getDoc(inviteRef);
    const batch = writeBatch(db);
    if (snap.exists() && (snap.data() as PartnerInviteRecord).status === 'pending') {
      batch.update(inviteRef, {
        status: 'revoked',
        respondedAt: serverTimestamp(),
      });
    }
    const summaryRef = doc(db, 'partnerSummaries', uid);
    const summarySnap = await getDoc(summaryRef);
    if (summarySnap.exists()) {
      batch.update(summaryRef, {
        activeInviteToken: '',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function acceptPartnerInvite(params: {
  token: string;
  ownerId: string;
  partnerUid: string;
  partnerName: string;
}): Promise<void> {
  const { token, ownerId, partnerUid } = params;
  if (!isValidInviteTokenFormat(token)) {
    throw new Error('This invite link is invalid.');
  }
  if (ownerId === partnerUid) {
    throw new Error('You cannot accept your own invite link.');
  }
  const partnerName = sanitizeText(params.partnerName, 60) || 'Partner';
  const inviteRef = doc(db, 'partnerInvites', token);
  const summaryRef = doc(db, 'partnerSummaries', ownerId);
  const path = `partnerInvites/${token}`;

  try {
    const batch = writeBatch(db);
    batch.update(inviteRef, {
      status: 'accepted',
      acceptedBy: partnerUid,
      respondedAt: serverTimestamp(),
    });
    batch.update(summaryRef, {
      partnerId: partnerUid,
      partnerName,
      activeInviteToken: token,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function declinePartnerInvite(token: string): Promise<void> {
  if (!isValidInviteTokenFormat(token)) return;
  const path = `partnerInvites/${token}`;
  try {
    await updateDoc(doc(db, 'partnerInvites', token), {
      status: 'declined',
      respondedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function unlinkPartnership(ownerId: string): Promise<void> {
  const path = `partnerSummaries/${ownerId}`;
  try {
    await updateDoc(doc(db, 'partnerSummaries', ownerId), {
      partnerId: '',
      partnerName: '',
      activeInviteToken: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncPartnerSummaryMetadata(params: {
  uid: string;
  displayName: string;
  currentStreak: number;
  nextDueDeadlineAtMs: number | null;
}): Promise<void> {
  const { uid, nextDueDeadlineAtMs } = params;
  const displayName = sanitizeText(params.displayName, 60) || 'Riser';
  const safeStreak = Math.max(0, Math.min(100000, Math.round(params.currentStreak)));
  const summaryRef = doc(db, 'partnerSummaries', uid);
  const path = `partnerSummaries/${uid}`;

  try {
    const snap = await getDoc(summaryRef);
    const nextDueDeadlineAt =
      nextDueDeadlineAtMs !== null ? Timestamp.fromMillis(nextDueDeadlineAtMs) : null;
    if (!snap.exists()) {
      // Only create summary automatically once user creates an invite or completes a real wake-up
      return;
    }
    await updateDoc(summaryRef, {
      displayName,
      currentStreak: safeStreak,
      nextDueDeadlineAt,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordPartnerDayResult(params: {
  uid: string;
  displayName: string;
  dateKey: string;
  result: PartnerDayResult;
  currentStreak: number;
  nextDueDeadlineAtMs: number | null;
}): Promise<void> {
  const { uid, dateKey, result, nextDueDeadlineAtMs } = params;
  const displayName = sanitizeText(params.displayName, 60) || 'Riser';
  const safeStreak = Math.max(0, Math.min(100000, Math.round(params.currentStreak)));
  const summaryRef = doc(db, 'partnerSummaries', uid);
  const dayRef = doc(db, 'partnerSummaries', uid, 'days', dateKey);
  const path = `partnerSummaries/${uid}/days/${dateKey}`;

  try {
    const summarySnap = await getDoc(summaryRef);
    if (!summarySnap.exists()) {
      // Don't create unused partner docs if the user has never enabled the Partner feature
      return;
    }

    const batch = writeBatch(db);
    batch.update(summaryRef, {
      displayName,
      currentStreak: safeStreak,
      nextDueDeadlineAt:
        nextDueDeadlineAtMs !== null ? Timestamp.fromMillis(nextDueDeadlineAtMs) : null,
      updatedAt: serverTimestamp(),
    });
    batch.set(dayRef, {
      ownerId: uid,
      date: dateKey,
      result,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Checks for enabled alarms due >60 minutes ago with no result recorded yet.
 * Writes 'missed' day docs into partnerSummaries/{uid}/days, resets streak to 0
 * if needed, and keeps nextDueDeadlineAt fresh on the free Spark plan.
 */
export async function reconcileMissedAlarms(params: {
  uid: string;
  displayName: string;
  alarms: AlarmRecord[];
  stats: UserStats | null;
  summary: PartnerSummaryRecord;
}): Promise<PartnerDayRecord[]> {
  const { uid, alarms, stats, summary } = params;
  const displayName = sanitizeText(params.displayName, 60) || 'Riser';
  const existingDays = await fetchPartnerDays(uid, 14);
  const nowMs = Date.now();
  const missedDates = findMissedDueDates(alarms, existingDays, nowMs);

  const syntheticDays: PartnerDayRecord[] = [
    ...existingDays,
    ...missedDates.map((date) => ({
      ownerId: uid,
      date,
      result: 'missed' as const,
    })),
  ];
  const nextDueDeadlineAtMs = computeNextDueDeadlineAtMs(alarms, syntheticDays, nowMs);
  const existingDeadlineMs = timestampToMillis(summary.nextDueDeadlineAt);
  const nextStreak = missedDates.length > 0 ? 0 : (stats?.streak ?? summary.currentStreak);

  const needsSummaryUpdate =
    missedDates.length > 0 ||
    summary.displayName !== displayName ||
    summary.currentStreak !== nextStreak ||
    existingDeadlineMs !== nextDueDeadlineAtMs;

  if (!needsSummaryUpdate) {
    return existingDays;
  }

  const summaryRef = doc(db, 'partnerSummaries', uid);
  const batch = writeBatch(db);
  for (const dateKey of missedDates) {
    batch.set(doc(db, 'partnerSummaries', uid, 'days', dateKey), {
      ownerId: uid,
      date: dateKey,
      result: 'missed',
      updatedAt: serverTimestamp(),
    });
  }
  batch.update(summaryRef, {
    displayName,
    currentStreak: nextStreak,
    nextDueDeadlineAt:
      nextDueDeadlineAtMs !== null ? Timestamp.fromMillis(nextDueDeadlineAtMs) : null,
    updatedAt: serverTimestamp(),
  });

  if (missedDates.length > 0 && stats && stats.streak > 0) {
    batch.update(doc(db, 'users', uid, 'stats', 'current'), {
      streak: 0,
      totalMisses: stats.totalMisses + 1,
      lastOutcome: 'missed',
      lastWakeAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
  return syntheticDays.sort((a, b) => b.date.localeCompare(a.date));
}
