import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BatteryCharging,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  Maximize2,
  Mic,
  RefreshCw,
} from 'lucide-react';
import {
  RiseUpAlarm,
  type AndroidAlarmPermissionStatus,
} from '../alarm/capacitorBridge';

const DEFAULT_STATUS: AndroidAlarmPermissionStatus = {
  notifications: false,
  exactAlarm: false,
  fullScreenIntent: false,
  camera: false,
  microphone: false,
  ignoringBatteryOptimizations: false,
};

export const AndroidPermissionsCard: React.FC = () => {
  const [status, setStatus] = useState<AndroidAlarmPermissionStatus>(DEFAULT_STATUS);
  const [checking, setChecking] = useState(true);

  const refresh = useCallback(async () => {
    setChecking(true);
    try {
      const next = await RiseUpAlarm.checkAlarmPermissions();
      setStatus(next);
    } catch {
      // Leave current state if native check fails
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);

  const items: Array<{
    key: keyof AndroidAlarmPermissionStatus;
    label: string;
    detail: string;
    icon: React.FC<{ className?: string }>;
    onFix: () => Promise<void>;
    actionLabel: string;
  }> = [
    {
      key: 'notifications',
      label: 'Notifications',
      detail: 'Needed to ring alarms and show wake-up alerts.',
      icon: Bell,
      actionLabel: 'Allow',
      onFix: async () => {
        const res = await RiseUpAlarm.requestNotificationPermission();
        if (!res.granted) {
          await RiseUpAlarm.openAppSettings();
        }
        await refresh();
      },
    },
    {
      key: 'exactAlarm',
      label: 'Exact Alarms',
      detail: 'Wakes your phone at the exact minute, even in Doze mode.',
      icon: Clock,
      actionLabel: 'Open',
      onFix: async () => {
        await RiseUpAlarm.openExactAlarmSettings();
      },
    },
    {
      key: 'fullScreenIntent',
      label: 'Full-Screen Alarm',
      detail: 'Lets the ringing screen appear over your lock screen.',
      icon: Maximize2,
      actionLabel: 'Open',
      onFix: async () => {
        await RiseUpAlarm.openFullScreenIntentSettings();
      },
    },
    {
      key: 'ignoringBatteryOptimizations',
      label: 'Unrestricted Battery',
      detail: 'Stops Android from silencing or pausing alarms overnight.',
      icon: BatteryCharging,
      actionLabel: 'Allow',
      onFix: async () => {
        await RiseUpAlarm.openBatteryOptimizationSettings();
      },
    },
    {
      key: 'camera',
      label: 'Camera',
      detail: 'Used only when checking a reading page or photo habit.',
      icon: Camera,
      actionLabel: 'Allow',
      onFix: async () => {
        const res = await RiseUpAlarm.requestCameraPermission();
        if (!res.granted) {
          await RiseUpAlarm.openAppSettings();
        }
        await refresh();
      },
    },
    {
      key: 'microphone',
      label: 'Microphone',
      detail: 'Used only for live voice checks (never recorded or saved).',
      icon: Mic,
      actionLabel: 'Allow',
      onFix: async () => {
        const res = await RiseUpAlarm.requestMicrophonePermission();
        if (!res.granted) {
          await RiseUpAlarm.openAppSettings();
        }
        await refresh();
      },
    },
  ];

  const missingCount = items.filter((item) => !status[item.key]).length;

  return (
    <section className="space-y-4 rounded-3xl border border-white/10 bg-[#0D131D] p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl font-bold tracking-tight text-[#F4F7FB]">
            Android Alarm Permissions
          </h2>
          <p className="mt-1 text-sm text-[#8FA0B8]">
            {missingCount === 0
              ? 'All alarm and habit check permissions are ready.'
              : `${missingCount} permission${missingCount === 1 ? '' : 's'} still needed for reliable lock-screen alarms and proof checks.`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void refresh();
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-semibold text-[#CBD5E1] hover:bg-white/10"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
          Check again
        </button>
      </div>

      <div className="divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#06090F]">
        {items.map((item) => {
          const granted = status[item.key];
          const Icon = item.icon;
          return (
            <div
              key={item.key}
              className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
            >
              <div className="flex min-w-0 items-start gap-3">
                <Icon
                  className={`mt-0.5 h-5 w-5 shrink-0 ${
                    granted ? 'text-[#C6FF00]' : 'text-[#FFB800]'
                  }`}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-[#F4F7FB]">{item.label}</p>
                    {granted ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#C6FF00]" />
                    ) : (
                      <AlertCircle className="h-4 w-4 shrink-0 text-[#FFB800]" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs leading-snug text-[#8FA0B8]">{item.detail}</p>
                </div>
              </div>
              {!granted && (
                <button
                  type="button"
                  onClick={() => {
                    void item.onFix();
                  }}
                  className="inline-flex min-h-[40px] shrink-0 items-center rounded-xl bg-[#C6FF00] px-3.5 text-xs font-bold text-[#06090F]"
                >
                  {item.actionLabel}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
