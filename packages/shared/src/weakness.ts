/**
 * Weak-skill aggregation + practice recommendations: pure logic shared by
 * the API (GET /practice/recommendations) and the client (offline fallback).
 *
 * Signals are proficiency observations (0-100, higher = stronger) gathered
 * from quiz attempts, exam attempts, rolling SkillProgress mastery and AI
 * feedback issue types. A skill is "weak" when its weighted proficiency is
 * below WEAK_THRESHOLD. `score` in the output is that proficiency estimate,
 * so lower = weaker; weakSkills are sorted weakest first.
 */

export type RecommendationKind =
  | 'lesson' | 'exercise' | 'ai-chat' | 'speaking'
  | 'writing' | 'listening' | 'flashcards';

export interface WeakSkill {
  skill: string;
  /** Estimated proficiency 0-100 (lower = weaker). */
  score: number;
  evidence: string;
}

export interface PracticeRecommendation {
  id: string;
  kind: RecommendationKind;
  skill: string;
  title: string;
  reason: string;
  route: string;
}

export interface WeaknessSignals {
  /** Recent quiz attempts, newest first. weakSkills is the stored Json value. */
  attempts?: Array<{ weakSkills?: unknown; scorePercent?: number | null }>;
  /** Recent exam attempts, newest first. No per-skill split exists, so these feed the 'exam' skill. */
  examAttempts?: Array<{ scorePercent?: number | null }>;
  /** Rolling mastery 0..1 per skill. Untouched skills (mastery 0, xp 0) are ignored. */
  skillProgress?: Array<{ skill: string; mastery: number; xp?: number }>;
  /** Issue `type` values from recent stored AI feedback, newest first. */
  aiFeedbackIssueTypes?: string[];
}

export interface WeaknessReport {
  weakSkills: WeakSkill[];
  recommendations: PracticeRecommendation[];
}

export const WEAK_THRESHOLD = 70;

const SKILL_ALIASES: Record<string, string> = {
  vocab: 'vocabulary',
  word: 'vocabulary',
  words: 'vocabulary',
  pron: 'pronunciation',
  listen: 'listening',
  speak: 'speaking',
  write: 'writing',
  read: 'reading',
};

/** AI feedback issue type -> skill it evidences. Unmapped types are ignored. */
const ISSUE_TYPE_TO_SKILL: Record<string, string> = {
  grammar: 'grammar',
  tense: 'grammar',
  article: 'grammar',
  preposition: 'grammar',
  'subject-verb-agreement': 'grammar',
  vocabulary: 'vocabulary',
  'word-choice': 'vocabulary',
  collocation: 'vocabulary',
  naturalness: 'vocabulary',
  register: 'vocabulary',
  pronunciation: 'pronunciation',
  stress: 'pronunciation',
  intonation: 'pronunciation',
  fluency: 'speaking',
  speaking: 'speaking',
  spelling: 'writing',
  punctuation: 'writing',
  coherence: 'writing',
  writing: 'writing',
  listening: 'listening',
  reading: 'reading',
};

export function normalizeSkill(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/[\s_]+/g, '-');
  return SKILL_ALIASES[key] ?? key;
}

/** Accepts the shapes Attempt.weakSkills Json may hold: string[] or {skill}[] . */
function skillsFromUnknown(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) out.push(normalizeSkill(item));
    else if (item && typeof item === 'object' && typeof (item as { skill?: unknown }).skill === 'string') {
      out.push(normalizeSkill((item as { skill: string }).skill));
    }
  }
  return out;
}

interface Observation { score: number; weight: number; source: string }

const KIND_BY_SKILL: Record<string, RecommendationKind[]> = {
  grammar: ['exercise', 'ai-chat'],
  vocabulary: ['flashcards', 'exercise'],
  listening: ['listening', 'lesson'],
  speaking: ['speaking', 'ai-chat'],
  pronunciation: ['speaking', 'ai-chat'],
  writing: ['writing', 'ai-chat'],
  reading: ['lesson', 'exercise'],
  exam: ['exercise', 'lesson'],
};

const ROUTE_BY_KIND: Record<RecommendationKind, string> = {
  lesson: '/learn',
  exercise: '/practice',
  'ai-chat': '/tutors',
  speaking: '/speaking',
  writing: '/writing',
  listening: '/listening',
  flashcards: '/practice',
};

