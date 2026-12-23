import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface NativeAlarmPayload {
  id: string;
  time: string;
  days: number[];
  habit: string;
  customHabitId?: string;
  customHabitName?: string;
  label: string;
  tone: string;
  volume: number;
  vibrateEnabled: boolean;
  enabled: boolean;
}

export interface NativeTriggerEvent {
  alarmId?: string;
  time?: string;
  habit?: string;
  customHabitId?: string;
  customHabitName?: string;
  label?: string;
  tone?: string;
  volume?: number;
  vibrateEnabled?: boolean;
  triggeredAt?: number;
  isTest?: boolean;
}

export interface AndroidAlarmPermissionStatus {
  notifications: boolean;
  exactAlarm: boolean;
  fullScreenIntent: boolean;
  camera: boolean;
  microphone: boolean;
  ignoringBatteryOptimizations: boolean;
}

export interface RiseUpAlarmNativePlugin {
  syncAlarms(options: { alarms: NativeAlarmPayload[] }): Promise<void>;
  startRinging(options: {
    alarmId?: string;
    label?: string;
    tone?: string;
    volume?: number;
    vibrateEnabled?: boolean;
  }): Promise<void>;
  stopRinging(): Promise<void>;
  setVolume(options: { volume: number }): Promise<void>;
  getPendingTrigger(): Promise<{ trigger: NativeTriggerEvent | null }>;
  clearPendingTrigger(): Promise<void>;
  checkAlarmPermissions(): Promise<AndroidAlarmPermissionStatus>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  requestCameraPermission(): Promise<{ granted: boolean }>;
  requestMicrophonePermission(): Promise<{ granted: boolean }>;
  openExactAlarmSettings(): Promise<void>;
  openFullScreenIntentSettings(): Promise<void>;
  openBatteryOptimizationSettings(): Promise<void>;
  openAppSettings(): Promise<void>;
  addListener(
    eventName: 'alarmTriggered',
    listenerFunc: (event: NativeTriggerEvent) => void
  ): Promise<PluginListenerHandle>;
}

export const RiseUpAlarm = registerPlugin<RiseUpAlarmNativePlugin>('RiseUpAlarm');
