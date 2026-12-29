import 'dotenv/config';
import { z } from 'zod';

/**
 * Environment contract. Parsed lazily (first getEnv() call) and cached, so
 * importing a module in a unit test does not explode before the test can set
 * process.env. Fails fast with a readable list when required vars are missing.
 *
 * Secrets come ONLY from the server environment / secret manager. There is no
 * default, fallback, or hard-coded value for any secret anywhere in this app.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required (PostgreSQL connection string)'),
  REDIS_URL: z.string().optional().default(''),
  // Direct (non-pooled) Postgres URL for migrations (Neon: host without
  // "-pooler"). Runtime queries use DATABASE_URL (pooled). Optional locally.
  DIRECT_URL: z.string().optional().default(''),
  // Free single-service hosting (Render free): run BullMQ workers inside the
  // API process. Default off — paid/VPS deployment runs a separate worker.
  RUN_WORKER_IN_PROCESS: z
    .preprocess((v) => (v === 'true' ? true : v === 'false' || v === '' ? false : v), z.boolean())
    .default(false),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 chars'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 chars'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().positive().default(60 * 60 * 24 * 30),
  CORS_ORIGINS: z.string().default(''),
  // Observability / hardening (Phase 5). All optional; each integration is
  // honestly DISABLED when unset (see src/common/observability/).
  SENTRY_DSN: z.string().optional().default(''),
  SENTRY_ENVIRONMENT: z.string().optional().default(''),
  SENTRY_RELEASE: z.string().optional().default(''),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().optional().default(''),
  OTEL_SERVICE_NAME: z.string().optional().default('lingora-api'),
  // Bearer token Prometheus must present to scrape /metrics. Required in
  // production (endpoint refuses scrapes without it); optional in dev.
  METRICS_TOKEN: z.string().optional().default(''),
  // Max JSON/urlencoded request body. Media/audio uploads use multipart
  // limits in the media/speech modules, not this value.
  BODY_LIMIT_BYTES: z.coerce.number().int().positive().default(1_048_576),
  // Set only behind a trusted reverse proxy (affects req.ip / rate limits).
  TRUST_PROXY: z
    .preprocess((v) => (v === 'true' ? true : v === 'false' || v === '' ? false : v), z.boolean())
    .default(false),
  // Privacy: days between account-deletion request (soft-delete) and purge.
  ACCOUNT_DELETION_GRACE_DAYS: z.coerce.number().int().min(0).max(90).default(30),
  CONSENT_POLICY_VERSION: z.string().optional().default('2026-01-draft'),
  // AI vars are optional at boot (the API must run without AI), but all three
  // are required together for the AI gateway to serve a request.
  AI_PROVIDER: z.string().default('openai-compatible'),
  AI_API_KEY: z.string().optional().default(''),
  AI_BASE_URL: z.string().optional().default(''),
  AI_MODEL: z.string().optional().default(''),
  // Speech (STT/TTS): optional like AI; each feature is configured only when
  // its base URL + key + model are all set, otherwise endpoints return
  // 503 SPEECH_NOT_CONFIGURED. Server-side only, never shipped to clients.
  STT_PROVIDER: z.string().default('openai-compatible'),
  STT_BASE_URL: z.string().optional().default(''),
  STT_API_KEY: z.string().optional().default(''),
  STT_MODEL: z.string().optional().default(''),
  TTS_PROVIDER: z.string().default('openai-compatible'),
  TTS_BASE_URL: z.string().optional().default(''),
  TTS_API_KEY: z.string().optional().default(''),
  TTS_MODEL: z.string().optional().default(''),
  TTS_VOICE: z.string().optional().default(''),
  // Mail / SMS: 'dev-logger' (default) only logs server-side in non-production
  // and never claims delivery. Set a real provider + its credentials to send.
  MAIL_PROVIDER: z.string().default('dev-logger'),
  MAIL_FROM: z.string().optional().default(''),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().positive().optional()),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMS_PROVIDER: z.string().default('dev-logger'),
  SMS_FROM: z.string().optional().default(''),
  SMS_API_KEY: z.string().optional().default(''),
  // OAuth: provider is "configured" only when its client id (audience) is set.
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  APPLE_CLIENT_ID: z.string().optional().default(''),
  // Payments (Phase 4): every provider is optional at boot and configured only
  // when ALL of its vars are set; otherwise its endpoints return
  // 503 PAYMENTS_NOT_CONFIGURED. No fake charges/receipts are ever produced.
  // Apple App Store Server API (IAP validation + Server Notifications V2).
  APPLE_IAP_ISSUER_ID: z.string().optional().default(''),
  APPLE_IAP_KEY_ID: z.string().optional().default(''),
  APPLE_IAP_PRIVATE_KEY: z.string().optional().default(''), // .p8 PEM, server-only
  APPLE_IAP_BUNDLE_ID: z.string().optional().default(''),
  APPLE_IAP_ENVIRONMENT: z.enum(['production', 'sandbox']).default('production'),
  APPLE_IAP_PRODUCT_ID_PREMIUM: z.string().optional().default(''),
  // Google Play Developer API (subscription validation + RTDN webhooks).
  GOOGLE_PLAY_PACKAGE_NAME: z.string().optional().default(''),
  GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL: z.string().optional().default(''),
  GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY: z.string().optional().default(''),
  GOOGLE_PLAY_PRODUCT_ID_PREMIUM: z.string().optional().default(''),
  GOOGLE_PLAY_RTDN_VERIFICATION_TOKEN: z.string().optional().default(''),
  // Stripe web checkout + webhooks.
  STRIPE_SECRET_KEY: z.string().optional().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().optional().default(''),
  STRIPE_PRICE_ID_PREMIUM_MONTHLY: z.string().optional().default(''),
  STRIPE_PRICE_ID_PREMIUM_YEARLY: z.string().optional().default(''),
  STRIPE_SUCCESS_URL: z.string().optional().default(''),
  STRIPE_CANCEL_URL: z.string().optional().default(''),
});

export type Env = z.infer<typeof envSchema>;
let cached: Env | undefined;

export function getEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** Test-only: drop the cached parse after mutating process.env. */
export function resetEnvCacheForTests(): void { cached = undefined; }

