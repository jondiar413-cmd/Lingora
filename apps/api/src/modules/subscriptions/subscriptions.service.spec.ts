jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));
jest.mock('@lingora/shared', () => ({
  PLANS: [
    { id: 'free', name: 'Free', limits: { aiMessagesPerDay: 20 }, features: ['core-courses'] },
    { id: 'premium', name: 'Premium', limits: { aiMessagesPerDay: 1000 }, features: ['core-courses', 'exam-simulations'] },
  ],
  planById: (id: string) => (id === 'premium'
    ? { id: 'premium', name: 'Premium', limits: {}, features: ['exam-simulations'] }
    : { id: 'free', name: 'Free', limits: {}, features: [] }),
  hasEntitlement: (plan: string, feature: string) => plan === 'premium' && feature === 'exam-simulations',
  withinQuota: () => true,
  // Planned Phase 4 shared lifecycle helpers (reference behaviour).
  deriveSubscriptionState: (i: any) => {
    const now = Date.now();
    if (!i.status) return 'none';
    if (i.status === 'trialing') return 'trial';
    if (i.status === 'past_due' || i.status === 'grace') {
      return i.graceEndsAt && new Date(i.graceEndsAt).getTime() > now ? 'grace' : 'expired';
    }
    if (i.status === 'cancelled') {
      return i.currentPeriodEnd && new Date(i.currentPeriodEnd).getTime() > now ? 'cancelled_active' : 'expired';
    }
    if (i.status === 'active') {
      if (i.currentPeriodEnd && new Date(i.currentPeriodEnd).getTime() <= now) return 'expired';
      return (i.cancelledAt || i.cancelAtPeriodEnd) ? 'cancelled_active' : 'active';
    }
    return 'expired';
  },
  isEntitled: (s: string) => ['trial', 'active', 'grace', 'cancelled_active'].includes(s),
}), { virtual: false });

process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-chars-long';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars!!';

import { createHmac } from 'node:crypto';
import { resetEnvCacheForTests } from '../../common/config/env';
import { SubscriptionsService } from './subscriptions.service';
import { verifyStripeSignature } from './billing-providers';

const DAY = 86_400_000;
function makePrisma() {
  return {
    subscription: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(async ({ data }: any) => ({ id: 'sub1', ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: 'sub1', ...data })),
    },
    plan: { upsert: jest.fn(async () => ({ id: 'plan-premium', slug: 'premium' })) },
    entitlement: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
    transaction: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn(async ({ create }: any) => ({ id: 'txn1', ...create })),
    },
    webhookEvent: {
      create: jest.fn(async ({ data }: any) => ({ id: 'wh1', ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
}
const subRow = (over: Record<string, unknown> = {}) => ({
  id: 'sub1', status: 'active', provider: 'apple', providerSubId: 'orig-1',
  productId: 'premium.monthly', currentPeriodStart: new Date(Date.now() - DAY),
  currentPeriodEnd: new Date(Date.now() + 30 * DAY), trialEndsAt: null,
  graceEndsAt: null, cancelledAt: null, cancelAtPeriodEnd: false,
  plan: { slug: 'premium' }, ...over,
});

beforeEach(() => {
  for (const key of Object.keys(process.env)) {
    if (/^(APPLE_IAP|GOOGLE_PLAY|STRIPE)_/.test(key)) delete process.env[key];
  }
  resetEnvCacheForTests();
});

describe('lifecycle / entitlements', () => {
  it('grace period keeps entitlement; expired grace drops to free', async () => {
    const prisma = makePrisma();
    const svc = new SubscriptionsService(prisma as never);
    prisma.subscription.findFirst.mockResolvedValue(subRow({
      status: 'past_due', graceEndsAt: new Date(Date.now() + DAY),
      currentPeriodEnd: new Date(Date.now() - DAY),
    }));
    await expect(svc.me('me')).resolves.toMatchObject({
      subscriptionState: 'grace', entitled: true, plan: { id: 'premium' },
    });
    prisma.subscription.findFirst.mockResolvedValue(subRow({
      status: 'past_due', graceEndsAt: new Date(Date.now() - DAY),
      currentPeriodEnd: new Date(Date.now() - 2 * DAY),
    }));
    await expect(svc.currentPlanId('me')).resolves.toBe('free');
  });

  it('cancelled-but-paid-up stays premium until period end', async () => {
    const prisma = makePrisma();
    prisma.subscription.findFirst.mockResolvedValue(subRow({ cancelAtPeriodEnd: true }));
    const svc = new SubscriptionsService(prisma as never);
    await expect(svc.me('me')).resolves.toMatchObject({
      subscriptionState: 'cancelled_active', entitled: true,
    });
  });
});

describe('unconfigured providers are honest 503s', () => {
  it('verify/restore/checkout/webhooks throw PAYMENTS_NOT_CONFIGURED', async () => {
    const svc = new SubscriptionsService(makePrisma() as never);
    await expect(svc.verifyPurchase('me', { provider: 'apple', transactionId: 't1' }))
      .rejects.toMatchObject({ code: 'PAYMENTS_NOT_CONFIGURED' });
    await expect(svc.restore('me', { provider: 'google', purchases: [{ purchaseToken: 'x' }] }))
      .rejects.toMatchObject({ code: 'PAYMENTS_NOT_CONFIGURED' });
    await expect(svc.checkout('me', { interval: 'monthly' }))
      .rejects.toMatchObject({ code: 'PAYMENTS_NOT_CONFIGURED' });
    await expect(svc.handleStripeWebhook(Buffer.from('{}'), 't=1,v1=x'))
      .rejects.toMatchObject({ code: 'PAYMENTS_NOT_CONFIGURED' });
    await expect(svc.handleAppleWebhook({ signedPayload: 'a.b.c' }))
      .rejects.toMatchObject({ code: 'PAYMENTS_NOT_CONFIGURED' });
    await expect(svc.handleGoogleWebhook({}, 'token'))
      .rejects.toMatchObject({ code: 'PAYMENTS_NOT_CONFIGURED' });
    expect(svc.plans().providers).toMatchObject({
      apple: { configured: false }, google: { configured: false }, stripe: { configured: false },
    });
  });
});

describe('verified purchase + restore', () => {
  it('applies only provider-verified purchases and records the transaction', async () => {
    const prisma = makePrisma();
    const svc = new SubscriptionsService(prisma as never);
    svc.providers.apple = {
      provider: 'apple', isConfigured: () => true,
      verify: jest.fn(async () => ({
        provider: 'apple' as const, providerSubscriptionId: 'orig-1',
        providerTransactionId: 'txn-1', productId: 'premium.monthly',
        status: 'active' as const, currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * DAY),
        trialEndsAt: null, graceEndsAt: null, cancelAtPeriodEnd: false,
        amountCents: 999, currency: 'USD', raw: {},
      })),
    };
    const result = await svc.verifyPurchase('me', { provider: 'apple', transactionId: 'txn-1' });
    expect(result.state).toBe('active');
    expect(prisma.subscription.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ provider: 'apple', providerSubId: 'orig-1' }),
    }));
    expect(prisma.transaction.upsert).toHaveBeenCalled();
  });

  it('rejects a receipt already claimed by another account', async () => {
    const prisma = makePrisma();
    prisma.subscription.findFirst.mockResolvedValue({ id: 'sub9', userId: 'someone-else' });
    const svc = new SubscriptionsService(prisma as never);
    await expect(svc.applyVerifiedPurchase('me', {
      provider: 'google', providerSubscriptionId: 'token-1',
      providerTransactionId: 'order-1', productId: 'premium',
      status: 'active', currentPeriodStart: null, currentPeriodEnd: null,
      trialEndsAt: null, graceEndsAt: null, cancelAtPeriodEnd: false,
      amountCents: null, currency: 'USD', raw: {},
    })).rejects.toMatchObject({ code: 'RECEIPT_ALREADY_CLAIMED' });
  });
});

