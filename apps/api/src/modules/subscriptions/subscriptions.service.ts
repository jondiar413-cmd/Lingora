import { ForbiddenException, HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { hasEntitlement, PLANS, planById, withinQuota, type PlanId } from '@lingora/shared';
import {
  getEnv, isPaymentProviderConfigured, type PaymentProviderId,
} from '../../common/config/env';
import { ApiError } from '../../common/errors/api-error';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  deriveSubscriptionState, isEntitled, type SubscriptionState,
} from '../../common/shared-phase4';
import {
  AppleReceiptValidator, GoogleReceiptValidator, StripeBilling,
  decodeJwsPayload, paymentsNotConfigured, timingSafeStringEqual,
  verifyStripeSignature, type ReceiptValidator, type VerifiedPurchase,
} from './billing-providers';

export const verifyPurchaseSchema = z.object({
  provider: z.enum(['apple', 'google']),
  transactionId: z.string().min(1).optional(),
  purchaseToken: z.string().min(1).optional(),
  receipt: z.string().min(1).optional(),
  productId: z.string().min(1).optional(),
}).refine((v) => Boolean(v.transactionId ?? v.purchaseToken ?? v.receipt),
  'transactionId, purchaseToken, or receipt is required');
export type VerifyPurchaseDto = z.infer<typeof verifyPurchaseSchema>;

export const restoreSchema = z.object({
  provider: z.enum(['apple', 'google']),
  purchases: z.array(z.object({
    transactionId: z.string().min(1).optional(),
    purchaseToken: z.string().min(1).optional(),
    receipt: z.string().min(1).optional(),
    productId: z.string().min(1).optional(),
  })).min(1).max(20),
});
export type RestoreDto = z.infer<typeof restoreSchema>;

export const checkoutSchema = z.object({
  interval: z.enum(['monthly', 'yearly']).default('monthly'),
});
export type CheckoutDto = z.infer<typeof checkoutSchema>;

interface SubscriptionRow {
  id: string; status: string; provider: string; providerSubId: string | null;
  productId: string | null; currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null; trialEndsAt: Date | null;
  graceEndsAt: Date | null; cancelledAt: Date | null;
  cancelAtPeriodEnd: boolean; plan: { slug: string };
}

/**
 * Freemium entitlements + Phase 4 billing. Plan definitions live in
 * @lingora/shared (PLANS); lifecycle state is derived with the shared
 * deriveSubscriptionState/isEntitled (trial/active/grace/cancelled/expired).
 *
 * Payments are env-configured per provider (Apple IAP, Google Play, Stripe).
 * Unconfigured providers return 503 PAYMENTS_NOT_CONFIGURED — subscriptions
 * are created ONLY from a provider-verified purchase or a signature-verified
 * webhook, never faked.
 */
@Injectable()
export class SubscriptionsService {
  /** Overridable in tests with fake providers. */
  providers: { apple: ReceiptValidator; google: ReceiptValidator; stripe: StripeBilling } = {
    apple: new AppleReceiptValidator(),
    google: new GoogleReceiptValidator(),
    stripe: new StripeBilling(),
  };

  constructor(private readonly prisma: PrismaService) {}

  plans() {
    const env = getEnv();
    return {
      plans: PLANS,
      providers: {
        apple: {
          configured: isPaymentProviderConfigured('apple', env),
          productIdPremium: env.APPLE_IAP_PRODUCT_ID_PREMIUM || null,
        },
        google: {
          configured: isPaymentProviderConfigured('google', env),
          productIdPremium: env.GOOGLE_PLAY_PRODUCT_ID_PREMIUM || null,
        },
        stripe: {
          configured: isPaymentProviderConfigured('stripe', env),
          intervals: {
            monthly: Boolean(env.STRIPE_PRICE_ID_PREMIUM_MONTHLY),
            yearly: Boolean(env.STRIPE_PRICE_ID_PREMIUM_YEARLY),
          },
        },
      },
    };
  }

