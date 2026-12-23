import { isNativeAndroid } from '../lib/runtimeConfig';
import { CapacitorAlarmEngine } from './capacitorAlarmEngine';
import type { AlarmEngine } from './types';
import { WebAlarmEngine } from './webAlarmEngine';

export * from './types';
export * from './schedule';

let singletonEngine: AlarmEngine | null = null;

/**
 * Returns the active platform AlarmEngine.
 * - On web/PWA: uses WebAlarmEngine (open-app scheduler + Web Audio).
 * - On Capacitor Android: uses CapacitorAlarmEngine (native AlarmManager, foreground service,
 *   full-screen lockscreen notification, and reboot recovery).
 */
export function getAlarmEngine(): AlarmEngine {
  if (!singletonEngine) {
    singletonEngine = isNativeAndroid() ? new CapacitorAlarmEngine() : new WebAlarmEngine();
  }
  return singletonEngine;
}
