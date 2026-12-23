import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Flame,
  Link2,
  LogOut,
  OctagonAlert,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import {
  buildInviteUrl,
  computeNextDueDeadlineAtMs,
  createPartnerInvite,
  fetchPartnerDays,
  fetchPartnerInvite,
  getLocalDateKey,
  isPartnerDayMissedRightNow,
  revokePartnerInvite,
  timestampToMillis,
  unlinkPartnership,
} from '../lib/partnerService';
import type {
  AlarmRecord,
  PartnerDayRecord,
  PartnerDayResult,
  PartnerSummaryRecord,
  UserStats,
} from '../types/riseup';

interface PartnerScreenProps {
  uid: string;
  displayName: string;
  stats: UserStats | null;
  alarms: AlarmRecord[];
  mySummary: PartnerSummaryRecord | null;
  myDays: PartnerDayRecord[];
  followedSummaries: PartnerSummaryRecord[];
  onRefreshMyDays: () => Promise<void>;
}

function formatDayLabel(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3) return dateKey;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  const todayKey = getLocalDateKey();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (dateKey === todayKey) return 'Today';
  if (dateKey === getLocalDateKey(yesterday)) return 'Yesterday';
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function ResultBadge({ result }: { result: PartnerDayResult }) {
  if (result === 'success') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C6FF00]">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        Success
      </span>
    );
  }
  if (result === 'emergency_stop') {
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

export function PartnerScreen({
  uid,
  displayName,
  stats,
  alarms,
  mySummary,
  myDays,
  followedSummaries,
  onRefreshMyDays,
}: PartnerScreenProps) {
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [removingPartner, setRemovingPartner] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [inviteExpiresLabel, setInviteExpiresLabel] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [followedDaysMap, setFollowedDaysMap] = useState<Record<string, PartnerDayRecord[]>>({});
  const [loadingFollowed, setLoadingFollowed] = useState(false);
  const [leavingOwnerId, setLeavingOwnerId] = useState<string | null>(null);
  const [confirmLeaveId, setConfirmLeaveId] = useState<string | null>(null);

  // Load current pending invite details (if one exists and no partner is linked yet)
  useEffect(() => {
    let cancelled = false;
    const activeToken = mySummary?.activeInviteToken ?? '';
    if (!mySummary || mySummary.partnerId !== '' || !activeToken) {
      setInviteUrl(null);
      setInviteExpiresLabel(null);
      return;
    }

    fetchPartnerInvite(activeToken)
      .then((invite) => {
        if (cancelled) return;
        if (!invite || invite.status !== 'pending') {
          setInviteUrl(null);
          setInviteExpiresLabel(null);
          return;
        }
        const expiresMs = timestampToMillis(invite.expiresAt);
        if (expiresMs === null || Date.now() > expiresMs) {
          setInviteUrl(null);
          setInviteExpiresLabel(null);
          return;
        }
        setInviteUrl(buildInviteUrl(invite.token));
        setInviteExpiresLabel(
          new Date(expiresMs).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })
        );
      })
      .catch(() => {
        if (!cancelled) {
          setInviteUrl(null);
          setInviteExpiresLabel(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [mySummary]);

  const loadFollowedDays = useCallback(async () => {
    if (followedSummaries.length === 0) {
      setFollowedDaysMap({});
      return;
    }
    setLoadingFollowed(true);
    try {
      const entries = await Promise.all(
        followedSummaries.map(async (s) => {
          const days = await fetchPartnerDays(s.ownerId, 14);
          return [s.ownerId, days] as const;
        })
      );
      setFollowedDaysMap(Object.fromEntries(entries));
    } catch {
      // Ignore transient offline reads
    } finally {
      setLoadingFollowed(false);
    }
  }, [followedSummaries]);

  useEffect(() => {
    void loadFollowedDays();
  }, [loadFollowedDays]);

  const handleCreateInvite = async () => {
    setCreating(true);
    setError(null);
    setCopied(false);
    try {
      const nextDueDeadlineAtMs = computeNextDueDeadlineAtMs(alarms, myDays, Date.now());
      const created = await createPartnerInvite({
        uid,
        ownerName: displayName,
        currentStreak: stats?.streak ?? mySummary?.currentStreak ?? 0,
        existingSummary: mySummary,
        nextDueDeadlineAtMs,
      });
      setInviteUrl(created.url);
      setInviteExpiresLabel(
        new Date(created.expiresAtMs).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not create invite link. Please try again.'
      );
    } finally {
      setCreating(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setError('Could not copy automatically. Select and copy the link manually.');
    }
  };

  const handleRevokeInvite = async () => {
    if (!mySummary?.activeInviteToken) return;
    setRevoking(true);
    setError(null);
    try {
      await revokePartnerInvite(uid, mySummary.activeInviteToken);
      setInviteUrl(null);
      setInviteExpiresLabel(null);
    } catch {
      setError('Could not cancel the invite link. Please try again.');
    } finally {
      setRevoking(false);
    }
  };

  const handleRemovePartner = async () => {
    setRemovingPartner(true);
    setError(null);
    try {
      await unlinkPartnership(uid);
      setConfirmRemove(false);
      setInviteUrl(null);
      setInviteExpiresLabel(null);
    } catch {
      setError('Could not remove your partner. Please try again.');
    } finally {
      setRemovingPartner(false);
    }
  };

  const handleLeave = async (ownerId: string) => {
    setLeavingOwnerId(ownerId);
    setError(null);
    try {
      await unlinkPartnership(ownerId);
      setConfirmLeaveId(null);
    } catch {
      setError('Could not leave right now. Please try again.');
    } finally {
      setLeavingOwnerId(null);
    }
  };

  const hasPartner = Boolean(mySummary && mySummary.partnerId !== '');
  const todayKey = getLocalDateKey();

  return (
    <div className="space-y-8 animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#F4F7FB]">
            Accountability Partner
          </h1>
          <p className="mt-1.5 text-sm text-[#8FA0B8]">
            Share only your name, current streak, and daily wake-up results. Updates appear when
            either of you opens the app.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void onRefreshMyDays();
            void loadFollowedDays();
          }}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/12 bg-white/5 px-4 text-sm font-medium text-[#F4F7FB] transition-colors hover:bg-white/10"
        >
          <RefreshCw className={`h-4 w-4 ${loadingFollowed ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-2xl border border-[#FF4D6D]/30 bg-[#FF4D6D]/10 px-4 py-3 text-sm text-[#FFB3C1]">
          {error}
        </div>
      )}

      {/* Section 1: My Partner */}
      <section className="rounded-3xl border border-white/10 bg-[#0E1420] p-5 sm:p-7">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#C6FF00]/12 text-[#C6FF00]">
            <UserPlus className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-display text-xl font-bold text-[#F4F7FB]">My Partner</h2>
            <p className="text-xs text-[#8FA0B8]">
              Private 7-day, single-use invite link. Remove anytime.
            </p>
          </div>
        </div>

        <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-white/8 bg-[#06090F]/70 p-4 text-xs text-[#CBD5E1]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#C6FF00]" />
          <span>
            Your partner sees <strong className="text-[#F4F7FB]">only</strong> your name (
            {displayName}), current streak, and each day&apos;s result (Success, Emergency stop,
            or Missed). Never your goals, habits, steps, alarm labels, or email.
          </span>
        </div>

        {hasPartner && mySummary ? (
          <div className="mt-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#C6FF00]/20 bg-[#C6FF00]/6 p-4">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-[#C6FF00]">
                  Connected partner
                </p>
                <p className="mt-1 font-display text-xl font-bold text-[#F4F7FB]">
                  {mySummary.partnerName || 'Partner'}
                </p>
              </div>
              {!confirmRemove ? (
                <button
                  type="button"
                  onClick={() => setConfirmRemove(true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#FF4D6D]/35 bg-[#FF4D6D]/10 px-4 text-sm font-semibold text-[#FFB3C1] transition-colors hover:bg-[#FF4D6D]/20"
                >
                  <Trash2 className="h-4 w-4" />
                  Remove Partner
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={removingPartner}
                    onClick={handleRemovePartner}
                    className="min-h-[44px] rounded-xl bg-[#FF4D6D] px-4 text-sm font-bold text-[#06090F] disabled:opacity-60"
                  >
                    {removingPartner ? 'Removing...' : 'Confirm Remove'}
                  </button>
                  <button
                    type="button"
                    disabled={removingPartner}
                    onClick={() => setConfirmRemove(false)}
                    className="min-h-[44px] rounded-xl border border-white/12 px-4 text-sm font-medium text-[#CBD5E1]"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            {inviteUrl ? (
              <div className="space-y-3 rounded-2xl border border-[#C6FF00]/25 bg-[#06090F]/80 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C6FF00]">
                    <Link2 className="h-4 w-4" />
                    Private invite ready (single-use)
                  </span>
                  {inviteExpiresLabel && (
                    <span className="text-xs text-[#8FA0B8]">Expires {inviteExpiresLabel}</span>
                  )}
                </div>
                <div className="break-all rounded-xl border border-white/10 bg-[#0E1420] px-3 py-2.5 font-mono text-xs text-[#E2E8F0]">
                  {inviteUrl}
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#C6FF00] px-4 text-sm font-bold text-[#06090F] transition-transform active:scale-[0.98]"
                  >
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copied ? 'Copied Link' : 'Copy Invite Link'}
                  </button>
                  <button
                    type="button"
                    disabled={revoking}
                    onClick={handleRevokeInvite}
                    className="min-h-[46px] rounded-xl border border-white/12 bg-white/5 px-4 text-sm font-semibold text-[#CBD5E1] transition-colors hover:bg-white/10 disabled:opacity-60"
                  >
                    {revoking ? 'Cancelling...' : 'Cancel Link'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={creating}
                onClick={handleCreateInvite}
                className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#C6FF00] px-5 text-sm font-bold text-[#06090F] transition-transform active:scale-[0.98] disabled:opacity-60 sm:w-auto"
              >
                <Link2 className="h-4 w-4" />
                {creating ? 'Creating private link...' : 'Create 7-Day Invite Link'}
              </button>
            )}
          </div>
        )}

        {/* Preview of what my partner sees */}
        {mySummary && (
          <div className="mt-6 border-t border-white/8 pt-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#8FA0B8]">
                Preview of your shared results
              </p>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#C6FF00]">
                <Flame className="h-3.5 w-3.5" />
                {stats?.streak ?? mySummary.currentStreak} day streak
              </span>
            </div>
            {myDays.length === 0 ? (
              <p className="text-sm text-[#8FA0B8]">
                No daily results recorded yet. Complete an alarm check-in, use emergency stop, or
                miss an alarm by 60 minutes and it will appear here.
              </p>
            ) : (
              <ul className="divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#06090F]/60">
                {myDays.slice(0, 7).map((day) => (
                  <li
                    key={day.date}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <span className="text-[#CBD5E1]">{formatDayLabel(day.date)}</span>
                    <ResultBadge result={day.result} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Section 2: People I'm holding accountable */}
      <section className="rounded-3xl border border-white/10 bg-[#0E1420] p-5 sm:p-7">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/8 text-[#F4F7FB]">
            <Users className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-display text-xl font-bold text-[#F4F7FB]">
              People I&apos;m Supporting
            </h2>
            <p className="text-xs text-[#8FA0B8]">
              Shows only name, current streak, and daily result.
            </p>
          </div>
        </div>

        {followedSummaries.length === 0 ? (
          <div className="mt-5 rounded-2xl border border-dashed border-white/12 bg-[#06090F]/40 p-6 text-center">
            <p className="text-sm font-medium text-[#CBD5E1]">No one has linked you yet.</p>
            <p className="mt-1 text-xs text-[#8FA0B8]">
              When a friend shares their private RiseUp invite link, open it and sign in with
              Google to accept.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {followedSummaries.map((person) => {
              const rawDays = followedDaysMap[person.ownerId] ?? [];
              const liveMissedToday = isPartnerDayMissedRightNow(person, rawDays);
              const displayDays: PartnerDayRecord[] = liveMissedToday
                ? [{ ownerId: person.ownerId, date: todayKey, result: 'missed' }, ...rawDays]
                : rawDays;
              const displayedStreak = liveMissedToday ? 0 : person.currentStreak;

              return (
                <article
                  key={person.ownerId}
                  className="rounded-2xl border border-white/10 bg-[#06090F]/70 p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-xl font-bold text-[#F4F7FB]">
                        {person.displayName}
                      </h3>
                      <p className="mt-0.5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#C6FF00]">
                        <Flame className="h-4 w-4" />
                        {displayedStreak} day streak
                      </p>
                    </div>

                    {confirmLeaveId !== person.ownerId ? (
                      <button
                        type="button"
                        onClick={() => setConfirmLeaveId(person.ownerId)}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/12 bg-white/5 px-3.5 text-xs font-semibold text-[#CBD5E1] transition-colors hover:bg-white/10"
                      >
                        <LogOut className="h-4 w-4" />
                        Leave
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={leavingOwnerId === person.ownerId}
                          onClick={() => handleLeave(person.ownerId)}
                          className="min-h-[44px] rounded-xl bg-[#FF4D6D] px-3.5 text-xs font-bold text-[#06090F] disabled:opacity-60"
                        >
                          {leavingOwnerId === person.ownerId ? 'Leaving...' : 'Confirm Leave'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmLeaveId(null)}
                          className="min-h-[44px] rounded-xl border border-white/12 px-3 text-xs font-medium text-[#CBD5E1]"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="mt-4">
                    {displayDays.length === 0 ? (
                      <p className="text-xs text-[#8FA0B8]">No daily results yet.</p>
                    ) : (
                      <ul className="divide-y divide-white/8 rounded-xl border border-white/8 bg-[#0E1420]/70">
                        {displayDays.slice(0, 14).map((day) => (
                          <li
                            key={day.date}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                          >
                            <span className="text-[#CBD5E1]">{formatDayLabel(day.date)}</span>
                            <ResultBadge result={day.result} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
