import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import { AlarmClock, BarChart3, Home, Plus, Settings, Users } from 'lucide-react';
import { getAlarmEngine, type AlarmTriggerPayload } from './alarm';
import { RiseUpAlarm } from './alarm/capacitorBridge';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeScreen } from './components/HomeScreen';
import { OfflineBanner } from './components/OfflineBanner';
import { OnboardingScreen } from './components/OnboardingScreen';
import { PartnerInviteScreen } from './components/PartnerInviteScreen';
import { PartnerScreen } from './components/PartnerScreen';
import { ProgressScreen } from './components/ProgressScreen';
import { RingingScreen } from './components/RingingScreen';
import { SetAlarmScreen } from './components/SetAlarmScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { SignInScreen } from './components/SignInScreen';
import { auth, isFirestoreOfflineError, testFirestoreConnection } from './lib/firebase';
import { formatAuthErrorMessage, signInWithGoogle, signOutEverywhere } from './lib/googleAuth';
import { isNativeAndroid } from './lib/runtimeConfig';
import {
  createAlarm,
  createCustomHabit,
  DEFAULT_USER_SETTINGS,
  deleteAlarm,
  deleteCustomHabit,
  fetchRecentWakeLogs,
  fetchUserProfile,
  recordWakeOutcome,
  saveOnboardingProfile,
  saveUserSettings,
  subscribeCustomHabits,
  subscribeUserAlarms,
  subscribeUserSettings,
  subscribeUserStats,
  toggleAlarmEnabled,
  updateAlarm,
  updateCustomHabit,
  type AlarmInput,
  type CustomHabitInput,
} from './lib/firestoreService';
import {
  computeNextDueDeadlineAtMs,
  fetchPartnerDays,
  getLocalDateKey,
  reconcileMissedAlarms,
  recordPartnerDayResult,
  subscribeMyPartnerSummary,
  subscribePartnersIFollow,
} from './lib/partnerService';
import type {
  AlarmRecord,
  AlarmTone,
  AppScreen,
  AwakeBehavior,
  BuiltInHabitId,
  CustomHabitRecord,
  PartnerDayRecord,
  PartnerSummaryRecord,
  UserProfile,
  UserSettings,
  UserStats,
  WakeLogRecord,
  WakeMethod,
} from './types/riseup';

const PENDING_INVITE_STORAGE_KEY = 'riseup_pending_invite_token';

