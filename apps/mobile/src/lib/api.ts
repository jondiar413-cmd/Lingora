import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import * as SecureStore from 'expo-secure-store';

/**
 * Typed client for the LINGORA backend (`/api/v1`).
 *
 * SECURITY: the app holds NO AI provider key. AI features call backend
 * endpoints (e.g. POST /api/v1/ai/chat) and the backend AI Gateway holds
 * provider credentials, quotas and prompt templates server-side.
 * The only config here is the public API base URL.
 *
 * Session: access + refresh tokens and the signed-in user profile live in
 * expo-secure-store (Keychain/Keystore), never in plain storage or logs.
 * On a 401 for an authenticated request we attempt exactly one
 * POST /auth/refresh (single-flight across concurrent requests) and retry
 * the original request exactly once. Auth endpoints themselves never
 * trigger a refresh, so a failed login surfaces as a plain 401.
 */
const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const ACCESS_TOKEN_KEY = 'lingora.accessToken';
const REFRESH_TOKEN_KEY = 'lingora.refreshToken';
const USER_KEY = 'lingora.user';

export type ApiErrorKind = 'network' | 'timeout' | 'http' | 'parse';

export class ApiError extends Error {
  constructor(
    public kind: ApiErrorKind,
    message: string,
    public status?: number,
    public body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface AuthUser {
  id?: string;
  email?: string;
  displayName?: string;
  role?: string;
  plan?: string;
  [key: string]: unknown;
}

export interface AuthSession {
  accessToken: string;
  refreshToken?: string;
  user?: AuthUser;
}

async function secureGet(key: string): Promise<string | null> {
  return Platform.OS === 'web' ? null : SecureStore.getItemAsync(key);
}
async function secureSet(key: string, value: string | null): Promise<void> {
  if (Platform.OS === 'web') return;
  if (value === null) await SecureStore.deleteItemAsync(key);
  else await SecureStore.setItemAsync(key, value);
}

export const tokenStore = {
  getAccessToken: () => secureGet(ACCESS_TOKEN_KEY),
  getRefreshToken: () => secureGet(REFRESH_TOKEN_KEY),
  async getUser(): Promise<AuthUser | null> {
    const raw = await secureGet(USER_KEY);
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as AuthUser) : null;
    } catch {
      return null;
    }
  },
  async setTokens(accessToken: string, refreshToken?: string): Promise<void> {
    await secureSet(ACCESS_TOKEN_KEY, accessToken);
    if (refreshToken !== undefined) await secureSet(REFRESH_TOKEN_KEY, refreshToken);
  },
  /** Persist a full session (tokens + user) so it survives app restarts. */
  async setSession(session: AuthSession): Promise<void> {
    await tokenStore.setTokens(session.accessToken, session.refreshToken);
    if (session.user !== undefined) {
      await secureSet(USER_KEY, session.user ? JSON.stringify(session.user) : null);
    }
  },
  async clear(): Promise<void> {
    await secureSet(ACCESS_TOKEN_KEY, null);
    await secureSet(REFRESH_TOKEN_KEY, null);
    await secureSet(USER_KEY, null);
  },
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Normalise the auth payloads the API may return:
 * `{accessToken, refreshToken, user}`, `{tokens:{...}, user}`,
 * `{data:{...}}`, or snake_case variants. Returns null when the payload
 * carries no access token (e.g. "verify your email" register responses) —
 * callers must show the server message instead of pretending to be signed in.
 */
export function parseAuthSession(payload: unknown): AuthSession | null {
  const root = asRecord(payload);
  if (!root) return null;
  const data = asRecord(root.data) ?? root;
  const tokens = asRecord(data.tokens) ?? data;
  const accessToken = str(tokens.accessToken) ?? str(tokens.access_token);
  if (!accessToken) return null;
  const refreshToken = str(tokens.refreshToken) ?? str(tokens.refresh_token);
  const userRecord = asRecord(data.user) ?? asRecord(root.user);
  return {
    accessToken,
    ...(refreshToken ? { refreshToken } : {}),
    ...(userRecord ? { user: userRecord as AuthUser } : {}),
  };
}

/** Human-readable message from an API payload, if it carries one. */
export function payloadMessage(payload: unknown): string | undefined {
  const root = asRecord(payload);
  if (!root) return undefined;
  const direct = str(root.message);
  if (direct) return direct;
  const data = asRecord(root.data);
  return data ? str(data.message) : undefined;
}

/** Unwrap `{data:[...]}` / `{items:[...]}` / `{results:[...]}` / bare arrays. */
export function unwrapList<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  const root = asRecord(payload);
  if (!root) return [];
  for (const key of ['data', 'items', 'results']) {
    if (Array.isArray(root[key])) return root[key] as T[];
  }
  return [];
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Multipart upload body. When set, no JSON Content-Type is forced —
   *  fetch sets the multipart boundary itself. Auth + 401 refresh apply
   *  exactly as for JSON requests. */
  formData?: FormData;
  auth?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}

