import { Platform } from 'react-native';
import Constants from 'expo-constants';
import {
  nextReminderDates, type ReminderPreferences,
} from './reminderSchedule';

/**
 * Local (on-device) reminders via expo-notifications (~0.29, the Expo SDK
 * 52 line matching this app's expo ~52). Loaded lazily so unit tests and
 * web never touch the native module. Every failure mode is reported
 * honestly: unsupported platform, permission denied, or scheduling error —
 * the UI never claims a reminder exists when it does not.
 *
 * Push tokens: getExpoPushTokenAsync needs an EAS projectId
 * (app.json extra.eas.projectId), which is not configured in this repo yet;
 * without it we return {status:'unconfigured'} instead of fabricating one.
 */
interface NotificationsModule {
  getPermissionsAsync(): Promise<{ status: string; granted?: boolean }>;
  requestPermissionsAsync(): Promise<{ status: string; granted?: boolean }>;
  scheduleNotificationAsync(options: {
    content: { title: string; body: string; data?: Record<string, unknown> };
    trigger: { type: string; date: Date } | null;
  }): Promise<string>;
  cancelAllScheduledNotificationsAsync(): Promise<void>;
  getExpoPushTokenAsync(options?: { projectId?: string }): Promise<{ data: string }>;
  setNotificationHandler(handler: unknown): void;
  SchedulableTriggerInputTypes?: { DATE: string };
}

function loadModule(): NotificationsModule | null {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-notifications') as NotificationsModule;
  } catch {
    return null;
  }
}

export type ScheduleResult =
  | { status: 'scheduled'; count: number; next?: Date }
  | { status: 'disabled' }
  | { status: 'permissionDenied' }
  | { status: 'unsupported' }
  | { status: 'error'; message: string };

/**
 * Replace all scheduled local reminders with the next 7 daily reminders
 * from preferences (weekdays + quiet hours honoured by the pure logic).
 */
export async function scheduleLocalReminders(
  prefs: ReminderPreferences,
  content: { title: string; body: string },
  now = new Date(),
): Promise<ScheduleResult> {
  const dates = nextReminderDates(prefs, now, 7);
  const mod = loadModule();
  if (!mod) return { status: 'unsupported' };
  try {
    await mod.cancelAllScheduledNotificationsAsync();
    if (dates.length === 0) return { status: 'disabled' };
    const existing = await mod.getPermissionsAsync();
    const permission = existing.granted || existing.status === 'granted'
      ? existing
      : await mod.requestPermissionsAsync();
    if (!(permission.granted || permission.status === 'granted')) {
      return { status: 'permissionDenied' };
    }
    const triggerType = mod.SchedulableTriggerInputTypes?.DATE ?? 'date';
    for (const date of dates) {
      await mod.scheduleNotificationAsync({
        content: { title: content.title, body: content.body, data: { kind: 'daily-reminder' } },
        trigger: { type: triggerType, date },
      });
    }
    return { status: 'scheduled', count: dates.length, next: dates[0] };
  } catch (err) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Scheduling failed',
    };
  }
}

export type PushTokenResult =
  | { status: 'ok'; token: string; platform: 'ios' | 'android' }
  | { status: 'unconfigured'; message: string }
  | { status: 'permissionDenied' }
  | { status: 'unsupported' }
  | { status: 'error'; message: string };

export async function getPushToken(): Promise<PushTokenResult> {
  const mod = loadModule();
  if (!mod || (Platform.OS !== 'ios' && Platform.OS !== 'android')) {
    return { status: 'unsupported' };
  }
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
  const eas = (extra.eas ?? {}) as Record<string, unknown>;
  const projectId = typeof eas.projectId === 'string' ? eas.projectId : undefined;
  if (!projectId || projectId.startsWith('REPLACE_WITH')) {
    return {
      status: 'unconfigured',
      message: 'EAS projectId is not configured (app.json extra.eas.projectId), '
        + 'so no Expo push token can be issued yet.',
    };
  }
  try {
    const existing = await mod.getPermissionsAsync();
    const permission = existing.granted || existing.status === 'granted'
      ? existing
      : await mod.requestPermissionsAsync();
    if (!(permission.granted || permission.status === 'granted')) {
      return { status: 'permissionDenied' };
    }
    const token = await mod.getExpoPushTokenAsync({ projectId });
    return { status: 'ok', token: token.data, platform: Platform.OS };
  } catch (err) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Push token request failed',
    };
  }
}
