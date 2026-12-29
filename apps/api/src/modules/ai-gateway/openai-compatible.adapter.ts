import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { getEnv, isAiConfigured } from '../../common/config/env';
import {
  AiNotConfiguredError, AiRateLimitError, AiTimeoutError, AiUpstreamError,
  type AiChatMessage, type AiChatOptions, type AiChatResult, type AiProvider,
  type AiStreamDelta,
} from './ai-provider.interface';

/**
 * Adapter for any OpenAI-compatible chat-completions endpoint
 * (OpenAI, Azure OpenAI gateways, OpenRouter, Ollama, vLLM, ...).
 *
 * SECURITY: AI_API_KEY / AI_BASE_URL / AI_MODEL are read from the SERVER
 * environment at call time and used only in this server-side fetch. The key
 * is never logged, never returned, and must never be shipped to clients.
 * When env is missing this throws AiNotConfiguredError — no fake replies.
 *
 * Hardening: bounded retries (max 2, exponential backoff + jitter) on
 * 429 / 5xx / network errors; no retry on other 4xx or on timeout. Every
 * attempt is logged with a request id, status, latency and model only —
 * never message content or secrets.
 */
const MAX_RETRIES = 2;
const RETRY_BASE_MS = 200;

@Injectable()
export class OpenAiCompatibleAdapter implements AiProvider {
  readonly name = 'openai-compatible';
  private readonly logger = new Logger(OpenAiCompatibleAdapter.name);

  async chat(messages: AiChatMessage[], options: AiChatOptions = {}): Promise<AiChatResult> {
    const env = getEnv();
    if (!isAiConfigured(env)) throw new AiNotConfiguredError();
    const response = await this.postChatCompletions(messages, options, false);
    const json = (await response.json()) as CompletionJson;
    return this.resultFromJson(json, env.AI_MODEL);
  }

