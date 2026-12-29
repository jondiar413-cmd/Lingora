import { ApiError, api, unwrapList } from '../../lib/api';
import type {
  AiChatRequest, AiChatResponse, AiFeedbackRequest, AiFeedbackResponse,
  AiScenario, AiStatus, ConversationDetail, ConversationSummary,
  CreateConversationRequest,
} from './types';

/**
 * Backend AI Gateway client. The app holds NO AI provider key and never
 * fabricates replies: unconfigured/quota/premium/offline outcomes surface as
 * typed AiApiError kinds so screens can show honest banners.
 */
export type AiErrorKind =
  | 'not-configured' // 503 AI_NOT_CONFIGURED
  | 'quota' // 403 daily quota exhausted
  | 'premium' // 403 plan/entitlement gate
  | 'auth' // 401 (session missing/expired after refresh attempt)
  | 'offline' // network failure / timeout
  | 'http'; // any other HTTP/parse failure

export class AiApiError extends Error {
  constructor(
    public kind: AiErrorKind,
    message: string,
    public status?: number,
    public code?: string,
  ) {
    super(message);
    this.name = 'AiApiError';
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Error code from a payload: `{code}`, `{error:{code}}` or `{data:{code}}`. */
export function errorCode(body: unknown): string | undefined {
  const root = asRecord(body);
  if (!root) return undefined;
  if (typeof root.code === 'string') return root.code;
  const error = asRecord(root.error);
  if (error && typeof error.code === 'string') return error.code;
  const data = asRecord(root.data);
  if (data && typeof data.code === 'string') return data.code;
  return undefined;
}

/** Pure mapping from the shared ApiError to a typed AI error. */
export function mapAiError(err: unknown): AiApiError {
  if (err instanceof AiApiError) return err;
  if (!(err instanceof ApiError)) {
    return new AiApiError('http', err instanceof Error ? err.message : 'Unknown error');
  }
  const code = errorCode(err.body);
  const haystack = `${code ?? ''} ${err.message}`.toLowerCase();
  if (err.kind === 'network' || err.kind === 'timeout') {
    return new AiApiError('offline', err.message, err.status, code);
  }
  if (err.status === 503 || code === 'AI_NOT_CONFIGURED' || haystack.includes('ai_not_configured')) {
    return new AiApiError('not-configured', err.message, err.status, code);
  }
  if (err.status === 401) return new AiApiError('auth', err.message, err.status, code);
  if (err.status === 403 || err.status === 429) {
    if (/quota|limit|exceeded|too many/.test(haystack)) {
      return new AiApiError('quota', err.message, err.status, code);
    }
    return new AiApiError('premium', err.message, err.status, code);
  }
  return new AiApiError('http', err.message, err.status, code);
}

async function call<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw mapAiError(err);
  }
}

/** Unwrap a `{data:{...}}` envelope when the payload itself lacks the keys. */
function unwrapData<T>(payload: unknown): T {
  const root = asRecord(payload);
  if (root && asRecord(root.data) && Object.keys(root).length === 1) {
    return root.data as T;
  }
  return payload as T;
}

export function fetchAiStatus(): Promise<AiStatus> {
  return call(async () => unwrapData<AiStatus>(await api.get<unknown>('/ai/status')));
}

export function fetchScenarios(): Promise<AiScenario[]> {
  return call(async () => unwrapList<AiScenario>(await api.get<unknown>('/ai/scenarios')));
}

export function createConversation(
  req: CreateConversationRequest,
): Promise<ConversationDetail> {
  return call(async () =>
    unwrapData<ConversationDetail>(await api.post<unknown>('/ai/conversations', req)),
  );
}

export function listConversations(tutorId?: string): Promise<ConversationSummary[]> {
  const query = tutorId ? `?tutorId=${encodeURIComponent(tutorId)}` : '';
  return call(async () =>
    unwrapList<ConversationSummary>(await api.get<unknown>(`/ai/conversations${query}`)),
  );
}

export function getConversation(id: string): Promise<ConversationDetail> {
  return call(async () =>
    unwrapData<ConversationDetail>(
      await api.get<unknown>(`/ai/conversations/${encodeURIComponent(id)}`),
    ),
  );
}

export function deleteConversation(id: string): Promise<void> {
  return call(async () => {
    await api.delete<unknown>(`/ai/conversations/${encodeURIComponent(id)}`);
  });
}

export function sendChat(req: AiChatRequest): Promise<AiChatResponse> {
  // AI replies can take longer than the default JSON timeout.
  return call(async () =>
    unwrapData<AiChatResponse>(await api.post<unknown>('/ai/chat', req, { timeoutMs: 60_000 })),
  );
}

export function requestFeedback(req: AiFeedbackRequest): Promise<AiFeedbackResponse> {
  return call(async () =>
    unwrapData<AiFeedbackResponse>(
      await api.post<unknown>('/ai/feedback', req, { timeoutMs: 60_000 }),
    ),
  );
}