async function rawRequest<T>(path: string, options: RequestOptions): Promise<T> {
  const { method = 'GET', body, auth = true, timeoutMs = 15_000 } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onExternalAbort);

  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined && !options.formData) headers['Content-Type'] = 'application/json';
    if (auth) {
      const token = await tokenStore.getAccessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }

    let response: Response;
    try {
      response = await fetch(`${API_BASE_URL}/api/v1${path.startsWith('/') ? path : `/${path}`}`, {
        method,
        headers,
        body: options.formData ?? (body === undefined ? undefined : JSON.stringify(body)),
        signal: controller.signal,
      });
    } catch (err) {
      const aborted = err instanceof Error && err.name === 'AbortError';
      throw new ApiError(
        aborted ? 'timeout' : 'network',
        aborted ? `Request timed out after ${timeoutMs}ms` : 'Network request failed (offline or server unreachable)',
      );
    }

    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try { parsed = JSON.parse(text); }
      catch { throw new ApiError('parse', 'Server returned non-JSON response', response.status, text); }
    }
    if (!response.ok) {
      throw new ApiError('http', payloadMessage(parsed) ?? `HTTP ${response.status}`, response.status, parsed);
    }
    return parsed as T;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

let refreshInFlight: Promise<boolean> | null = null;

/** Single-flight refresh: concurrent 401s share one /auth/refresh call. */
function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const refreshToken = await tokenStore.getRefreshToken();
        if (!refreshToken) return false;
        const payload = await rawRequest<unknown>('/auth/refresh', {
          method: 'POST',
          body: { refreshToken },
          auth: false,
        });
        const session = parseAuthSession(payload);
        if (!session) return false;
        // Keep the stored user if the refresh response does not repeat it.
        await tokenStore.setSession(session);
        return true;
      } catch {
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  try {
    return await rawRequest<T>(path, options);
  } catch (err) {
    const is401 = err instanceof ApiError && err.status === 401;
    const mayRefresh =
      is401 && options.auth !== false && !path.startsWith('/auth/');
    if (!mayRefresh) throw err;
    const refreshed = await refreshSession();
    if (!refreshed) {
      // Refresh token missing/expired/rejected: the session is over.
      await tokenStore.clear();
      throw err;
    }
    // Retry exactly once with the new access token; a second 401 propagates.
    return rawRequest<T>(path, options);
  }
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) => apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};

/**
 * Multipart upload (e.g. POST /speech/transcribe) reusing the same auth
 * header, single-flight 401 refresh-retry-once and error shape as JSON
 * requests. Uploads get a longer default timeout than JSON calls.
 */
export function apiUpload<T>(
  path: string,
  formData: FormData,
  options: Omit<RequestOptions, 'body' | 'formData' | 'method'> = {},
): Promise<T> {
  return apiRequest<T>(path, {
    ...options,
    method: 'POST',
    formData,
    timeoutMs: options.timeoutMs ?? 60_000,
  });
}

/** Real connectivity hook (NetInfo). `null` until the first reading arrives. */
export function useIsOnline(): boolean | null {
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setOnline(state.isConnected === true && state.isInternetReachable !== false);
    });
    return unsubscribe;
  }, []);
  return online;
}