  async *chatStream(
    messages: AiChatMessage[],
    options: AiChatOptions = {},
  ): AsyncGenerator<AiStreamDelta, AiChatResult, void> {
    const env = getEnv();
    if (!isAiConfigured(env)) throw new AiNotConfiguredError();
    // Retries happen inside postChatCompletions, i.e. before the first
    // delta is yielded; a failure mid-stream propagates instead of
    // restarting (which would duplicate already-sent text).
    const response = await this.postChatCompletions(messages, options, true);

    const contentType = response.headers?.get?.('content-type') ?? '';
    if (contentType.includes('application/json')) {
      // Provider ignored stream:true and returned a whole completion:
      // yield it as a single delta so callers see a uniform stream.
      const result = this.resultFromJson((await response.json()) as CompletionJson, env.AI_MODEL);
      yield { text: result.content };
      return result;
    }

    let content = '';
    let model = env.AI_MODEL;
    let inputTokens = 0;
    let outputTokens = 0;
    const handleLine = (line: string): string | null => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) return null;
      const data = trimmed.slice('data:'.length).trim();
      if (!data || data === '[DONE]') return null;
      let chunk: StreamChunkJson;
      try {
        chunk = JSON.parse(data) as StreamChunkJson;
      } catch {
        return null; // ignore keep-alive / malformed lines
      }
      if (chunk.model) model = chunk.model;
      if (chunk.usage) {
        inputTokens = chunk.usage.prompt_tokens ?? inputTokens;
        outputTokens = chunk.usage.completion_tokens ?? outputTokens;
      }
      const text = chunk.choices?.[0]?.delta?.content
        ?? chunk.choices?.[0]?.message?.content
        ?? '';
      return text || null;
    };

    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let newline = buffer.indexOf('\n');
          while (newline >= 0) {
            const line = buffer.slice(0, newline);
            buffer = buffer.slice(newline + 1);
            const text = handleLine(line);
            if (text) {
              content += text;
              yield { text };
            }
            newline = buffer.indexOf('\n');
          }
        }
      } catch (err) {
        throw new AiUpstreamError(`AI provider stream interrupted: ${(err as Error).name}`);
      }
      const tail = handleLine(buffer);
      if (tail) {
        content += tail;
        yield { text: tail };
      }
    } else {
      // No readable body (some gateways/proxies): parse the whole payload.
      const text = await response.text();
      for (const line of text.split('\n')) {
        const delta = handleLine(line);
        if (delta) {
          content += delta;
          yield { text: delta };
        }
      }
    }

    if (!content) throw new AiUpstreamError('AI provider returned an empty completion');
    return { content, provider: this.name, model, inputTokens, outputTokens };
  }

  private resultFromJson(json: CompletionJson, fallbackModel: string): AiChatResult {
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new AiUpstreamError('AI provider returned an empty completion');
    return {
      content,
      provider: this.name,
      model: json.model ?? fallbackModel,
      inputTokens: json.usage?.prompt_tokens ?? 0,
      outputTokens: json.usage?.completion_tokens ?? 0,
    };
  }

  /** POST /chat/completions with bounded retries; throws typed errors. */
  private async postChatCompletions(
    messages: AiChatMessage[],
    options: AiChatOptions,
    stream: boolean,
  ): Promise<Response> {
    const env = getEnv();
    const base = env.AI_BASE_URL.replace(/\/+$/, '');
    const requestId = randomUUID();
    const timeoutMs = options.timeoutMs ?? 60_000;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const startedAt = Date.now();
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      let response: Response;
      try {
        response = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.AI_API_KEY}`,
            'X-Request-Id': requestId,
          },
          body: JSON.stringify({
            model: env.AI_MODEL,
            messages,
            temperature: options.temperature ?? 0.7,
            ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
            ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
          }),
        });
      } catch (err) {
        clearTimeout(timer);
        const latencyMs = Date.now() - startedAt;
        if (timedOut || (err as Error).name === 'AbortError') {
          this.logger.warn(
            `ai request ${requestId} attempt=${attempt} status=timeout latencyMs=${latencyMs} model=${env.AI_MODEL}`,
          );
          throw new AiTimeoutError();
        }
        this.logger.warn(
          `ai request ${requestId} attempt=${attempt} status=network-error latencyMs=${latencyMs} model=${env.AI_MODEL}`,
        );
        if (attempt < MAX_RETRIES) {
          await this.backoff(attempt);
          continue;
        }
        throw new AiUpstreamError(`AI provider unreachable: ${(err as Error).name}`);
      }
      clearTimeout(timer);
      const latencyMs = Date.now() - startedAt;
      this.logger.log(
        `ai request ${requestId} attempt=${attempt} status=${response.status} latencyMs=${latencyMs} model=${env.AI_MODEL}`,
      );

      if (response.ok) return response;

      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < MAX_RETRIES) {
        // Drain the body so the connection can be reused; never log it
        // (it may echo request details).
        await response.text().catch(() => undefined);
        await this.backoff(attempt, response.headers?.get?.('retry-after'));
        continue;
      }
      // Log status only — the upstream body may echo request details.
      this.logger.error(`AI provider responded ${response.status} (request ${requestId})`);
      if (response.status === 429) throw new AiRateLimitError();
      throw new AiUpstreamError(`AI provider error (HTTP ${response.status})`);
    }
    // Unreachable: the loop always returns or throws.
    throw new AiUpstreamError('AI provider request failed');
  }

  private async backoff(attempt: number, retryAfterHeader?: string | null): Promise<void> {
    let delayMs = RETRY_BASE_MS * Math.pow(2, attempt) + Math.random() * 100;
    const retryAfterSeconds = retryAfterHeader ? Number(retryAfterHeader) : NaN;
    if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
      delayMs = Math.min(retryAfterSeconds * 1000, 5000);
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

interface CompletionJson {
  choices?: Array<{ message?: { content?: string } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  model?: string;
}

interface StreamChunkJson {
  choices?: Array<{
    delta?: { content?: string };
    message?: { content?: string };
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  model?: string;
}