function readInitialInviteToken(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('invite')?.trim();
    if (fromUrl) {
      window.sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    return window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function RiseUpShell() {
  const alarmEngine = useMemo(() => getAlarmEngine(), []);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profileLoading, setProfileLoading] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [profileRetryTick, setProfileRetryTick] = useState(0);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [alarms, setAlarms] = useState<AlarmRecord[]>([]);
  const [alarmsLoaded, setAlarmsLoaded] = useState(false);
  const [customHabits, setCustomHabits] = useState<CustomHabitRecord[]>([]);
  const [settings, setSettings] = useState<UserSettings>({
    userId: '',
    ...DEFAULT_USER_SETTINGS,
  });

  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() =>
    readInitialInviteToken()
  );
  const [myPartnerSummary, setMyPartnerSummary] = useState<PartnerSummaryRecord | null>(null);
  const [myPartnerDays, setMyPartnerDays] = useState<PartnerDayRecord[]>([]);
  const [followedPartners, setFollowedPartners] = useState<PartnerSummaryRecord[]>([]);
  const [wakeLogs, setWakeLogs] = useState<WakeLogRecord[]>([]);
  const [progressLoading, setProgressLoading] = useState(false);

  const [screen, setScreen] = useState<AppScreen>('home');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingAlarm, setEditingAlarm] = useState<AlarmRecord | null>(null);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [activeTrigger, setActiveTrigger] = useState<AlarmTriggerPayload | null>(null);

  const activeTriggerRef = useRef<AlarmTriggerPayload | null>(null);
  const settingsRef = useRef<UserSettings>(settings);
  const customHabitsRef = useRef<CustomHabitRecord[]>(customHabits);
  const lastReconcileKeyRef = useRef<string>('');

  const clearPendingInvite = useCallback(() => {
    setPendingInviteToken(null);
    try {
      window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
      const url = new URL(window.location.href);
      if (url.searchParams.has('invite')) {
        url.searchParams.delete('invite');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore storage/history failures
    }
  }, []);

  useEffect(() => {
    activeTriggerRef.current = activeTrigger;
  }, [activeTrigger]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    customHabitsRef.current = customHabits;
  }, [customHabits]);

  // Startup Firestore connectivity verification
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setProfile(null);
        setProfileLoadError(null);
        setStats(null);
        setAlarms([]);
        setAlarmsLoaded(false);
        setCustomHabits([]);
        setMyPartnerSummary(null);
        setMyPartnerDays([]);
        setFollowedPartners([]);
        setWakeLogs([]);
        lastReconcileKeyRef.current = '';
        setSettings({ userId: '', ...DEFAULT_USER_SETTINGS });
        setActiveTrigger(null);
        alarmEngine.stopRinging();
      }
    });
    return unsub;
  }, [alarmEngine]);

  // Load user profile when signed in
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    setProfileLoading(true);
    setProfileLoadError(null);
    fetchUserProfile(user.uid)
      .then((loaded) => {
        if (!cancelled) {
          setProfile(loaded);
          setProfileLoadError(null);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (isFirestoreOfflineError(err)) {
          setProfileLoadError(
            'Could not reach your account because your connection is offline. Check your internet and tap Retry.'
          );
        } else {
          console.error(err);
          setProfileLoadError('Could not load your account right now. Please tap Retry.');
        }
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user, profileRetryTick]);

  // Automatically retry loading profile when the browser reconnects
  useEffect(() => {
    if (!profileLoadError) return;
    const handleOnline = () => {
      setProfileRetryTick((t) => t + 1);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [profileLoadError]);

  // Live subscriptions for alarms, stats, settings & custom habits once onboarding is complete
  const uid = user?.uid ?? null;
  const onboardingComplete = Boolean(profile?.onboardingComplete);

  useEffect(() => {
    if (!authReady || !uid || !onboardingComplete) return;
    const unsubStats = subscribeUserStats(uid, (nextStats) => setStats(nextStats));
    const unsubAlarms = subscribeUserAlarms(uid, (nextAlarms) => {
      setAlarms(nextAlarms);
      setAlarmsLoaded(true);
    });
    const unsubSettings = subscribeUserSettings(uid, (nextSettings) => setSettings(nextSettings));
    const unsubCustomHabits = subscribeCustomHabits(uid, (nextHabits) =>
      setCustomHabits(nextHabits)
    );
    const unsubMySummary = subscribeMyPartnerSummary(uid, (nextSummary) =>
      setMyPartnerSummary(nextSummary)
    );
    const unsubFollowed = subscribePartnersIFollow(uid, (nextList) =>
      setFollowedPartners(nextList)
    );
    return () => {
      unsubStats();
      unsubAlarms();
      unsubSettings();
      unsubCustomHabits();
      unsubMySummary();
      unsubFollowed();
    };
  }, [authReady, uid, onboardingComplete]);

  const refreshMyPartnerDays = useCallback(async () => {
    if (!uid || !myPartnerSummary) {
      setMyPartnerDays([]);
      return;
    }
    try {
      const days = await fetchPartnerDays(uid, 30);
      setMyPartnerDays(days);
    } catch {
      // Ignore transient offline reads
    }
  }, [uid, myPartnerSummary]);

  const refreshProgressData = useCallback(async () => {
    if (!uid) return;
    setProgressLoading(true);
    try {
      const [logs, days] = await Promise.all([
        fetchRecentWakeLogs(uid, 120),
        myPartnerSummary ? fetchPartnerDays(uid, 30) : Promise.resolve<PartnerDayRecord[]>([]),
      ]);
      setWakeLogs(logs);
      if (myPartnerSummary) {
        setMyPartnerDays(days);
      }
    } catch {
      // Ignore transient offline reads
    } finally {
      setProgressLoading(false);
    }
  }, [uid, myPartnerSummary]);

  useEffect(() => {
    if (screen === 'progress' && uid && onboardingComplete) {
      void refreshProgressData();
    }
  }, [screen, uid, onboardingComplete, refreshProgressData]);

  // Spark-plan missed-alarm reconciliation: runs on open & whenever alarm schedule changes
  const alarmsSignature = useMemo(
    () =>
      alarms
        .map((a) => `${a.id}:${a.time}:${a.days.join(',')}:${a.enabled ? 1 : 0}`)
        .join('|'),
    [alarms]
  );

  useEffect(() => {
    if (!uid || !onboardingComplete || !alarmsLoaded || !myPartnerSummary) return;
    const todayKey = getLocalDateKey();
    const runKey = `${todayKey}|${alarmsSignature}|${stats?.streak ?? 0}|${profile?.displayName ?? ''}`;
    if (lastReconcileKeyRef.current === runKey) return;
    lastReconcileKeyRef.current = runKey;

    let cancelled = false;
    reconcileMissedAlarms({
      uid,
      displayName: profile?.displayName ?? user?.displayName ?? 'Riser',
      alarms,
      stats,
      summary: myPartnerSummary,
    })
      .then((days) => {
        if (!cancelled) setMyPartnerDays(days);
      })
      .catch(() => {
        lastReconcileKeyRef.current = '';
      });

    return () => {
      cancelled = true;
    };
  }, [
    uid,
    onboardingComplete,
    alarmsLoaded,
    myPartnerSummary,
    alarmsSignature,
    alarms,
    stats,
    profile?.displayName,
    user?.displayName,
  ]);

  // Keep alarm engine synchronized and listening (and schedule native Android alarms)
  useEffect(() => {
    alarmEngine.syncAlarms(alarms, { vibrateEnabled: settings.vibrateEnabled });
  }, [alarmEngine, alarms, settings.vibrateEnabled]);

  // On native Android, request notification permission once after onboarding
  const androidPermPromptedRef = useRef(false);
  useEffect(() => {
    if (!isNativeAndroid() || !uid || !onboardingComplete || androidPermPromptedRef.current) {
      return;
    }
    androidPermPromptedRef.current = true;
    void RiseUpAlarm.requestNotificationPermission().catch(() => {});
  }, [uid, onboardingComplete]);

  const enrichTriggerPayload = useCallback(
    (payload: AlarmTriggerPayload): AlarmTriggerPayload => {
      const currentSettings = settingsRef.current;
      const custom =
        payload.habit === 'custom'
          ? customHabitsRef.current.find((h) => h.id === payload.customHabitId)
          : undefined;
      return {
        ...payload,
        customHabitName: custom?.name ?? payload.customHabitName,
        customHabitNotes: custom?.notes ?? payload.customHabitNotes,
        customProofType:
          payload.habit === 'custom' ? custom?.proofType ?? 'timer' : undefined,
        steps: custom?.steps ?? payload.steps ?? [],
        sources: custom?.sources ?? payload.sources ?? [],
        stepsSource: custom?.stepsSource ?? payload.stepsSource,
        volume: payload.volume ?? currentSettings.alarmVolume ?? 100,
        vibrateEnabled: currentSettings.vibrateEnabled ?? true,
        // Snapshot awakeBehavior when alarm starts so changes apply from the NEXT alarm
        awakeBehavior: currentSettings.awakeBehavior ?? 'keep_ringing',
      };
    },
    []
  );

  useEffect(() => {
    if (!uid || !onboardingComplete) return;
    alarmEngine.start((rawPayload) => {
      if (activeTriggerRef.current) return;
      const payload = enrichTriggerPayload(rawPayload);
      setActiveTrigger(payload);
      void alarmEngine.startRinging(payload.tone, {
        volume: payload.volume,
        vibrateEnabled: payload.vibrateEnabled,
      });
    });
    return () => {
      alarmEngine.stop();
    };
  }, [alarmEngine, uid, onboardingComplete, enrichTriggerPayload]);

  const handleUnlockAudio = useCallback(async () => {
    await alarmEngine.unlockAudio();
    setAudioUnlocked(true);
  }, [alarmEngine]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await handleUnlockAudio();
      await signInWithGoogle();
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err));
    }
  };

  const handleSignOut = async () => {
    alarmEngine.stopRinging();
    setActiveTrigger(null);
    await signOutEverywhere();
  };

  const handleOnboardingComplete = async (data: {
    displayName: string;
    goals: string[];
    selectedHabits: BuiltInHabitId[];
  }) => {
    if (!user) return;
    await handleUnlockAudio();
    const saved = await saveOnboardingProfile({
      uid: user.uid,
      email: user.email ?? '',
      displayName: data.displayName,
      goals: data.goals,
      selectedHabits: data.selectedHabits,
      existingProfile: profile,
    });
    setProfile(saved);
  };

  const handleSaveSettings = async (next: {
    awakeBehavior: AwakeBehavior;
    alarmVolume: number;
    vibrateEnabled: boolean;
  }) => {
    if (!user) return;
    await saveUserSettings(user.uid, next);
  };

  const handleCreateCustomHabit = async (input: CustomHabitInput) => {
    if (!user) throw new Error('Please sign in first.');
    return createCustomHabit(user.uid, input);
  };

  const handleUpdateCustomHabit = async (habitId: string, input: CustomHabitInput) => {
    if (!user) return;
    await updateCustomHabit(user.uid, habitId, input);
  };

  const handleDeleteCustomHabit = async (habitId: string) => {
    if (!user) return;
    await deleteCustomHabit(user.uid, habitId);
  };

  const handleSaveAlarm = async (input: AlarmInput, alarmId?: string) => {
    if (!user) return;
    await handleUnlockAudio();
    if (alarmId) {
      await updateAlarm(user.uid, alarmId, input);
    } else {
      await createAlarm(user.uid, input);
    }
  };

  const handleDeleteAlarm = async (alarmId: string) => {
    if (!user) return;
    await deleteAlarm(user.uid, alarmId);
  };

  const handleToggleAlarm = async (alarm: AlarmRecord) => {
    if (!user) return;
    await handleUnlockAudio();
    await toggleAlarmEnabled(user.uid, alarm.id, !alarm.enabled);
  };

  const handlePreviewTone = async (tone: AlarmTone, volume?: number) => {
    await alarmEngine.previewTone(tone, volume ?? settings.alarmVolume);
    setAudioUnlocked(true);
  };

  const handleTestRing = (alarm?: AlarmRecord) => {
    void handleUnlockAudio();
    const defaultHabit: BuiltInHabitId = profile?.selectedHabits[0] ?? 'read';
    const target: AlarmRecord = alarm ?? {
      id: 'manual-test',
      userId: user?.uid ?? 'local',
      time: `${String(new Date().getHours()).padStart(2, '0')}:${String(
        new Date().getMinutes()
      ).padStart(2, '0')}`,
      days: [],
      habit: defaultHabit,
      label: 'Quick Test',
      tone: 'baby_cry',
      volume: settings.alarmVolume,
      enabled: true,
    };
    const custom =
      target.habit === 'custom'
        ? customHabits.find((h) => h.id === target.customHabitId)
        : undefined;
    alarmEngine.triggerNow(target, true, {
      customHabitName: custom?.name ?? target.customHabitName,
      customHabitNotes: custom?.notes,
      customProofType:
        target.habit === 'custom' ? custom?.proofType ?? 'timer' : undefined,
      steps: custom?.steps ?? [],
      sources: custom?.sources ?? [],
      stepsSource: custom?.stepsSource,
      volume: target.volume ?? settings.alarmVolume,
      vibrateEnabled: settings.vibrateEnabled,
      awakeBehavior: settings.awakeBehavior,
    });
  };

  const handleFinishWakeOutcome = async (
    outcome: 'success' | 'missed',
    durationSeconds: number,
    methodOverride?: WakeMethod
  ) => {
    const trigger = activeTriggerRef.current;
    alarmEngine.stopRinging();

    if (user && trigger && !trigger.isTest) {
      const method: WakeMethod =
        outcome === 'success' ? methodOverride ?? 'quick_checkin' : 'emergency_stop';
      await recordWakeOutcome({
        uid: user.uid,
        alarmId: trigger.alarmId,
        habit: trigger.habit,
        customHabitName: trigger.customHabitName,
        outcome,
        method,
        durationSeconds,
        currentStats: stats,
      });

      setWakeLogs((prev) => [
        {
          id: `local-${Date.now()}`,
          userId: user.uid,
          alarmId: trigger.alarmId,
          habit: trigger.habit,
          customHabitName: trigger.customHabitName,
          outcome,
          method,
          durationSeconds,
          createdAt: new Date(),
        },
        ...prev,
      ]);

      const matched = alarms.find((a) => a.id === trigger.alarmId);
      if (matched && matched.days.length === 0 && matched.enabled) {
        await toggleAlarmEnabled(user.uid, matched.id, false);
      }

      if (myPartnerSummary) {
        const todayKey = getLocalDateKey();
        const result = outcome === 'success' ? 'success' : 'emergency_stop';
        const nextStreak = outcome === 'success' ? (stats?.streak ?? 0) + 1 : 0;
        const settledDays: PartnerDayRecord[] = [
          { ownerId: user.uid, date: todayKey, result },
          ...myPartnerDays.filter((d) => d.date !== todayKey),
        ];
        const nextDueDeadlineAtMs = computeNextDueDeadlineAtMs(
          alarms.map((a) =>
            matched && matched.id === a.id && matched.days.length === 0
              ? { ...a, enabled: false }
              : a
          ),
          settledDays,
          Date.now()
        );
        try {
          await recordPartnerDayResult({
            uid: user.uid,
            displayName: profile?.displayName ?? user.displayName ?? 'Riser',
            dateKey: todayKey,
            result,
            currentStreak: nextStreak,
            nextDueDeadlineAtMs,
          });
          setMyPartnerDays(settledDays.sort((a, b) => b.date.localeCompare(a.date)));
        } catch {
          // Never interrupt wake-up completion if partner summary sync fails offline
        }
      }
    }

    window.setTimeout(() => {
      setActiveTrigger(null);
      setScreen('home');
    }, 1800);
  };

  const openNewAlarmEditor = () => {
    setEditingAlarm(null);
    setEditorOpen(true);
    setScreen('alarms');
  };

  const openEditAlarmEditor = (alarm: AlarmRecord) => {
    setEditingAlarm(alarm);
    setEditorOpen(true);
    setScreen('alarms');
  };

  // Loading gate
  if (!authReady || (user && profileLoading)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#06090F] text-[#F4F7FB]">
        <span className="font-display text-4xl font-bold tracking-tight text-[#C6FF00]">
          RiseUp
        </span>
        <p className="mt-2 text-sm text-[#8FA0B8]">Loading your alarms...</p>
      </div>
    );
  }

  // Screen 1: Sign in with Google
  if (!user) {
    return (
      <>
        <SignInScreen onSignIn={handleSignIn} error={authError} />
        <OfflineBanner />
      </>
    );
  }

  // Partner invite preview screen (shown right after Google Sign-In, even before onboarding)
  if (pendingInviteToken) {
    return (
      <>
        <PartnerInviteScreen
          token={pendingInviteToken}
          currentUid={user.uid}
          currentName={profile?.displayName ?? user.displayName ?? 'Partner'}
          onAccepted={() => {
            clearPendingInvite();
            setScreen('partner');
          }}
          onDismiss={clearPendingInvite}
        />
        <OfflineBanner />
      </>
    );
  }

  // Offline/error gate when profile cannot be loaded (prevents falsely showing Onboarding)
  if (profileLoadError && !profile) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#06090F] px-6 text-center text-[#F4F7FB]">
        <span className="font-display text-3xl font-bold tracking-tight text-[#C6FF00]">
          RiseUp
        </span>
        <p className="mt-4 max-w-sm text-sm leading-relaxed text-[#CBD5E1]">
          {profileLoadError}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setProfileRetryTick((t) => t + 1)}
            className="min-h-[48px] rounded-xl bg-[#C6FF00] px-6 text-sm font-bold text-[#06090F] transition-transform active:scale-[0.97]"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={() => {
              void handleSignOut();
            }}
            className="min-h-[48px] rounded-xl border border-white/15 bg-white/5 px-5 text-sm font-semibold text-[#CBD5E1] hover:bg-white/10"
          >
            Sign out
          </button>
        </div>
        <OfflineBanner />
      </div>
    );
  }

  // Screen 2: Onboarding (name, goals, habits)
  if (!profile || !profile.onboardingComplete) {
    return (
      <>
        <OnboardingScreen
          initialName={profile?.displayName ?? user.displayName ?? ''}
          onComplete={handleOnboardingComplete}
          onSignOut={handleSignOut}
        />
        <OfflineBanner />
      </>
    );
  }

  const defaultHabit: BuiltInHabitId = profile.selectedHabits[0] ?? 'read';

  return (
    <div className="flex min-h-screen flex-col bg-[#06090F] text-[#F4F7FB]">
      {/* Desktop 3-zone top bar */}
      <header className="sticky top-0 z-30 border-b border-white/8 bg-[#06090F]/85 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-5 lg:px-10">
          {/* Zone 1: Single-line wordmark */}
          <button
            type="button"
            onClick={() => setScreen('home')}
            className="font-display text-2xl font-bold tracking-tight text-[#F4F7FB] whitespace-nowrap shrink-0"
          >
            RiseUp
          </button>

          {/* Zone 2: Clean concise nav links (desktop) */}
          <nav className="hidden items-center gap-8 md:flex" aria-label="Primary">
            <button
              type="button"
              onClick={() => setScreen('home')}
              className={`min-h-[44px] text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                screen === 'home'
                  ? 'text-[#C6FF00]'
                  : 'text-[#8FA0B8] hover:text-[#F4F7FB]'
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => setScreen('alarms')}
              className={`min-h-[44px] text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                screen === 'alarms'
                  ? 'text-[#C6FF00]'
                  : 'text-[#8FA0B8] hover:text-[#F4F7FB]'
              }`}
            >
              Alarms
            </button>
            <button
              type="button"
              onClick={() => setScreen('progress')}
              className={`min-h-[44px] text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                screen === 'progress'
                  ? 'text-[#C6FF00]'
                  : 'text-[#8FA0B8] hover:text-[#F4F7FB]'
              }`}
            >
              Progress
            </button>
            <button
              type="button"
              onClick={() => setScreen('partner')}
              className={`min-h-[44px] text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                screen === 'partner'
                  ? 'text-[#C6FF00]'
                  : 'text-[#8FA0B8] hover:text-[#F4F7FB]'
              }`}
            >
              Partner
            </button>
            <button
              type="button"
              onClick={() => setScreen('settings')}
              className={`min-h-[44px] text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                screen === 'settings'
                  ? 'text-[#C6FF00]'
                  : 'text-[#8FA0B8] hover:text-[#F4F7FB]'
              }`}
            >
              Settings
            </button>
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openNewAlarmEditor}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#C6FF00] px-4 text-sm font-bold text-[#06090F] transition-transform active:scale-[0.97] whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4 shrink-0" />
              New Alarm
            </button>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-28 pt-8 md:pb-14 lg:px-10 lg:pt-10">
        {screen === 'home' && (
          <HomeScreen
            profile={profile}
            stats={stats}
            alarms={alarms}
            customHabits={customHabits}
            audioUnlocked={audioUnlocked}
            onUnlockAudio={handleUnlockAudio}
            onToggleAlarm={handleToggleAlarm}
            onOpenNewAlarm={openNewAlarmEditor}
            onEditAlarm={openEditAlarmEditor}
            onTestRing={handleTestRing}
          />
        )}
        {screen === 'alarms' && (
          <SetAlarmScreen
            alarms={alarms}
            customHabits={customHabits}
            defaultHabit={defaultHabit}
            defaultVolume={settings.alarmVolume}
            editingAlarm={editingAlarm}
            editorOpen={editorOpen}
            onOpenCreate={() => {
              setEditingAlarm(null);
              setEditorOpen(true);
            }}
            onOpenEdit={(alarm) => {
              setEditingAlarm(alarm);
              setEditorOpen(true);
            }}
            onCloseEditor={() => {
              setEditorOpen(false);
              setEditingAlarm(null);
            }}
            onSaveAlarm={handleSaveAlarm}
            onDeleteAlarm={handleDeleteAlarm}
            onToggleAlarm={handleToggleAlarm}
            onPreviewTone={handlePreviewTone}
            onTestRing={handleTestRing}
            onCreateCustomHabit={handleCreateCustomHabit}
            onUpdateCustomHabit={handleUpdateCustomHabit}
            onDeleteCustomHabit={handleDeleteCustomHabit}
          />
        )}
        {screen === 'progress' && (
          <ProgressScreen
            stats={stats}
            alarms={alarms}
            wakeLogs={wakeLogs}
            partnerDays={myPartnerDays}
            loading={progressLoading}
            onRefresh={refreshProgressData}
          />
        )}
        {screen === 'partner' && (
          <PartnerScreen
            uid={user.uid}
            displayName={profile.displayName}
            stats={stats}
            alarms={alarms}
            mySummary={myPartnerSummary}
            myDays={myPartnerDays}
            followedSummaries={followedPartners}
            onRefreshMyDays={refreshMyPartnerDays}
          />
        )}
        {screen === 'settings' && (
          <SettingsScreen
            profile={profile}
            settings={settings}
            customHabits={customHabits}
            onSaveSettings={handleSaveSettings}
            onPreviewVolume={handlePreviewTone}
            onCreateHabit={handleCreateCustomHabit}
            onUpdateHabit={handleUpdateCustomHabit}
            onDeleteHabit={handleDeleteCustomHabit}
            onSignOut={handleSignOut}
          />
        )}
      </main>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Bottom navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-white/10 bg-[#06090F]/92 backdrop-blur-md pb-safe md:hidden"
      >
        <div className="grid h-16 grid-cols-5">
          <button
            type="button"
            onClick={() => setScreen('home')}
            className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium ${
              screen === 'home' ? 'text-[#C6FF00]' : 'text-[#8FA0B8]'
            }`}
          >
            <Home className="h-5 w-5" />
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={() => setScreen('alarms')}
            className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium ${
              screen === 'alarms' ? 'text-[#C6FF00]' : 'text-[#8FA0B8]'
            }`}
          >
            <AlarmClock className="h-5 w-5" />
            <span>Alarms</span>
          </button>
          <button
            type="button"
            onClick={() => setScreen('progress')}
            className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium ${
              screen === 'progress' ? 'text-[#C6FF00]' : 'text-[#8FA0B8]'
            }`}
          >
            <BarChart3 className="h-5 w-5" />
            <span>Progress</span>
          </button>
          <button
            type="button"
            onClick={() => setScreen('partner')}
            className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium ${
              screen === 'partner' ? 'text-[#C6FF00]' : 'text-[#8FA0B8]'
            }`}
          >
            <Users className="h-5 w-5" />
            <span>Partner</span>
          </button>
          <button
            type="button"
            onClick={() => setScreen('settings')}
            className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium ${
              screen === 'settings' ? 'text-[#C6FF00]' : 'text-[#8FA0B8]'
            }`}
          >
            <Settings className="h-5 w-5" />
            <span>Settings</span>
          </button>
        </div>
      </nav>

      {/* Full-screen Ringing takeover */}
      {activeTrigger && (
        <RingingScreen
          trigger={activeTrigger}
          displayName={profile.displayName}
          onUnlockSound={handleUnlockAudio}
          onStopSoundNow={() => alarmEngine.stopRinging()}
          onRestartSound={() =>
            alarmEngine.startRinging(activeTrigger.tone, {
              volume: activeTrigger.volume,
              vibrateEnabled: activeTrigger.vibrateEnabled,
            })
          }
          onFinishSuccess={(dur, method) => handleFinishWakeOutcome('success', dur, method)}
          onFinishEmergencyStop={(dur) => handleFinishWakeOutcome('missed', dur)}
        />
      )}

      <OfflineBanner />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RiseUpShell />
    </ErrorBoundary>
  );
}
