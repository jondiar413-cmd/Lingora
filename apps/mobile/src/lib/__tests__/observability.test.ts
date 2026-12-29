import {
  captureException, observabilityStatus, parseSentryDsn, scrubContext, scrubString,
} from '../observability';

describe('mobile observability (thin Sentry adapter)', () => {
  it('is honestly disabled when EXPO_PUBLIC_SENTRY_DSN is unset', async () => {
    // The test environment sets no DSN.
    expect(observabilityStatus()).toMatchObject({ enabled: false, reason: 'dsn_unset' });
    await expect(captureException(new Error('boom'))).resolves.toBe(false);
  });

  it('parses valid DSNs and rejects malformed ones', () => {
    expect(parseSentryDsn('https://publickey@o0.ingest.sentry.io/12345')?.ingestUrl)
      .toBe('https://o0.ingest.sentry.io/api/12345/envelope/');
    expect(parseSentryDsn('not-a-dsn')).toBeNull();
    expect(parseSentryDsn('https://o0.ingest.sentry.io/12345')).toBeNull();
  });

  it('scrubs PII and secrets from strings and context', () => {
    expect(scrubString('mail a@example.com Bearer abc.def')).not.toContain('example.com');
    expect(scrubString('mail a@example.com Bearer abc.def')).not.toContain('abc.def');
    const ctx = scrubContext({ password: 'hunter2', screen: 'home', nested: { email: 'a@example.com' } });
    expect(ctx.password).toBe('[REDACTED]');
    expect(ctx.screen).toBe('home');
    expect((ctx.nested as Record<string, unknown>).email).toBe('[REDACTED]');
  });
});
