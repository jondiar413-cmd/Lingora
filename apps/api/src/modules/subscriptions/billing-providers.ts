import { createHmac, createSign, timingSafeEqual } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import {
  getEnv, isAppleIapConfigured, isGooglePlayConfigured, isStripeConfigured,
  type Env, type PaymentProviderId,
} from '../../common/config/env';
import { ApiError } from '../../common/errors/api-error';

/**
 * Payment provider interfaces. Every provider is env-configured; when its
 * env vars are absent the provider throws 503 PAYMENTS_NOT_CONFIGURED and
 * NOTHING is faked — no receipts, charges, or entitlements are invented.
 * When configured, verification calls the provider's real API and surfaces
 * provider failures as 502 PAYMENT_PROVIDER_ERROR.
 */

export interface VerifiedPurchase {
  provider: PaymentProviderId;
  /** Stable provider subscription id (originalTransactionId / purchase token / sub id). */
  providerSubscriptionId: string;
  providerTransactionId: string;
  productId: string;
  status: 'active' | 'trialing' | 'past_due' | 'grace' | 'cancelled' | 'expired';
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  trialEndsAt: Date | null;
  graceEndsAt: Date | null;
  cancelAtPeriodEnd: boolean;
  amountCents: number | null;
  currency: string;
  raw: unknown;
}

export interface ReceiptValidator {
  readonly provider: PaymentProviderId;
  isConfigured(): boolean;
  /** Apple: transactionId; Google: purchaseToken; Stripe: subscriptionId. */
  verify(input: { receipt?: string; transactionId?: string; purchaseToken?: string; productId?: string }): Promise<VerifiedPurchase>;
}

export function paymentsNotConfigured(provider: PaymentProviderId): ApiError {
  return new ApiError(
    'PAYMENTS_NOT_CONFIGURED',
    `Payments provider "${provider}" is not configured on the server`,
    HttpStatus.SERVICE_UNAVAILABLE,
  );
}

function providerError(provider: PaymentProviderId, detail: string): ApiError {
  return new ApiError('PAYMENT_PROVIDER_ERROR', `${provider} verification failed: ${detail}`, HttpStatus.BAD_GATEWAY);
}

