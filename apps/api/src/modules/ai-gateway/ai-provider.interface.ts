/**
 * AI provider abstraction. Callers (AiGatewayService, future speech/writing
 * features) depend ONLY on this interface.
 *
 * Adding a provider without touching callers:
 *   1. Implement AiProvider in a new adapter file, e.g.
 *      anthropic.adapter.ts (POST https://api.anthropic.com/v1/messages),
 *      gemini.adapter.ts (generateContent), or local.adapter.ts (Ollama /
 *      llama.cpp server, which is itself OpenAI-compatible).
 *      Map AiChatMessage[] to that vendor's wire format inside the adapter;
 *      read its key/base-url/model from server env vars only.
 *   2. Register it in ai-gateway.module.ts and select it by AI_PROVIDER in
 *      the AI_PROVIDER factory there.
 *   3. Nothing else changes: tutor personas, quota, usage recording and the
 *      HTTP contract stay identical.
 */
export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiChatOptions {
  temperature?: number;
  maxTokens?: number;
  /** Abort the upstream call after this many ms (default 60s). */
  timeoutMs?: number;
}

export interface AiChatResult {
  content: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export interface AiStreamDelta {
  text: string;
}

export interface AiProvider {
  readonly name: string;
  chat(messages: AiChatMessage[], options?: AiChatOptions): Promise<AiChatResult>;
  /**
   * Optional token streaming. Yields text deltas; the generator's RETURN
   * value is the final AiChatResult (full content + usage). Providers
   * without streaming omit this and the gateway falls back to chat() with a
   * single delta.
   */
  chatStream?(
    messages: AiChatMessage[],
    options?: AiChatOptions,
  ): AsyncGenerator<AiStreamDelta, AiChatResult, void>;
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');

/** Thrown when AI env vars are missing. Never substitute a fake reply. */
export class AiNotConfiguredError extends Error {
  readonly code = 'AI_NOT_CONFIGURED';
  constructor() {
    super('AI is not configured on the server (set AI_API_KEY, AI_BASE_URL and AI_MODEL)');
    this.name = 'AiNotConfiguredError';
  }
}

export class AiUpstreamError extends Error {
  readonly code: string = 'AI_UPSTREAM_ERROR';
  constructor(message: string) {
    super(message);
    this.name = 'AiUpstreamError';
  }
}

/** Provider kept returning 429 after bounded retries. Maps to HTTP 429. */
export class AiRateLimitError extends AiUpstreamError {
  override readonly code = 'AI_RATE_LIMITED';
  constructor() {
    super('AI provider rate limit reached; try again shortly');
    this.name = 'AiRateLimitError';
  }
}

/** Upstream call exceeded its timeout. Maps to HTTP 504. */
export class AiTimeoutError extends AiUpstreamError {
  override readonly code = 'AI_TIMEOUT';
  constructor() {
    super('AI provider timed out');
    this.name = 'AiTimeoutError';
  }
}