export function isAiConfigured(env: Env = getEnv()): boolean {
  return Boolean(env.AI_API_KEY && env.AI_BASE_URL && env.AI_MODEL);
}

const SPEECH_PROVIDERS = new Set(['', 'openai-compatible', 'openai']);

export function isSttConfigured(env: Env = getEnv()): boolean {
  return SPEECH_PROVIDERS.has(env.STT_PROVIDER)
    && Boolean(env.STT_API_KEY && env.STT_BASE_URL && env.STT_MODEL);
}

export function isTtsConfigured(env: Env = getEnv()): boolean {
  return SPEECH_PROVIDERS.has(env.TTS_PROVIDER)
    && Boolean(env.TTS_API_KEY && env.TTS_BASE_URL && env.TTS_MODEL);
}

export function isMailConfigured(env: Env = getEnv()): boolean {
  return env.MAIL_PROVIDER !== 'dev-logger' && Boolean(env.MAIL_FROM && env.SMTP_HOST);
}
export function isSmsConfigured(env: Env = getEnv()): boolean {
  return env.SMS_PROVIDER !== 'dev-logger' && Boolean(env.SMS_API_KEY);
}
export function oauthClientId(provider: string, env: Env = getEnv()): string {
  if (provider === 'google') return env.GOOGLE_CLIENT_ID;
  if (provider === 'apple') return env.APPLE_CLIENT_ID;
  return '';
}

export type PaymentProviderId = 'apple' | 'google' | 'stripe';

export function isAppleIapConfigured(env: Env = getEnv()): boolean {
  return Boolean(env.APPLE_IAP_ISSUER_ID && env.APPLE_IAP_KEY_ID
    && env.APPLE_IAP_PRIVATE_KEY && env.APPLE_IAP_BUNDLE_ID);
}
export function isGooglePlayConfigured(env: Env = getEnv()): boolean {
  return Boolean(env.GOOGLE_PLAY_PACKAGE_NAME && env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL
    && env.GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY);
}
export function isStripeConfigured(env: Env = getEnv()): boolean {
  return Boolean(env.STRIPE_SECRET_KEY
    && (env.STRIPE_PRICE_ID_PREMIUM_MONTHLY || env.STRIPE_PRICE_ID_PREMIUM_YEARLY)
    && env.STRIPE_SUCCESS_URL && env.STRIPE_CANCEL_URL);
}
export function isPaymentProviderConfigured(provider: PaymentProviderId, env: Env = getEnv()): boolean {
  if (provider === 'apple') return isAppleIapConfigured(env);
  if (provider === 'google') return isGooglePlayConfigured(env);
  return isStripeConfigured(env);
}

export function isSentryConfigured(env: Env = getEnv()): boolean {
  return Boolean(env.SENTRY_DSN.trim());
}
export function isOtelConfigured(env: Env = getEnv()): boolean {
  return Boolean(env.OTEL_EXPORTER_OTLP_ENDPOINT.trim());
}

/**
 * Parse + validate the CORS allowlist. Wildcards and malformed origins are
 * dropped (never reflected): credentialed CORS with `*` would be a security
 * hole, so a misconfiguration fails closed to "no cross-origin access".
 */
export function corsAllowlist(env: Env = getEnv()): string[] {
  return env.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter((origin) => {
      if (!origin || origin === '*') return false;
      try {
        const url = new URL(origin);
        return (url.protocol === 'https:' || url.protocol === 'http:')
          && url.origin === origin;
      } catch {
        return false;
      }
    });
}

/** True only when explicitly enabled AND Redis exists to consume from. */
export function shouldRunWorkerInProcess(env: Env = getEnv()): boolean {
  return env.RUN_WORKER_IN_PROCESS && Boolean(env.REDIS_URL);
}
