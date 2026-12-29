import { HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ApiError } from '../../common/errors/api-error';
import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * Notification preferences + server push-token registration.
 *
 * Storage (no schema change): preferences live in the existing SyncRecord
 * ledger as entityType='notificationPreferences', entityId='preferences'
 * (payload = the preferences JSON, last-write-wins like other sync rows).
 * Push tokens live on the existing Device.pushToken column, which the
 * schema already reserves for exactly this. Tokens are never echoed back.
 *
 * Push delivery configuration is env-only and honest:
 *   PUSH_PROVIDER=expo            -> Expo push service (EXPO_PUSH_ACCESS_TOKEN optional)
 *   PUSH_PROVIDER=fcm             -> needs FCM_PROJECT_ID + FCM_SERVICE_ACCOUNT_JSON
 *   PUSH_PROVIDER=apns            -> needs APNS_KEY_ID + APNS_TEAM_ID + APNS_PRIVATE_KEY
 * Anything else / incomplete = deliveryConfigured:false. Registering a
 * token still stores it (so delivery can start once configured) but the
 * response says plainly that delivery is not configured yet — no fake
 * "you will receive push notifications" claim. Local (on-device) reminders
 * do not depend on this at all.
 * NOTE: these vars are read from process.env directly because
 * common/config/env.ts is owned by another workstream; fold them into the
 * env schema there when convenient. No secret value is ever returned.
 */
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM');
export const notificationPreferencesSchema = z.object({
  dailyReminder: z.object({
    enabled: z.boolean().default(true),
    time: timeSchema.default('19:00'),
    // ISO weekdays: 1 = Monday … 7 = Sunday.
    days: z.array(z.number().int().min(1).max(7)).max(7).default([1, 2, 3, 4, 5, 6, 7]),
  }).default({}),
  streakReminder: z.boolean().default(true),
  reviewReminder: z.boolean().default(true),
  achievements: z.boolean().default(true),
  community: z.boolean().default(true),
  marketing: z.boolean().default(false),
  quietHours: z.object({
    enabled: z.boolean().default(false),
    start: timeSchema.default('22:00'),
    end: timeSchema.default('08:00'),
  }).default({}),
  timezone: z.string().min(1).max(64).default('UTC'),
});
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;

export const pushTokenSchema = z.object({
  token: z.string().min(8).max(512),
  platform: z.enum(['ios', 'android', 'web']),
  deviceId: z.string().min(1).max(128).optional(),
  deviceName: z.string().max(128).optional(),
});
export type PushTokenDto = z.infer<typeof pushTokenSchema>;

export interface PushConfigState {
  provider: 'expo' | 'fcm' | 'apns' | null;
  deliveryConfigured: boolean;
}

export function pushConfigState(env: NodeJS.ProcessEnv = process.env): PushConfigState {
  const provider = (env.PUSH_PROVIDER ?? '').trim().toLowerCase();
  if (provider === 'expo') return { provider: 'expo', deliveryConfigured: true };
  if (provider === 'fcm') {
    return {
      provider: 'fcm',
      deliveryConfigured: Boolean(env.FCM_PROJECT_ID && env.FCM_SERVICE_ACCOUNT_JSON),
    };
  }
  if (provider === 'apns') {
    return {
      provider: 'apns',
      deliveryConfigured: Boolean(env.APNS_KEY_ID && env.APNS_TEAM_ID && env.APNS_PRIVATE_KEY),
    };
  }
  return { provider: null, deliveryConfigured: false };
}

export const DEFAULT_PREFERENCES: NotificationPreferences =
  notificationPreferencesSchema.parse({});

const ENTITY_TYPE = 'notificationPreferences';
const ENTITY_ID = 'preferences';

@Injectable()
export class NotificationPreferencesService {
  constructor(private readonly prisma: PrismaService) {}

  async getPreferences(userId: string) {
    const row = await this.prisma.syncRecord.findUnique({
      where: { userId_entityType_entityId: { userId, entityType: ENTITY_TYPE, entityId: ENTITY_ID } },
    });
    const parsed = row ? notificationPreferencesSchema.safeParse(row.payload) : null;
    return {
      preferences: parsed?.success ? parsed.data : DEFAULT_PREFERENCES,
      source: parsed?.success ? ('saved' as const) : ('default' as const),
      push: pushConfigState(),
    };
  }

  async updatePreferences(userId: string, dto: NotificationPreferences) {
    // Normalise weekday list (unique, sorted) before storing.
    const preferences: NotificationPreferences = {
      ...dto,
      dailyReminder: {
        ...dto.dailyReminder,
        days: [...new Set(dto.dailyReminder.days)].sort((a, b) => a - b),
      },
    };
    const now = new Date();
    await this.prisma.syncRecord.upsert({
      where: { userId_entityType_entityId: { userId, entityType: ENTITY_TYPE, entityId: ENTITY_ID } },
      create: {
        userId, entityType: ENTITY_TYPE, entityId: ENTITY_ID,
        operation: 'upsert', payload: preferences as unknown as object,
        clientUpdatedAt: now, clientVersion: 1,
      },
      update: {
        operation: 'upsert', payload: preferences as unknown as object,
        clientUpdatedAt: now, deletedAt: null,
        serverVersion: { increment: 1 },
      },
    });
    return { preferences, source: 'saved' as const, push: pushConfigState() };
  }

  /**
   * Register/rotate this device's push token. Returns the device id (so the
   * client can rotate/unregister the same row) and the honest delivery
   * state. The token itself is never returned or logged.
   */
  async registerPushToken(userId: string, dto: PushTokenDto) {
    const push = pushConfigState();
    if (dto.deviceId) {
      const updated = await this.prisma.device.updateMany({
        where: { id: dto.deviceId, userId },
        data: {
          pushToken: dto.token, platform: dto.platform,
          ...(dto.deviceName ? { name: dto.deviceName } : {}),
          lastSeenAt: new Date(),
        },
      });
      if (updated.count > 0) {
        return { registered: true, deviceId: dto.deviceId, platform: dto.platform, push };
      }
      throw new ApiError('DEVICE_NOT_FOUND', 'Device not found for this account', HttpStatus.NOT_FOUND);
    }
    const device = await this.prisma.device.create({
      data: {
        userId, platform: dto.platform, pushToken: dto.token,
        name: dto.deviceName ?? null, lastSeenAt: new Date(),
      },
      select: { id: true },
    });
    return { registered: true, deviceId: device.id, platform: dto.platform, push };
  }

  async unregisterPushToken(userId: string, deviceId: string) {
    const updated = await this.prisma.device.updateMany({
      where: { id: deviceId, userId },
      data: { pushToken: null, lastSeenAt: new Date() },
    });
    if (updated.count === 0) {
      throw new ApiError('DEVICE_NOT_FOUND', 'Device not found for this account', HttpStatus.NOT_FOUND);
    }
    return { registered: false, deviceId, push: pushConfigState() };
  }
}