  private async latestSubscription(userId: string): Promise<SubscriptionRow | null> {
    const sub = await this.prisma.subscription.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: { plan: { select: { slug: true } } },
    });
    return (sub as SubscriptionRow | null) ?? null;
  }

  private stateOf(sub: SubscriptionRow | null): SubscriptionState {
    if (!sub) return 'none';
    return deriveSubscriptionState({
      status: sub.status, trialEndsAt: sub.trialEndsAt,
      currentPeriodEnd: sub.currentPeriodEnd, graceEndsAt: sub.graceEndsAt,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd, cancelledAt: sub.cancelledAt,
    });
  }

  async currentPlanId(userId: string): Promise<PlanId> {
    const sub = await this.latestSubscription(userId);
    if (!sub || sub.plan.slug !== 'premium') return 'free';
    return isEntitled(this.stateOf(sub)) ? 'premium' : 'free';
  }

  async me(userId: string) {
    const [sub, extra] = await Promise.all([
      this.latestSubscription(userId),
      this.prisma.entitlement.findMany({
        where: { userId, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        select: { feature: true, expiresAt: true },
      }),
    ]);
    const state = this.stateOf(sub);
    const entitled = Boolean(sub && sub.plan.slug === 'premium' && isEntitled(state));
    return {
      plan: planById(entitled ? 'premium' : 'free'),
      subscriptionState: state,
      entitled,
      subscription: sub ? {
        id: sub.id, provider: sub.provider, productId: sub.productId,
        status: sub.status, currentPeriodStart: sub.currentPeriodStart,
        currentPeriodEnd: sub.currentPeriodEnd, trialEndsAt: sub.trialEndsAt,
        graceEndsAt: sub.graceEndsAt, cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
        cancelledAt: sub.cancelledAt,
      } : null,
      extraEntitlements: extra,
    };
  }

  transactions(userId: string) {
    return this.prisma.transaction.findMany({
      where: { userId }, orderBy: { createdAt: 'desc' }, take: 100,
      select: {
        id: true, provider: true, productId: true, amountCents: true,
        currency: true, status: true, createdAt: true,
      },
    });
  }

  async assertEntitlement(userId: string, feature: string): Promise<void> {
    const planId = await this.currentPlanId(userId);
    if (hasEntitlement(planId, feature)) return;
    const granted = await this.prisma.entitlement.findFirst({
      where: { userId, feature, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    });
    if (!granted) throw new ForbiddenException(`Feature "${feature}" requires an upgrade`);
  }

  async assertWithinQuota(userId: string, limitKey: string, used: number): Promise<PlanId> {
    const planId = await this.currentPlanId(userId);
    if (!withinQuota(planId, limitKey, used)) {
      throw new ForbiddenException(`Daily quota reached for ${limitKey} on the ${planId} plan`);
    }
    return planId;
  }

  // ------------------------------------------------------------ purchasing
  private validatorFor(provider: 'apple' | 'google'): ReceiptValidator {
    const validator = this.providers[provider];
    if (!validator.isConfigured()) throw paymentsNotConfigured(provider);
    return validator;
  }

  /** Persist a provider-verified purchase; the only path that grants premium. */
  async applyVerifiedPurchase(userId: string, purchase: VerifiedPurchase) {
    const plan = await this.prisma.plan.upsert({
      where: { slug: 'premium' },
      update: {},
      create: {
        slug: 'premium', name: planById('premium').name,
        limits: planById('premium').limits as unknown as object,
        features: planById('premium').features as unknown as object,
      },
    });
    const existing = purchase.providerSubscriptionId
      ? await this.prisma.subscription.findFirst({
          where: { provider: purchase.provider, providerSubId: purchase.providerSubscriptionId },
        })
      : null;
    if (existing && existing.userId !== userId) {
      throw new ApiError(
        'RECEIPT_ALREADY_CLAIMED',
        'This purchase is already linked to another account',
        HttpStatus.CONFLICT,
      );
    }
    const data = {
      userId, planId: plan.id, status: purchase.status,
      provider: purchase.provider,
      providerSubId: purchase.providerSubscriptionId || null,
      productId: purchase.productId || null,
      currentPeriodStart: purchase.currentPeriodStart,
      currentPeriodEnd: purchase.currentPeriodEnd,
      trialEndsAt: purchase.trialEndsAt,
      graceEndsAt: purchase.graceEndsAt,
      cancelAtPeriodEnd: purchase.cancelAtPeriodEnd,
      cancelledAt: purchase.status === 'cancelled' ? new Date() : null,
    };
    const subscription = existing
      ? await this.prisma.subscription.update({ where: { id: existing.id }, data })
      : await this.prisma.subscription.create({ data });
    if (purchase.providerTransactionId) {
      await this.prisma.transaction.upsert({
        where: { providerTxnId: purchase.providerTransactionId },
        update: { status: purchase.status === 'expired' ? 'failed' : 'succeeded' },
        create: {
          userId, subscriptionId: subscription.id, provider: purchase.provider,
          providerTxnId: purchase.providerTransactionId,
          productId: purchase.productId || null,
          amountCents: purchase.amountCents ?? 0,
          currency: purchase.currency,
          status: purchase.status === 'expired' ? 'failed' : 'succeeded',
          rawReceipt: purchase.raw as unknown as object,
        },
      });
    }
    return subscription;
  }

  async verifyPurchase(userId: string, dto: VerifyPurchaseDto) {
    const purchase = await this.validatorFor(dto.provider).verify(dto);
    const subscription = await this.applyVerifiedPurchase(userId, purchase);
    return { subscription, state: this.stateOf({ ...subscription, plan: { slug: 'premium' } }) };
  }

  async restore(userId: string, dto: RestoreDto) {
    const validator = this.validatorFor(dto.provider); // 503 before any work
    const restored: unknown[] = [];
    const failures: Array<{ index: number; error: string }> = [];
    for (const [index, item] of dto.purchases.entries()) {
      try {
        const purchase = await validator.verify(item);
        restored.push(await this.applyVerifiedPurchase(userId, purchase));
      } catch (e) {
        failures.push({ index, error: e instanceof Error ? e.message : 'verification failed' });
      }
    }
    return { restored, failures, ...(await this.me(userId)) };
  }

  async checkout(userId: string, dto: CheckoutDto) {
    if (!this.providers.stripe.isConfigured()) throw paymentsNotConfigured('stripe');
    return this.providers.stripe.createCheckoutSession({ userId, interval: dto.interval });
  }

  async cancel(userId: string) {
    const sub = await this.latestSubscription(userId);
    if (!sub || !isEntitled(this.stateOf(sub))) {
      throw new ApiError('NO_ACTIVE_SUBSCRIPTION', 'No active subscription to cancel', HttpStatus.CONFLICT);
    }
    let providerCancellation: 'confirmed' | 'pending_provider' = 'pending_provider';
    if (sub.provider === 'stripe' && sub.providerSubId) {
      // Throws 503 if Stripe env was removed; we do not pretend it cancelled.
      await this.providers.stripe.cancelSubscription(sub.providerSubId);
      providerCancellation = 'confirmed';
    }
    // Apple/Google subscriptions can only be cancelled in the store UI; we
    // record the intent and keep access until the paid period ends. The
    // store webhook / next receipt verification reconciles the final state.
    const updated = await this.prisma.subscription.update({
      where: { id: sub.id },
      data: { cancelAtPeriodEnd: true, cancelledAt: new Date() },
    });
    return {
      subscription: updated, providerCancellation,
      manageInStore: sub.provider === 'apple' || sub.provider === 'google' ? sub.provider : null,
      accessUntil: sub.currentPeriodEnd,
    };
  }

  // -------------------------------------------------------------- webhooks
  /** Returns true when this (provider,eventId) was already recorded. */
  private async recordWebhookEvent(
    provider: PaymentProviderId, eventId: string, type: string, payload: unknown,
  ): Promise<boolean> {
    try {
      await this.prisma.webhookEvent.create({
        data: { provider, eventId, type, payload: payload as unknown as object },
      });
      return false;
    } catch (e) {
      if ((e as { code?: string })?.code === 'P2002') return true;
      throw e;
    }
  }

  private async finishWebhookEvent(
    provider: PaymentProviderId, eventId: string,
    status: 'processed' | 'ignored' | 'failed',
  ): Promise<void> {
    await this.prisma.webhookEvent.updateMany({
      where: { provider, eventId }, data: { status, processedAt: new Date() },
    });
  }

  async handleStripeWebhook(rawBody: Buffer | undefined, signature: string | undefined) {
    const env = getEnv();
    if (!env.STRIPE_WEBHOOK_SECRET) throw paymentsNotConfigured('stripe');
    if (!rawBody || !verifyStripeSignature(rawBody, signature, env.STRIPE_WEBHOOK_SECRET)) {
      throw new ApiError('INVALID_WEBHOOK_SIGNATURE', 'Stripe webhook signature verification failed', HttpStatus.BAD_REQUEST);
    }
    const event = JSON.parse(rawBody.toString('utf8')) as Record<string, any>;
    const eventId = String(event.id ?? '');
    const type = String(event.type ?? 'unknown');
    if (!eventId) throw new ApiError('INVALID_WEBHOOK', 'Stripe event has no id', HttpStatus.BAD_REQUEST);
    if (await this.recordWebhookEvent('stripe', eventId, type, event)) {
      return { received: true, duplicate: true };
    }
    try {
      const object = event.data?.object ?? {};
      const isSubscriptionEvent = type.startsWith('customer.subscription.')
        || type === 'checkout.session.completed' || type === 'invoice.paid';
      if (!isSubscriptionEvent) {
        await this.finishWebhookEvent('stripe', eventId, 'ignored');
        return { received: true, duplicate: false, ignored: true };
      }
      const subscriptionId = type === 'checkout.session.completed'
        ? String(object.subscription ?? '')
        : type === 'invoice.paid'
          ? String(object.subscription ?? '')
          : String(object.id ?? '');
      const userId = String(object.metadata?.userId ?? object.client_reference_id ?? '');
      const existing = subscriptionId
        ? await this.prisma.subscription.findFirst({
            where: { provider: 'stripe', providerSubId: subscriptionId },
          })
        : null;
      const ownerId = userId || existing?.userId;
      if (!ownerId || !subscriptionId) {
        await this.finishWebhookEvent('stripe', eventId, 'ignored');
        return { received: true, duplicate: false, ignored: true };
      }
      const statusMap: Record<string, VerifiedPurchase['status']> = {
        active: 'active', trialing: 'trialing', past_due: 'past_due',
        canceled: 'cancelled', cancelled: 'cancelled',
        unpaid: 'expired', incomplete_expired: 'expired', incomplete: 'past_due',
      };
      const rawStatus = type === 'checkout.session.completed' || type === 'invoice.paid'
        ? 'active' : String(object.status ?? 'active');
      await this.applyVerifiedPurchase(ownerId, {
        provider: 'stripe',
        providerSubscriptionId: subscriptionId,
        providerTransactionId: type === 'invoice.paid' ? String(object.id ?? eventId) : eventId,
        productId: String(object.items?.data?.[0]?.price?.id ?? object.plan?.id ?? ''),
        status: statusMap[rawStatus] ?? 'active',
        currentPeriodStart: object.current_period_start
          ? new Date(Number(object.current_period_start) * 1000) : null,
        currentPeriodEnd: object.current_period_end
          ? new Date(Number(object.current_period_end) * 1000) : null,
        trialEndsAt: object.trial_end ? new Date(Number(object.trial_end) * 1000) : null,
        graceEndsAt: null,
        cancelAtPeriodEnd: Boolean(object.cancel_at_period_end),
        amountCents: typeof object.amount_paid === 'number' ? object.amount_paid : null,
        currency: String(object.currency ?? 'usd').toUpperCase(),
        raw: event,
      });
      await this.finishWebhookEvent('stripe', eventId, 'processed');
      return { received: true, duplicate: false };
    } catch (e) {
      await this.finishWebhookEvent('stripe', eventId, 'failed').catch(() => undefined);
      throw e;
    }
  }

  /**
   * App Store Server Notifications V2. Structure + idempotency are in place,
   * but entitlement is NOT granted from the notification until x5c chain
   * verification against Apple's root CA is implemented — the client
   * verify/restore path (App Store Server API) is the granting path.
   */
  async handleAppleWebhook(body: { signedPayload?: string }) {
    if (!this.providers.apple.isConfigured()) throw paymentsNotConfigured('apple');
    if (!body?.signedPayload) {
      throw new ApiError('INVALID_WEBHOOK', 'signedPayload is required', HttpStatus.BAD_REQUEST);
    }
    const payload = decodeJwsPayload(body.signedPayload);
    const eventId = String(payload.notificationUUID ?? '');
    const type = String(payload.notificationType ?? 'unknown');
    if (!eventId) throw new ApiError('INVALID_WEBHOOK', 'notificationUUID is required', HttpStatus.BAD_REQUEST);
    if (await this.recordWebhookEvent('apple', eventId, type, payload)) {
      return { received: true, duplicate: true };
    }
    await this.finishWebhookEvent('apple', eventId, 'ignored');
    return {
      received: true, duplicate: false, ignored: true,
      reason: 'Recorded for reconciliation; entitlement is granted via receipt verification, not notifications, until JWS chain verification is enabled.',
    };
  }

  /**
   * Google Play RTDN (Pub/Sub push). The shared verification token gates the
   * endpoint, and the purchase token is re-verified against the Play
   * Developer API before anything is applied.
   */
  async handleGoogleWebhook(body: Record<string, any>, verificationToken: string | undefined) {
    const env = getEnv();
    if (!env.GOOGLE_PLAY_RTDN_VERIFICATION_TOKEN || !this.providers.google.isConfigured()) {
      throw paymentsNotConfigured('google');
    }
    if (!verificationToken
      || !timingSafeStringEqual(verificationToken, env.GOOGLE_PLAY_RTDN_VERIFICATION_TOKEN)) {
      throw new ApiError('INVALID_WEBHOOK_SIGNATURE', 'RTDN verification token mismatch', HttpStatus.BAD_REQUEST);
    }
    const messageId = String(body?.message?.messageId ?? '');
    let notification: Record<string, any> = {};
    try {
      notification = JSON.parse(
        Buffer.from(String(body?.message?.data ?? ''), 'base64').toString('utf8'),
      ) as Record<string, any>;
    } catch {
      throw new ApiError('INVALID_WEBHOOK', 'RTDN message data is not valid JSON', HttpStatus.BAD_REQUEST);
    }
    const eventId = messageId || String(notification.eventTimeMillis ?? '');
    const subscriptionNotification = notification.subscriptionNotification ?? {};
    const type = `subscription.${String(subscriptionNotification.notificationType ?? 'unknown')}`;
    if (!eventId) throw new ApiError('INVALID_WEBHOOK', 'RTDN messageId is required', HttpStatus.BAD_REQUEST);
    if (await this.recordWebhookEvent('google', eventId, type, notification)) {
      return { received: true, duplicate: true };
    }
    const purchaseToken = String(subscriptionNotification.purchaseToken ?? '');
    const existing = purchaseToken
      ? await this.prisma.subscription.findFirst({
          where: { provider: 'google', providerSubId: purchaseToken },
        })
      : null;
    if (!purchaseToken || !existing) {
      await this.finishWebhookEvent('google', eventId, 'ignored');
      return { received: true, duplicate: false, ignored: true };
    }
    const purchase = await this.providers.google.verify({ purchaseToken });
    await this.applyVerifiedPurchase(existing.userId, purchase);
    await this.finishWebhookEvent('google', eventId, 'processed');
    return { received: true, duplicate: false };
  }
}
