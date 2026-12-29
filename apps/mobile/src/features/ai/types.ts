/**
 * Local types for the backend AI contract (Phase 3). Defined here — not in
 * @lingora/shared — so mobile matches the contract exactly without depending
 * on new shared exports. The app holds NO AI provider key; every call goes
 * to the backend AI Gateway via src/lib/api.
 */

export type AiDifficulty = 'easy' | 'standard' | 'challenge';

export type AiMode =
  | 'chat'
  | 'grammar-correction'
  | 'naturalness'
  | 'vocabulary'
  | 'writing-analysis'
  | 'speaking-assessment';

export const AI_MODES: AiMode[] = [
  'chat',
  'grammar-correction',
  'naturalness',
  'vocabulary',
  'writing-analysis',
  'speaking-assessment',
];

export const AI_DIFFICULTIES: AiDifficulty[] = ['easy', 'standard', 'challenge'];

export interface AiQuota {
  plan: string;
  limit: number;
  used: number;
  remaining: number;
  resetAt: string;
}

export interface AiStatus {
  configured: boolean;
  features: { chat: boolean; feedback: boolean; stt: boolean; tts: boolean };
  quota: AiQuota;
}

export interface AiScenario {
  id: string;
  title: string;
  description: string;
  minLevel: string;
}

export interface FeedbackIssue {
  type: string;
  original: string;
  suggestion: string;
  explanation: string;
}

export interface FeedbackVocabulary {
  word: string;
  meaning: string;
  example: string;
}

export interface StructuredFeedback {
  mode: AiMode | string;
  summary: string;
  correctedText: string | null;
  naturalAlternative: string | null;
  score: number | null;
  strengths: string[];
  issues: FeedbackIssue[];
  vocabulary: FeedbackVocabulary[];
  nextSteps: string[];
}

export interface AiUsage {
  messagesUsedToday: number;
  quota: AiQuota;
}

export interface AiChatRequest {
  tutorId: string;
  message: string;
  conversationId?: string;
  scenarioId?: string;
  difficulty?: AiDifficulty;
  level?: string;
  mode?: AiMode;
}

export interface AiChatResponse {
  conversationId: string;
  tutorId: string;
  reply: string;
  feedback: StructuredFeedback | null;
  usage: AiUsage;
}

export interface AiFeedbackRequest {
  mode: AiMode;
  text: string;
  level?: string;
  tutorId?: string;
}

export interface AiFeedbackResponse {
  feedback: StructuredFeedback;
  usage: AiUsage;
}

export interface ConversationSummary {
  id: string;
  tutorId?: string;
  scenarioId?: string | null;
  title?: string | null;
  difficulty?: string;
  level?: string;
  createdAt?: string;
  updatedAt?: string;
  messageCount?: number;
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | string;
  content: string;
  feedback: StructuredFeedback | null;
  createdAt: string;
}

export interface ConversationDetail extends ConversationSummary {
  messages: ConversationMessage[];
}

export interface CreateConversationRequest {
  tutorId: string;
  scenarioId?: string;
  difficulty?: AiDifficulty;
  level?: string;
}
