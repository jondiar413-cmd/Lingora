import {
  ApiError,
  api,
  parseAuthSession,
  payloadMessage,
  type AuthSession,
} from '../../lib/api';

/**
 * Auth endpoints (contract): POST /auth/login|register|refresh,
 * /auth/verify-email/request, /auth/password-reset/request,
 * GET /auth/oauth/:provider/status, POST /auth/otp/request|otp/verify.
 * Refresh is handled inside src/lib/api.ts (401 retry-once), not here.
 */

export interface AuthOutcome {
  /** Present only when the API actually returned tokens. */
  session: AuthSession | null;
  /** Server message, e.g. "Check your email to verify your account". */
  message?: string;
}

async function authPost(path: string, body: unknown): Promise<AuthOutcome> {
  const payload = await api.post<unknown>(path, body, { auth: false });
  return { session: parseAuthSession(payload), message: payloadMessage(payload) };
}

export const login = (email: string, password: string) =>
  authPost('/auth/login', { email: email.trim(), password });

export const register = (displayName: string, email: string, password: string) =>
  authPost('/auth/register', {
    displayName: displayName.trim(),
    email: email.trim(),
    password,
  });

/** Entry points only: the API sends the email; token entry is via the link. */
export async function requestEmailVerification(email: string): Promise<string> {
  const payload = await api.post<unknown>(
    '/auth/verify-email/request',
    { email: email.trim() },
    { auth: false },
  );
  return payloadMessage(payload) ?? 'If that account exists, a verification email is on its way.';
}

export async function requestPasswordReset(email: string): Promise<string> {
  const payload = await api.post<unknown>(
    '/auth/password-reset/request',
    { email: email.trim() },
    { auth: false },
  );
  return payloadMessage(payload) ?? 'If that account exists, a password-reset email is on its way.';
}

export type OAuthProvider = 'google' | 'apple';

export interface OAuthStatus {
  provider: OAuthProvider;
  /** true only when the API itself reports the provider as configured. */
  configured: boolean;
  /** Honest, user-facing explanation of the current state. */
  detail: string;
}

/**
 * Ask the API whether an OAuth provider is configured. We never guess:
 * unreachable API, an error status, or `configured: false` all render as
 * "not available" with the reason, and the button stays disabled. There is
 * no OAuth start/callback endpoint in the current contract, so even a
 * configured provider cannot complete a sign-in from the app yet.
 */
export async function fetchOAuthStatus(provider: OAuthProvider): Promise<OAuthStatus> {
  const label = provider === 'google' ? 'Google' : 'Apple';
  try {
    const payload = await api.get<unknown>(`/auth/oauth/${provider}/status`, { auth: false });
    const root =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    const data =
      root.data && typeof root.data === 'object'
        ? (root.data as Record<string, unknown>)
        : root;
    const configured =
      data.configured === true || data.enabled === true || data.status === 'configured';
    const message = payloadMessage(payload);
    return {
      provider,
      configured,
      detail: configured
        ? (message ?? `${label} is configured on the server, but the in-app sign-in flow is not connected yet.`)
        : (message ?? `${label} sign-in is not configured on the server yet.`),
    };
  } catch (err) {
    const detail =
      err instanceof ApiError && err.status
        ? `${label} sign-in is not available (API returned ${err.status}: ${err.message}).`
        : `${label} sign-in status could not be checked — the API is unreachable.`;
    return { provider, configured: false, detail };
  }
}

export async function requestOtp(phone: string): Promise<string> {
  const payload = await api.post<unknown>('/auth/otp/request', { phone: phone.trim() }, { auth: false });
  return payloadMessage(payload) ?? 'If OTP sign-in is configured, a code is on its way.';
}

export const verifyOtp = (phone: string, code: string) =>
  authPost('/auth/otp/verify', { phone: phone.trim(), code: code.trim() });

/** Map an unknown thrown value to a displayable auth error. */
export function authErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Invalid credentials. Check your details and try again.';
    if (err.status === 501 || err.status === 503) {
      return `This sign-in method is not configured on the server yet. (${err.message})`;
    }
    return err.message;
  }
  return 'Something went wrong. Please try again.';
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
