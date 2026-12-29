/**
 * CMS -> LINGORA API client (browser fetch from Client Components).
 *
 * Auth (Phase 2): POST /api/v1/auth/login returns an access token + user
 * (with role). The token is kept in `sessionStorage` — deliberately NOT
 * localStorage, so it dies with the tab — and sent as
 * `Authorization: Bearer …` on every API call.
 *
 * SECURITY NOTE / known tradeoff: sessionStorage is readable by any JS on
 * the page, so an XSS bug could exfiltrate the token. The stronger design
 * is an httpOnly cookie set by a Next route-handler proxy (BFF) so the
 * browser never sees the token; that is the recommended hardening step
 * before public deployment. Until then: keep the CMS behind your own
 * network/VPN, keep token lifetimes short server-side, and never put
 * secrets in NEXT_PUBLIC_* variables (only the public API URL lives there).
 * Role gating in the UI is cosmetic — the API enforces RBAC; a `viewer`
 * sees mutations disabled here and would get 403 from the API regardless.
 */

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000").replace(/\/$/, "");

const TOKEN_KEY = "lingora.cms.accessToken";
const USER_KEY = "lingora.cms.user";

export interface CmsUser {
  id?: string;
  email?: string;
  displayName?: string;
  /** e.g. viewer | author | reviewer | editor | admin | learner */
  role?: string;
  plan?: string;
  [key: string]: unknown;
}

export interface CmsSession {
  accessToken: string;
  user: CmsUser | null;
}

export const sessionStore = {
  get(): CmsSession | null {
    if (typeof window === "undefined") return null;
    const accessToken = window.sessionStorage.getItem(TOKEN_KEY);
    if (!accessToken) return null;
    let user: CmsUser | null = null;
    try {
      const raw = window.sessionStorage.getItem(USER_KEY);
      user = raw ? (JSON.parse(raw) as CmsUser) : null;
    } catch {
      user = null;
    }
    return { accessToken, user };
  },
  set(session: CmsSession): void {
    if (typeof window === "undefined") return;
    window.sessionStorage.setItem(TOKEN_KEY, session.accessToken);
    if (session.user) window.sessionStorage.setItem(USER_KEY, JSON.stringify(session.user));
    else window.sessionStorage.removeItem(USER_KEY);
  },
  clear(): void {
    if (typeof window === "undefined") return;
    window.sessionStorage.removeItem(TOKEN_KEY);
    window.sessionStorage.removeItem(USER_KEY);
  },
};

/** Viewers (and learners, if they somehow sign in) are read-only in the CMS. */
export function canMutate(user: CmsUser | null): boolean {
  const role = (user?.role ?? "").toLowerCase();
  return role !== "" && role !== "viewer" && role !== "learner";
}

export class CmsApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "CmsApiError";
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function payloadMessage(payload: unknown): string | undefined {
  const root = asRecord(payload);
  if (!root) return undefined;
  if (typeof root.message === "string" && root.message) return root.message;
  const data = asRecord(root.data);
  return data && typeof data.message === "string" ? data.message : undefined;
}

/** Unwrap `{data:[...]}` / `{items:[...]}` / bare arrays. */
export function unwrapList<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  const root = asRecord(payload);
  if (!root) return [];
  for (const key of ["data", "items", "results"]) {
    if (Array.isArray(root[key])) return root[key] as T[];
  }
  return [];
}

export async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const { method = "GET", body, auth = true } = options;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth) {
    const session = sessionStore.get();
    if (session) headers.Authorization = `Bearer ${session.accessToken}`;
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/v1${path.startsWith("/") ? path : `/${path}`}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new CmsApiError(
      `Could not reach the API at ${API_BASE}. Start apps/api or set NEXT_PUBLIC_API_URL.`,
    );
  }
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try { parsed = JSON.parse(text); } catch { parsed = null; }
  }
  if (!res.ok) {
    if (res.status === 401 && auth) {
      // Session expired/rejected: drop it so the guard sends us to login.
      sessionStore.clear();
    }
    throw new CmsApiError(
      payloadMessage(parsed) ?? `API returned ${res.status} for ${path}.`,
      res.status,
    );
  }
  return parsed as T;
}

export type ApiResult<T> =
  | { ok: true; data: T[] }
  | { ok: false; error: string };

/** GET a list endpoint under /api/v1 with the Bearer token attached. */
export async function fetchList<T>(path: string): Promise<ApiResult<T>> {
  try {
    const payload = await apiRequest<unknown>(path);
    return { ok: true, data: unwrapList<T>(payload) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : `Could not load ${path}.`,
    };
  }
}

/** POST /auth/login and persist the session. Throws CmsApiError on failure. */
export async function login(email: string, password: string): Promise<CmsSession> {
  const payload = await apiRequest<unknown>("/auth/login", {
    method: "POST",
    body: { email: email.trim(), password },
    auth: false,
  });
  const root = asRecord(payload) ?? {};
  const data = asRecord(root.data) ?? root;
  const tokens = asRecord(data.tokens) ?? data;
  const accessToken =
    (typeof tokens.accessToken === "string" && tokens.accessToken) ||
    (typeof tokens.access_token === "string" && tokens.access_token) ||
    "";
  if (!accessToken) {
    throw new CmsApiError(
      payloadMessage(payload) ??
        "Login did not return a session token. The account may need email verification first.",
    );
  }
  const user = (asRecord(data.user) ?? asRecord(root.user)) as CmsUser | null;
  const session: CmsSession = { accessToken, user };
  sessionStore.set(session);
  return session;
}

export interface CourseSummary {
  id: string;
  title?: string;
  level?: string; // CEFR: A0..C2
  status?: string; // draft | in_review | published | archived
  updatedAt?: string;
}

export interface VocabularyEntry {
  id: string;
  headword?: string;
  partOfSpeech?: string;
  phonetic?: string;
  level?: string;
  definitionEn?: string;
  definitionFa?: string;
  example?: string;
  status?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

/** @deprecated alias kept for older imports */
export type VocabularySummary = VocabularyEntry;

export interface LessonSummary {
  id: string;
  title?: string;
  level?: string;
  skill?: string;
  status?: string;
  objective?: string;
  minutes?: number;
  updatedAt?: string;
  [key: string]: unknown;
}

export interface UserSummary {
  id: string;
  email?: string;
  displayName?: string;
  role?: string; // learner | author | reviewer | admin
  plan?: string; // free | premium
  createdAt?: string;
}

export const CONTENT_STATUSES = ["draft", "in_review", "published", "archived"] as const;
export const CEFR_LEVELS = ["A0", "A1", "A2", "B1", "B2", "C1", "C2"] as const;