const TITLE_BY_KIND: Record<RecommendationKind, (skill: string) => string> = {
  lesson: (s) => `${cap(s)} lesson`,
  exercise: (s) => `${cap(s)} exercises`,
  'ai-chat': (s) => `Practise ${s} with an AI tutor`,
  speaking: (s) => `${cap(s)} speaking practice`,
  writing: (s) => `${cap(s)} writing practice`,
  listening: (s) => `${cap(s)} listening practice`,
  flashcards: (s) => `Review ${s} flashcards`,
};

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function buildWeaknessReport(signals: WeaknessSignals, limit = 6): WeaknessReport {
  const bySkill = new Map<string, Observation[]>();
  const add = (skill: string, score: number, weight: number, source: string) => {
    if (!skill) return;
    const list = bySkill.get(skill) ?? [];
    list.push({ score: Math.max(0, Math.min(100, score)), weight, source });
    bySkill.set(skill, list);
  };

  // Quiz attempts: a listed weak skill is evidence at that attempt's score
  // (or a default low score when unknown). Newer attempts weigh more.
  (signals.attempts ?? []).forEach((attempt, index) => {
    const decay = Math.pow(0.9, index);
    for (const skill of skillsFromUnknown(attempt.weakSkills)) {
      add(skill, attempt.scorePercent ?? 40, 2 * decay, 'quiz attempts');
    }
  });

  // Exam attempts have no skill split; they evidence overall exam readiness.
  (signals.examAttempts ?? []).forEach((exam, index) => {
    if (exam.scorePercent == null) return;
    add('exam', exam.scorePercent, Math.pow(0.9, index), 'exam attempts');
  });

  // Rolling mastery is the most authoritative signal, hence the top weight.
  for (const progress of signals.skillProgress ?? []) {
    if (progress.mastery <= 0 && (progress.xp ?? 0) <= 0) continue; // untouched
    add(normalizeSkill(progress.skill), progress.mastery * 100, 3, 'skill progress');
  }

  // Each AI feedback issue is a small negative observation for its skill,
  // capped per skill so one long feedback cannot dominate.
  const issueCount = new Map<string, number>();
  for (const rawType of signals.aiFeedbackIssueTypes ?? []) {
    const skill = ISSUE_TYPE_TO_SKILL[rawType.trim().toLowerCase().replace(/[\s_]+/g, '-')];
    if (!skill) continue;
    const count = issueCount.get(skill) ?? 0;
    if (count >= 5) continue;
    issueCount.set(skill, count + 1);
    add(skill, 35, 1, 'AI feedback');
  }

  const weakSkills: WeakSkill[] = [];
  for (const [skill, observations] of bySkill) {
    const totalWeight = observations.reduce((sum, o) => sum + o.weight, 0);
    const proficiency = observations.reduce((sum, o) => sum + o.score * o.weight, 0) / totalWeight;
    if (proficiency >= WEAK_THRESHOLD) continue;
    const sources = [...new Set(observations.map((o) => o.source))];
    weakSkills.push({
      skill,
      score: Math.round(proficiency),
      evidence: `${observations.length} signal${observations.length === 1 ? '' : 's'} from ${sources.join(', ')}; estimated proficiency ${Math.round(proficiency)}%`,
    });
  }
  weakSkills.sort((a, b) => a.score - b.score || (a.skill < b.skill ? -1 : 1));
  const topWeak = weakSkills.slice(0, 5);

  const recommendations: PracticeRecommendation[] = [];
  for (const weak of topWeak) {
    for (const kind of KIND_BY_SKILL[weak.skill] ?? ['lesson', 'exercise']) {
      if (recommendations.length >= limit) break;
      recommendations.push({
        id: `rec-${weak.skill}-${kind}`,
        kind,
        skill: weak.skill,
        title: TITLE_BY_KIND[kind](weak.skill),
        reason: `${cap(weak.skill)} looks weak right now (${weak.evidence}).`,
        route: `${ROUTE_BY_KIND[kind]}?skill=${encodeURIComponent(weak.skill)}`,
      });
    }
    if (recommendations.length >= limit) break;
  }

  return { weakSkills: topWeak, recommendations };
}
