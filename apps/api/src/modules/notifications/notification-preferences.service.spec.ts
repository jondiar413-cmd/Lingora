jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

import {
  NotificationPreferencesService, notificationPreferencesSchema, pushConfigState,
} from './notification-preferences.service';

function makePrisma() {
  return {
    syncRecord: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn(async (args: unknown) => args),
    },
    device: {
      create: jest.fn(async () => ({ id: 'dev1' })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
  };
}

describe('pushConfigState (env-configured, honest)', () => {
  it('unconfigured by default', () => {
    expect(pushConfigState({})).toEqual({ provider: null, deliveryConfigured: false });
    expect(pushConfigState({ PUSH_PROVIDER: 'carrier-pigeon' }).deliveryConfigured).toBe(false);
  });
  it('expo needs only the provider flag; fcm/apns need their credentials present', () => {
    expect(pushConfigState({ PUSH_PROVIDER: 'expo' }))
      .toEqual({ provider: 'expo', deliveryConfigured: true });
    expect(pushConfigState({ PUSH_PROVIDER: 'fcm' }).deliveryConfigured).toBe(false);
    expect(pushConfigState({
      PUSH_PROVIDER: 'fcm', FCM_PROJECT_ID: 'p', FCM_SERVICE_ACCOUNT_JSON: '{}',
    }).deliveryConfigured).toBe(true);
    expect(pushConfigState({ PUSH_PROVIDER: 'apns', APNS_KEY_ID: 'k' }).deliveryConfigured)
      .toBe(false);
  });
});

describe('notification preferences schema', () => {
  it('fills defaults and validates times/weekdays', () => {
    const p = notificationPreferencesSchema.parse({});
    expect(p.dailyReminder).toEqual({ enabled: true, time: '19:00', days: [1, 2, 3, 4, 5, 6, 7] });
    expect(p.marketing).toBe(false);
    expect(() => notificationPreferencesSchema.parse({
      dailyReminder: { enabled: true, time: '25:00', days: [1] },
    })).toThrow();
    expect(() => notificationPreferencesSchema.parse({
      dailyReminder: { enabled: true, time: '19:00', days: [8] },
    })).toThrow();
  });
});

describe('NotificationPreferencesService (mocked Prisma)', () => {
  const OLD = process.env.PUSH_PROVIDER;
  afterEach(() => {
    if (OLD === undefined) delete process.env.PUSH_PROVIDER;
    else process.env.PUSH_PROVIDER = OLD;
  });

  it('returns defaults + unconfigured push when nothing saved', async () => {
    delete process.env.PUSH_PROVIDER;
    const svc = new NotificationPreferencesService(makePrisma() as never);
    const r = await svc.getPreferences('me');
    expect(r.source).toBe('default');
    expect(r.push).toEqual({ provider: null, deliveryConfigured: false });
  });

  it('round-trips saved preferences and normalises weekdays', async () => {
    const prisma = makePrisma();
    const svc = new NotificationPreferencesService(prisma as never);
    const dto = notificationPreferencesSchema.parse({
      dailyReminder: { enabled: true, time: '08:30', days: [3, 1, 3] },
      timezone: 'Asia/Tehran',
    });
    const saved = await svc.updatePreferences('me', dto);
    expect(saved.preferences.dailyReminder.days).toEqual([1, 3]);
    expect(prisma.syncRecord.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId_entityType_entityId: {
          userId: 'me', entityType: 'notificationPreferences', entityId: 'preferences',
        },
      },
    }));
    prisma.syncRecord.findUnique.mockResolvedValue({ payload: saved.preferences });
    const loaded = await svc.getPreferences('me');
    expect(loaded.source).toBe('saved');
    expect(loaded.preferences.timezone).toBe('Asia/Tehran');
  });

  it('registers a push token without echoing it, with honest delivery state', async () => {
    delete process.env.PUSH_PROVIDER;
    const prisma = makePrisma();
    const svc = new NotificationPreferencesService(prisma as never);
    const r = await svc.registerPushToken('me', {
      token: 'ExponentPushToken[test-only]', platform: 'android',
    });
    expect(r).toMatchObject({
      registered: true, deviceId: 'dev1',
      push: { provider: null, deliveryConfigured: false },
    });
    expect(JSON.stringify(r)).not.toContain('ExponentPushToken');
  });

  it('rotates an owned device token and 404s for a foreign device', async () => {
    const prisma = makePrisma();
    const svc = new NotificationPreferencesService(prisma as never);
    const r = await svc.registerPushToken('me', {
      token: 'token-12345678', platform: 'ios', deviceId: 'dev9',
    });
    expect(r.deviceId).toBe('dev9');
    prisma.device.updateMany.mockResolvedValue({ count: 0 });
    await expect(svc.registerPushToken('me', {
      token: 'token-12345678', platform: 'ios', deviceId: 'nope',
    })).rejects.toMatchObject({ code: 'DEVICE_NOT_FOUND' });
    await expect(svc.unregisterPushToken('me', 'nope'))
      .rejects.toMatchObject({ code: 'DEVICE_NOT_FOUND' });
  });
});