describe('Stripe webhooks', () => {
  const secret = 'whsec_test';
  function signed(body: string): string {
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
    return `t=${t},v1=${v1}`;
  }
  beforeEach(() => {
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    resetEnvCacheForTests();
  });

  it('signature verification accepts valid and rejects tampered/old', () => {
    const body = '{"id":"evt_1"}';
    expect(verifyStripeSignature(body, signed(body), secret)).toBe(true);
    expect(verifyStripeSignature('{"id":"evt_2"}', signed(body), secret)).toBe(false);
    const oldT = Math.floor(Date.now() / 1000) - 3600;
    const oldSig = `t=${oldT},v1=${createHmac('sha256', secret).update(`${oldT}.${body}`).digest('hex')}`;
    expect(verifyStripeSignature(body, oldSig, secret)).toBe(false);
  });

  it('processes a subscription event once; redelivery is a duplicate', async () => {
    const prisma = makePrisma();
    const svc = new SubscriptionsService(prisma as never);
    const body = JSON.stringify({
      id: 'evt_1', type: 'customer.subscription.updated',
      data: { object: {
        id: 'sub_stripe_1', status: 'active', cancel_at_period_end: false,
        current_period_start: Math.floor(Date.now() / 1000),
        current_period_end: Math.floor((Date.now() + 30 * DAY) / 1000),
        metadata: { userId: 'me' },
        items: { data: [{ price: { id: 'price_1' } }] },
      } },
    });
    await expect(svc.handleStripeWebhook(Buffer.from(body), signed(body)))
      .resolves.toEqual({ received: true, duplicate: false });
    expect(prisma.subscription.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ provider: 'stripe', providerSubId: 'sub_stripe_1' }),
    }));

    prisma.webhookEvent.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    await expect(svc.handleStripeWebhook(Buffer.from(body), signed(body)))
      .resolves.toEqual({ received: true, duplicate: true });
  });

  it('rejects bad signatures without recording the event', async () => {
    const prisma = makePrisma();
    const svc = new SubscriptionsService(prisma as never);
    await expect(svc.handleStripeWebhook(Buffer.from('{}'), 't=1,v1=bad'))
      .rejects.toMatchObject({ code: 'INVALID_WEBHOOK_SIGNATURE' });
    expect(prisma.webhookEvent.create).not.toHaveBeenCalled();
  });
});
