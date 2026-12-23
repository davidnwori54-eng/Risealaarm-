import { WebAlarmEngine } from './webAlarmEngine';
import type { AlarmEngine } from './types';

export * from './types';
export * from './schedule';

let singletonEngine: AlarmEngine | null = null;

/**
 * Returns the active platform AlarmEngine.
 * Future Capacitor integration: detect Capacitor.isNativePlatform() here
 * and return a CapacitorAlarmEngine implementing the same AlarmEngine contract.
 */
export function getAlarmEngine(): AlarmEngine {
  if (!singletonEngine) {
    singletonEngine = new WebAlarmEngine();
  }
  return singletonEngine;
}
