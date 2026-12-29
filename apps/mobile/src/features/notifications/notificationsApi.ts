import { api, apiRequest } from '../../lib/api';
import { asRecord, str, tryApi, unwrapData, type ApiResult } from '../../lib/apiResult';
import { getLocalStore } from '../offline/localStore';
import {
  normalizePreferences, normalizePushState,
  type PushState, type ReminderPreferences,
} from './reminderSchedule';

/**
 * Notification preferences client:
 *   GET /notifications/preferences -> {preferences, source, push}
 *   PUT /notifications/preferences
 *   POST /notifications/push-token {token, platform, deviceId?}
 *        -> {registered, deviceId, platform, push:{provider,deliveryConfigured}}
 *   DELETE /notifications/push-token/:deviceId
 * Preferences also persist on-device so local reminders work offline /
 * signed-out; the UI labels local-only saves honestly. The push token is
 * sent to the server only and never stored in plain local storage here
 * (only the returned deviceId is kept, for rotation/unregister).
 */
export interface PreferencesResult {
  preferences: ReminderPreferences;
  push: PushState;
  serverSource?: string;
}
export interface PushRegistration {
  registered: boolean;
  deviceId?: string;
  push: PushState;
}

const LOCAL_PREFS_KEY = 'notifications.preferences.v1';
const LOCAL_DEVICE_KEY = 'notifications.pushDeviceId.v1';

export async function loadLocalPreferences(): Promise<ReminderPreferences | null> {
  try {
    const store = await getLocalStore();
    const raw = await store.getMeta(LOCAL_PREFS_KEY);
    return raw ? normalizePreferences(JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}
export async function saveLocalPreferences(prefs: ReminderPreferences): Promise<void> {
  try {
    const store = await getLocalStore();
    await store.setMeta(LOCAL_PREFS_KEY, JSON.stringify(prefs));
  } catch { /* local persistence is best-effort; UI already labels the save */ }
}
export async function loadPushDeviceId(): Promise<string | null> {
  try {
    const store = await getLocalStore();
    return await store.getMeta(LOCAL_DEVICE_KEY);
  } catch {
    return null;
  }
}
export async function savePushDeviceId(deviceId: string | null): Promise<void> {
  try {
    const store = await getLocalStore();
    await store.setMeta(LOCAL_DEVICE_KEY, deviceId);
  } catch { /* best-effort */ }
}

export const notificationsApi = {
  preferences: (): Promise<ApiResult<PreferencesResult>> =>
    tryApi(async () => {
      const payload = await api.get<unknown>('/notifications/preferences');
      const data = unwrapData(payload);
      return {
        preferences: normalizePreferences(payload),
        push: normalizePushState(payload),
        serverSource: data ? str(data.source) : undefined,
      };
    }),
  savePreferences: (prefs: ReminderPreferences): Promise<ApiResult<PreferencesResult>> =>
    tryApi(async () => {
      // Full replace = PUT (see notification-preferences.controller).
      const payload = await apiRequest<unknown>('/notifications/preferences', {
        method: 'PUT', body: prefs,
      });
      return {
        preferences: normalizePreferences(payload),
        push: normalizePushState(payload),
      };
    }),
  registerPushToken: (input: {
    token: string; platform: 'ios' | 'android' | 'web'; deviceId?: string;
  }): Promise<ApiResult<PushRegistration>> =>
    tryApi(async () => {
      const payload = await api.post<unknown>('/notifications/push-token', input);
      const data = unwrapData(payload) ?? asRecord(payload) ?? {};
      return {
        registered: data.registered === true,
        deviceId: str(data.deviceId),
        push: normalizePushState(payload),
      };
    }),
  unregisterPushToken: (deviceId: string): Promise<ApiResult<PushRegistration>> =>
    tryApi(async () => {
      const payload = await api.delete<unknown>(`/notifications/push-token/${deviceId}`);
      return { registered: false, deviceId, push: normalizePushState(payload) };
    }),
};