function pem(value: string): string {
  return value.includes('\\n') ? value.replace(/\\n/g, '\n') : value;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

/** Sign a JWT with a PEM private key (ES256 for Apple, RS256 for Google). */
export function signJwt(
  header: Record<string, unknown>, payload: Record<string, unknown>,
  privateKeyPem: string, algorithm: 'ES256' | 'RS256',
): string {
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signer = createSign(algorithm === 'ES256' ? 'SHA256' : 'RSA-SHA256');
  signer.update(signingInput);
  const signature = algorithm === 'ES256'
    ? signer.sign({ key: privateKeyPem, dsaEncoding: 'ieee-p1363' })
    : signer.sign(privateKeyPem);
  return `${signingInput}.${base64url(signature)}`;
}

// --------------------------------------------------------------------- Apple
export class AppleReceiptValidator implements ReceiptValidator {
  readonly provider = 'apple' as const;
  constructor(private readonly env: Env = getEnv()) {}
  isConfigured(): boolean { return isAppleIapConfigured(this.env); }

  async verify(input: { transactionId?: string; receipt?: string }): Promise<VerifiedPurchase> {
    if (!this.isConfigured()) throw paymentsNotConfigured('apple');
    const transactionId = input.transactionId ?? input.receipt;
    if (!transactionId) throw providerError('apple', 'transactionId is required');
    const now = Math.floor(Date.now() / 1000);
    const token = signJwt(
      { alg: 'ES256', kid: this.env.APPLE_IAP_KEY_ID, typ: 'JWT' },
      {
        iss: this.env.APPLE_IAP_ISSUER_ID, iat: now, exp: now + 600,
        aud: 'appstoreconnect-v1', bid: this.env.APPLE_IAP_BUNDLE_ID,
      },
      pem(this.env.APPLE_IAP_PRIVATE_KEY), 'ES256',
    );
    const host = this.env.APPLE_IAP_ENVIRONMENT === 'sandbox'
      ? 'https://api.storekit-sandbox.itunes.apple.com'
      : 'https://api.storekit.itunes.apple.com';
    const res = await fetch(`${host}/inApps/v1/transactions/${encodeURIComponent(transactionId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).catch((e: Error) => { throw providerError('apple', e.message); });
    if (!res.ok) throw providerError('apple', `App Store Server API returned ${res.status}`);
    const body = await res.json() as { signedTransactionInfo?: string };
    if (!body.signedTransactionInfo) throw providerError('apple', 'missing signedTransactionInfo');
    // The JWS payload is decoded here; full x5c chain verification against
    // Apple's root CA must be enabled before production use (see README).
    const payload = decodeJwsPayload(body.signedTransactionInfo);
    return appleTransactionToPurchase(payload);
  }
}

export function decodeJwsPayload(jws: string): Record<string, any> {
  const parts = jws.split('.');
  if (parts.length !== 3) throw providerError('apple', 'malformed JWS');
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, any>;
  } catch {
    throw providerError('apple', 'unparseable JWS payload');
  }
}

export function appleTransactionToPurchase(tx: Record<string, any>): VerifiedPurchase {
  const expires = tx.expiresDate ? new Date(Number(tx.expiresDate)) : null;
  const expired = expires !== null && expires <= new Date();
  return {
    provider: 'apple',
    providerSubscriptionId: String(tx.originalTransactionId ?? tx.transactionId ?? ''),
    providerTransactionId: String(tx.transactionId ?? ''),
    productId: String(tx.productId ?? ''),
    status: tx.revocationDate ? 'expired' : expired ? 'expired'
      : tx.offerType === 1 ? 'trialing' : 'active',
    currentPeriodStart: tx.purchaseDate ? new Date(Number(tx.purchaseDate)) : null,
    currentPeriodEnd: expires,
    trialEndsAt: tx.offerType === 1 ? expires : null,
    graceEndsAt: null,
    cancelAtPeriodEnd: false,
    amountCents: typeof tx.price === 'number' ? Math.round(tx.price / 10) : null,
    currency: String(tx.currency ?? 'USD'),
    raw: tx,
  };
}

// -------------------------------------------------------------------- Google
export class GoogleReceiptValidator implements ReceiptValidator {
  readonly provider = 'google' as const;
  constructor(private readonly env: Env = getEnv()) {}
  isConfigured(): boolean { return isGooglePlayConfigured(this.env); }

  private async accessToken(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const assertion = signJwt(
      { alg: 'RS256', typ: 'JWT' },
      {
        iss: this.env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL,
        scope: 'https://www.googleapis.com/auth/androidpublisher',
        aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
      },
      pem(this.env.GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY), 'RS256',
    );
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion,
      }),
    }).catch((e: Error) => { throw providerError('google', e.message); });
    if (!res.ok) throw providerError('google', `OAuth token request returned ${res.status}`);
    const body = await res.json() as { access_token?: string };
    if (!body.access_token) throw providerError('google', 'missing access token');
    return body.access_token;
  }

  async verify(input: { purchaseToken?: string; receipt?: string }): Promise<VerifiedPurchase> {
    if (!this.isConfigured()) throw paymentsNotConfigured('google');
    const purchaseToken = input.purchaseToken ?? input.receipt;
    if (!purchaseToken) throw providerError('google', 'purchaseToken is required');
    const token = await this.accessToken();
    const url = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'
      + `${encodeURIComponent(this.env.GOOGLE_PLAY_PACKAGE_NAME)}/purchases/subscriptionsv2/tokens/`
      + encodeURIComponent(purchaseToken);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      .catch((e: Error) => { throw providerError('google', e.message); });
    if (!res.ok) throw providerError('google', `Play Developer API returned ${res.status}`);
    const body = await res.json() as Record<string, any>;
    return googleSubscriptionToPurchase(body, purchaseToken);
  }
}

export function googleSubscriptionToPurchase(body: Record<string, any>, purchaseToken: string): VerifiedPurchase {
  const lineItem = Array.isArray(body.lineItems) ? body.lineItems[0] ?? {} : {};
  const state = String(body.subscriptionState ?? '');
  const status: VerifiedPurchase['status'] =
    state.includes('IN_GRACE_PERIOD') ? 'grace'
    : state.includes('ON_HOLD') ? 'past_due'
    : state.includes('CANCELED') ? 'cancelled'
    : state.includes('EXPIRED') ? 'expired'
    : lineItem.offerDetails?.basePlanId ? 'active' : 'active';
  return {
    provider: 'google',
    providerSubscriptionId: purchaseToken,
    providerTransactionId: String(body.latestOrderId ?? purchaseToken),
    productId: String(lineItem.productId ?? ''),
    status,
    currentPeriodStart: body.startTime ? new Date(body.startTime) : null,
    currentPeriodEnd: lineItem.expiryTime ? new Date(lineItem.expiryTime) : null,
    trialEndsAt: null,
    graceEndsAt: status === 'grace' && lineItem.expiryTime ? new Date(lineItem.expiryTime) : null,
    cancelAtPeriodEnd: status === 'cancelled',
    amountCents: null,
    currency: 'USD',
    raw: body,
  };
}

// -------------------------------------------------------------------- Stripe
export interface StripeCheckoutInput {
  userId: string;
  interval: 'monthly' | 'yearly';
}

export class StripeBilling {
  readonly provider = 'stripe' as const;
  constructor(private readonly env: Env = getEnv()) {}
  isConfigured(): boolean { return isStripeConfigured(this.env); }
  isWebhookConfigured(): boolean { return Boolean(this.env.STRIPE_WEBHOOK_SECRET); }

  priceId(interval: 'monthly' | 'yearly'): string {
    return interval === 'yearly'
      ? this.env.STRIPE_PRICE_ID_PREMIUM_YEARLY
      : this.env.STRIPE_PRICE_ID_PREMIUM_MONTHLY;
  }

  async createCheckoutSession(input: StripeCheckoutInput): Promise<{ checkoutUrl: string; sessionId: string }> {
    if (!this.isConfigured()) throw paymentsNotConfigured('stripe');
    const price = this.priceId(input.interval);
    if (!price) throw paymentsNotConfigured('stripe');
    const form = new URLSearchParams({
      mode: 'subscription',
      'line_items[0][price]': price,
      'line_items[0][quantity]': '1',
      success_url: this.env.STRIPE_SUCCESS_URL,
      cancel_url: this.env.STRIPE_CANCEL_URL,
      client_reference_id: input.userId,
      'metadata[userId]': input.userId,
      'subscription_data[metadata][userId]': input.userId,
    });
    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form,
    }).catch((e: Error) => { throw providerError('stripe', e.message); });
    if (!res.ok) throw providerError('stripe', `Checkout session creation returned ${res.status}`);
    const body = await res.json() as { id?: string; url?: string };
    if (!body.id || !body.url) throw providerError('stripe', 'missing checkout session url');
    return { checkoutUrl: body.url, sessionId: body.id };
  }

  async cancelSubscription(providerSubscriptionId: string): Promise<void> {
    if (!this.isConfigured()) throw paymentsNotConfigured('stripe');
    const res = await fetch(
      `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(providerSubscriptionId)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.env.STRIPE_SECRET_KEY}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ cancel_at_period_end: 'true' }),
      },
    ).catch((e: Error) => { throw providerError('stripe', e.message); });
    if (!res.ok) throw providerError('stripe', `Subscription cancel returned ${res.status}`);
  }
}

/**
 * Verify a Stripe webhook signature (t=...,v1=... HMAC-SHA256 over
 * `${t}.${rawBody}`) with a 5-minute tolerance. Pure + unit-tested.
 */
export function verifyStripeSignature(
  rawBody: Buffer | string, signatureHeader: string | undefined,
  secret: string, nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!signatureHeader || !secret) return false;
  const parts = Object.fromEntries(
    signatureHeader.split(',').map((p) => {
      const [k, ...rest] = p.split('=');
      return [k.trim(), rest.join('=')];
    }),
  );
  const timestamp = Number(parts.t);
  if (!Number.isFinite(timestamp) || Math.abs(nowSeconds - timestamp) > 300) return false;
  const expected = createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody.toString()}`).digest('hex');
  const given = parts.v1 ?? '';
  if (given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
