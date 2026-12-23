import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  acceptPartnerInvite,
  declinePartnerInvite,
  fetchPartnerInvite,
  isValidInviteTokenFormat,
  timestampToMillis,
} from '../lib/partnerService';
import type { PartnerInviteRecord } from '../types/riseup';

interface PartnerInviteScreenProps {
  token: string;
  currentUid: string;
  currentName: string;
  onAccepted: () => void;
  onDismiss: () => void;
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'invalid'; message: string }
  | { kind: 'expired'; ownerName: string }
  | { kind: 'used'; status: PartnerInviteRecord['status'] }
  | { kind: 'self' }
  | { kind: 'ready'; invite: PartnerInviteRecord; expiresLabel: string };

export function PartnerInviteScreen({
  token,
  currentUid,
  currentName,
  onAccepted,
  onDismiss,
}: PartnerInviteScreenProps) {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState({ kind: 'loading' });
    setError(null);

    if (!isValidInviteTokenFormat(token)) {
      setState({
        kind: 'invalid',
        message: 'This invite link is incomplete or not valid.',
      });
      return;
    }

    fetchPartnerInvite(token)
      .then((invite) => {
        if (cancelled) return;
        if (!invite) {
          setState({
            kind: 'invalid',
            message: 'This invite link could not be found or was removed.',
          });
          return;
        }
        if (invite.ownerId === currentUid) {
          setState({ kind: 'self' });
          return;
        }
        if (invite.status !== 'pending') {
          setState({ kind: 'used', status: invite.status });
          return;
        }
        const expiresMs = timestampToMillis(invite.expiresAt);
        if (expiresMs === null || Date.now() > expiresMs) {
          setState({ kind: 'expired', ownerName: invite.ownerName });
          return;
        }
        const expiresLabel = new Date(expiresMs).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
        setState({ kind: 'ready', invite, expiresLabel });
      })
      .catch(() => {
        if (!cancelled) {
          setState({
            kind: 'invalid',
            message: 'Could not load this invite right now. Please try again.',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, currentUid]);

  const handleAccept = async () => {
    if (state.kind !== 'ready' || busy) return;
    setBusy('accept');
    setError(null);
    try {
      await acceptPartnerInvite({
        token,
        ownerId: state.invite.ownerId,
        partnerUid: currentUid,
        partnerName: currentName,
      });
      onAccepted();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not accept this invite. It may have expired or already been used.';
      if (msg.toLowerCase().includes('permission')) {
        setError(
          'This invite can no longer be accepted. It may be expired, used, or the sender already has a partner.'
        );
      } else {
        setError(msg);
      }
      setBusy(null);
    }
  };

  const handleDecline = async () => {
    if (state.kind !== 'ready' || busy) return;
    setBusy('decline');
    setError(null);
    try {
      await declinePartnerInvite(token);
      onDismiss();
    } catch {
      onDismiss();
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#06090F] px-5 py-10 text-[#F4F7FB]">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#0E1420] p-6 shadow-2xl sm:p-8">
        <div className="mb-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#C6FF00]/15 text-[#C6FF00]">
              <UserCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-lg font-bold tracking-tight text-[#F4F7FB]">
                Partner Invite
              </p>
              <p className="text-xs text-[#8FA0B8]">RiseUp Accountability</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close invite"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 text-[#8FA0B8] transition-colors hover:bg-white/5 hover:text-[#F4F7FB]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {state.kind === 'loading' && (
          <div className="py-10 text-center">
            <p className="text-sm text-[#8FA0B8]">Checking invite link...</p>
          </div>
        )}

        {(state.kind === 'invalid' ||
          state.kind === 'expired' ||
          state.kind === 'used' ||
          state.kind === 'self') && (
          <div className="space-y-5">
            <div className="flex items-start gap-3 rounded-2xl border border-[#FF4D6D]/25 bg-[#FF4D6D]/10 p-4">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#FF4D6D]" />
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-[#F4F7FB]">
                  {state.kind === 'expired'
                    ? 'Invite link expired'
                    : state.kind === 'used'
                      ? 'Invite link already used'
                      : state.kind === 'self'
                        ? 'This is your own invite link'
                        : 'Invite unavailable'}
                </p>
                <p className="text-[#CBD5E1]">
                  {state.kind === 'expired'
                    ? `${state.ownerName}'s invite expired after 7 days. Ask them to create a new private link.`
                    : state.kind === 'used'
                      ? `This invite has already been ${state.status} and cannot be used again.`
                      : state.kind === 'self'
                        ? 'Share this link with a trusted friend so they can sign in and accept it.'
                        : state.message}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              className="min-h-[48px] w-full rounded-xl bg-white/10 px-4 text-sm font-semibold text-[#F4F7FB] transition-colors hover:bg-white/15"
            >
              Back to RiseUp
            </button>
          </div>
        )}

        {state.kind === 'ready' && (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold leading-snug text-[#F4F7FB]">
                {state.invite.ownerName} invited you to be their accountability partner
              </h1>
              <p className="mt-2 text-sm text-[#8FA0B8]">
                This private link works once and expires on {state.expiresLabel}. You can leave
                anytime.
              </p>
            </div>

            <div className="space-y-3 rounded-2xl border border-white/10 bg-[#06090F]/70 p-4">
              <div className="flex items-start gap-3">
                <Eye className="mt-0.5 h-4 w-4 shrink-0 text-[#C6FF00]" />
                <div className="text-sm">
                  <p className="font-semibold text-[#F4F7FB]">What you will see</p>
                  <ul className="mt-1 space-y-1 text-[#CBD5E1]">
                    <li>• {state.invite.ownerName}&apos;s name</li>
                    <li>• Current wake-up streak</li>
                    <li>• Each day&apos;s result: Success, Emergency stop, or Missed</li>
                  </ul>
                </div>
              </div>
              <div className="h-px bg-white/8" />
              <div className="flex items-start gap-3">
                <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-[#8FA0B8]" />
                <div className="text-sm">
                  <p className="font-semibold text-[#F4F7FB]">Never shared with you</p>
                  <p className="mt-1 text-[#8FA0B8]">
                    Goals, habits, habit steps, alarm labels, and email stay completely private.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2.5 text-xs text-[#8FA0B8]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#C6FF00]" />
              <span>
                Only your display name ({currentName || 'Partner'}) is shown to{' '}
                {state.invite.ownerName}. Your email is never shared.
              </span>
            </div>

            {error && (
              <p className="rounded-xl border border-[#FF4D6D]/30 bg-[#FF4D6D]/10 px-3.5 py-2.5 text-sm text-[#FFB3C1]">
                {error}
              </p>
            )}

            <div className="flex flex-col gap-3">
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleAccept}
                className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#C6FF00] px-5 text-sm font-bold text-[#06090F] transition-transform active:scale-[0.98] disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                {busy === 'accept' ? 'Accepting...' : 'Accept Invite'}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleDecline}
                className="min-h-[48px] w-full rounded-xl border border-white/12 bg-white/5 px-5 text-sm font-semibold text-[#F4F7FB] transition-colors hover:bg-white/10 disabled:opacity-60"
              >
                {busy === 'decline' ? 'Declining...' : 'Decline'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
