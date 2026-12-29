# AI Gateway & Speech

All AI/speech features go through server-side gateway modules in `apps/api`
(`modules/ai-gateway`, `modules/speech`). Clients call LINGORA endpoints;
only the gateway talks to providers. No provider key ever ships to clients.

## Status: built, waiting on credentials to go live

Phase 3 implemented the full layer. It turns on by setting server env vars —
no code change:

```bash
# AI chat/feedback (all three required together; server-side only)
AI_PROVIDER=openai-compatible   # adapter selector
AI_BASE_URL=                    # e.g. https://api.openai.com/v1 (any OpenAI-compatible endpoint)
AI_MODEL=                       # chosen model id
AI_API_KEY=                     # from Secure Vault / secret manager; NEVER commit, NEVER in mobile/chat

# Server speech-to-text (optional; mobile recording upload -> transcript)
STT_PROVIDER=openai-compatible
STT_BASE_URL=                   # OpenAI-compatible base; POST {base}/audio/transcriptions
STT_MODEL=                      # e.g. whisper-1
STT_API_KEY=                    # server-side only

# Server text-to-speech (optional; mobile primarily uses on-device TTS)
TTS_PROVIDER=openai-compatible
TTS_BASE_URL=                   # POST {base}/audio/speech
TTS_MODEL=                      # e.g. tts-1
TTS_API_KEY=                    # server-side only
TTS_VOICE=                      # optional voice id
```

Until configured, endpoints fail honestly — never fake output:
AI → `503 AI_NOT_CONFIGURED`, speech → `503 SPEECH_NOT_CONFIGURED`.
Any key previously shared in chat must be rotated before use
(security-privacy.md).

## Endpoints (`/api/v1`, JWT required)

| Endpoint | Purpose |
|---|---|
| `GET ai/status` | `{configured, features:{chat,feedback,stt,tts}, quota}` |
| `GET ai/tutors` | 9 tutor personas (public fields only; prompts server-side) |
| `GET ai/scenarios` | 6 real-life scenarios (travel, job-interview, restaurant, doctor, shopping, small-talk) |
| `POST/GET ai/conversations`, `GET/DELETE ai/conversations/:id` | Conversation CRUD per tutor (owner-only, soft delete) |
| `POST ai/chat` | Chat + structured feedback modes, quota, persistence |
| `POST ai/chat/stream` | SSE `meta`/`delta`/`done`/`error`; persist+quota exactly once |
| `POST ai/feedback` | One-shot structured feedback (writing/speaking/grammar/…) |
| `POST speech/assess` | Pure pronunciation scoring (always available, no provider) |
| `POST speech/transcribe` | Multipart audio upload → STT transcript + optional assessment |
| `POST speech/synthesize` | Server TTS → `{audioBase64, mimeType}` |
| `GET practice/recommendations` | Weakness-based practice recommendations |

Chat/feedback modes: `chat`, `grammar-correction`, `naturalness`,
`vocabulary`, `writing-analysis`, `speaking-assessment`. Non-chat modes use
server-side prompt templates instructing JSON-only output validated with Zod
into `StructuredFeedback {summary, correctedText, naturalAlternative, score,
strengths, issues[], vocabulary[], nextSteps[]}`; parse failure degrades
gracefully (chat: `feedback:null`, raw reply preserved; feedback endpoint:
minimal feedback with the raw text as summary). Difficulty
(`easy|standard|challenge`), CEFR level and scenario are composed into the
system prompt server-side. Context is bounded: last 20 messages within an
~12k-character budget.

## Provider hardening

- Timeout per call; bounded retries (max 2, exponential backoff + jitter,
  `Retry-After` honored) on 429/5xx/network only — never on other 4xx or
  after the first streamed delta.
- Error mapping: rate limit → `429 AI_RATE_LIMITED`, timeout →
  `504 AI_TIMEOUT`, upstream → `502`, unconfigured → `503`.
- Request-id per call logged with status/latency/model only — never message
  content or secrets. Raw provider payloads are never forwarded to clients.
- Adding a provider = implement `AiProvider` (chat + optional chatStream)
  in a new adapter and select it by `AI_PROVIDER`; callers never change.

## Quotas & usage

- Per-plan daily limits from `packages/shared` plans (free
  `aiMessagesPerDay: 20`, premium `1000`; `aiVoiceMinutesPerDay` for STT),
  enforced server-side before calling the provider; exceeded →
  `403 AI_QUOTA_EXCEEDED` (voice: `VOICE_QUOTA_EXCEEDED`) with the quota
  object `{plan, limit, used, remaining, resetAt}` also returned on success.
- Every call logs `AiUsage` (user, conversation, feature, provider, model,
  tokens, duration for voice) for quota, cost accounting and abuse review.
  Premium tutors are gated by plan server-side.

## Speech & listening (mobile)

- On-device TTS (`expo-speech`) for dictionary words/examples, AI messages
  and listening scripts — works offline, no provider needed.
- Recording/playback (`expo-av`) with multipart upload to
  `speech/transcribe`; when server STT is unconfigured the app says so and
  offers manual-transcript scoring via `speech/assess` (word accuracy,
  completeness, fluency/WPM, per-word alignment from shared pure logic).
- Listening exercises are bundled starter scripts, labeled TTS-generated,
  with segment repeat, speed control, subtitles and comprehension checks.

## Privacy & context limits

- Send the minimum context: bounded recent messages, level, locale,
  scenario — never passwords, tokens, payment data or unrelated profile
  fields. Tutor/scenario system prompts are server-side only and never
  returned by any endpoint.
- Conversation history retention and export/deletion follow
  security-privacy.md; no training use without explicit opt-in.
- Tutors stay in the teaching role and refuse off-topic/unsafe requests
  gracefully in the learner's language.
