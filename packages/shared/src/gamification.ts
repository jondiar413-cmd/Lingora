/**
 * Gamification: achievement definitions + awarding, weekly-goal progress,
 * privacy-filtered leaderboards, and deterministic daily/weekly challenge
 * rotation. All pure: callers persist earned achievements and XP.
 */

export type AchievementMetric =
  | 'streakDays' | 'lessonsCompleted' | 'wordsLearned' | 'totalXp' | 'examsCompleted';

export interface AchievementStats {
  /** Current (or longest) day streak. */
  streakDays?: number;
  lessonsCompleted?: number;
  wordsLearned?: number;
  totalXp?: number;
  examsCompleted?: number;
}

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  metric: AchievementMetric;
  threshold: number;
  /** Bonus XP granted when first earned. */
  xpReward: number;
}

export const ACHIEVEMENTS: readonly AchievementDefinition[] = [
  { id: 'streak-3', title: 'Getting Warm', description: 'Reach a 3-day streak', metric: 'streakDays', threshold: 3, xpReward: 20 },
  { id: 'streak-7', title: 'One Week Strong', description: 'Reach a 7-day streak', metric: 'streakDays', threshold: 7, xpReward: 50 },
  { id: 'streak-30', title: 'Habit Formed', description: 'Reach a 30-day streak', metric: 'streakDays', threshold: 30, xpReward: 200 },
  { id: 'streak-100', title: 'Unstoppable', description: 'Reach a 100-day streak', metric: 'streakDays', threshold: 100, xpReward: 1000 },
  { id: 'lessons-1', title: 'First Steps', description: 'Complete your first lesson', metric: 'lessonsCompleted', threshold: 1, xpReward: 10 },
  { id: 'lessons-10', title: 'On Your Way', description: 'Complete 10 lessons', metric: 'lessonsCompleted', threshold: 10, xpReward: 50 },
  { id: 'lessons-50', title: 'Committed Learner', description: 'Complete 50 lessons', metric: 'lessonsCompleted', threshold: 50, xpReward: 250 },
  { id: 'lessons-100', title: 'Century Scholar', description: 'Complete 100 lessons', metric: 'lessonsCompleted', threshold: 100, xpReward: 500 },
  { id: 'words-50', title: 'Word Collector', description: 'Learn 50 words', metric: 'wordsLearned', threshold: 50, xpReward: 30 },
  { id: 'words-250', title: 'Vocabulary Builder', description: 'Learn 250 words', metric: 'wordsLearned', threshold: 250, xpReward: 100 },
  { id: 'words-1000', title: 'Lexicon Master', description: 'Learn 1000 words', metric: 'wordsLearned', threshold: 1000, xpReward: 500 },
  { id: 'xp-100', title: 'XP Rookie', description: 'Earn 100 total XP', metric: 'totalXp', threshold: 100, xpReward: 10 },
  { id: 'xp-1000', title: 'XP Hunter', description: 'Earn 1000 total XP', metric: 'totalXp', threshold: 1000, xpReward: 50 },
  { id: 'xp-5000', title: 'XP Veteran', description: 'Earn 5000 total XP', metric: 'totalXp', threshold: 5000, xpReward: 200 },
  { id: 'xp-10000', title: 'XP Legend', description: 'Earn 10000 total XP', metric: 'totalXp', threshold: 10000, xpReward: 500 },
  { id: 'exams-1', title: 'Exam Debut', description: 'Complete your first exam', metric: 'examsCompleted', threshold: 1, xpReward: 30 },
  { id: 'exams-5', title: 'Exam Regular', description: 'Complete 5 exams', metric: 'examsCompleted', threshold: 5, xpReward: 100 },
  { id: 'exams-20', title: 'Exam Pro', description: 'Complete 20 exams', metric: 'examsCompleted', threshold: 20, xpReward: 400 },
];

export interface AchievementProgress {
  achievement: AchievementDefinition;
  current: number;
  threshold: number;
  /** 0-100, capped. */
  progressPercent: number;
  earned: boolean;
}

export interface AchievementEvaluation {
  /** Every achievement the stats qualify for. */
  earned: AchievementDefinition[];
  /** Earned now but absent from `alreadyEarnedIds` (award these). */
  newlyEarned: AchievementDefinition[];
  /** Sum of xpReward over `newlyEarned`. */
  xpAwarded: number;
  progress: AchievementProgress[];
}

/** Evaluate achievements against lifetime stats. */
export function evaluateAchievements(
  stats: AchievementStats,
  alreadyEarnedIds: readonly string[] = [],
): AchievementEvaluation {
  const already = new Set(alreadyEarnedIds);
  const progress: AchievementProgress[] = ACHIEVEMENTS.map((achievement) => {
    const current = Math.max(0, stats[achievement.metric] ?? 0);
    const earned = current >= achievement.threshold;
    return {
      achievement,
      current,
      threshold: achievement.threshold,
      progressPercent: Math.min(100, Math.round((current / achievement.threshold) * 100)),
      earned,
    };
  });
  const earned = progress.filter((p) => p.earned).map((p) => p.achievement);
  const newlyEarned = earned.filter((a) => !already.has(a.id));
  return {
    earned,
    newlyEarned,
    xpAwarded: newlyEarned.reduce((sum, a) => sum + a.xpReward, 0),
    progress,
  };
}

/** Ids of every achievement the stats qualify for. */
export function earnedAchievementIds(stats: AchievementStats): string[] {
  return evaluateAchievements(stats).earned.map((a) => a.id);
}

export interface WeeklyGoalProgress {
  completed: number;
  goal: number;
  remaining: number;
  /** 0-100, capped at 100 even when the goal is exceeded. */
  percent: number;
  met: boolean;
}

/** Progress toward a weekly goal (lessons, minutes, XP — caller's unit). */
export function weeklyGoalProgress(completed: number, goal: number): WeeklyGoalProgress {
  const safeGoal = Math.max(0, goal);
  const safeCompleted = Math.max(0, completed);
  return {
    completed: safeCompleted,
    goal: safeGoal,
    remaining: Math.max(0, safeGoal - safeCompleted),
    percent: safeGoal === 0 ? 100 : Math.min(100, Math.round((safeCompleted / safeGoal) * 100)),
    met: safeCompleted >= safeGoal,
  };
}

export interface LeaderboardEntry {
  userId: string;
  displayName?: string | null;
  /** Ranking score; `xp` is accepted as an alias when `score` is absent. */
  score?: number;
  xp?: number;
  /** Only opt-in users are publicly identifiable. Default false. */
  leaderboardOptIn?: boolean;
}

export interface LeaderboardRow {
  /** Competition rank: tied scores share a rank (1, 2, 2, 4). */
  rank: number;
  userId: string;
  displayName: string;
  score: number;
  isCurrentUser: boolean;
  /** True when this row was anonymised (non-opt-in, included anonymously). */
  anonymous: boolean;
}

export interface FilterLeaderboardOptions {
  currentUserId?: string;
  /**
   * Keep non-opt-in users as anonymised rows instead of excluding them.
   * Default false: non-opt-in users are excluded entirely.
   */
  includeAnonymous?: boolean;
  limit?: number;
}

/**
 * Rank a leaderboard respecting privacy: only opt-in users are identifiable,
 * non-opt-in users are excluded (or anonymised with `includeAnonymous`),
 * and the current user always sees their own row. Sorted by score desc.
 */
export function filterLeaderboard(
  entries: readonly LeaderboardEntry[],
  options: FilterLeaderboardOptions = {},
): LeaderboardRow[] {
  const visible = entries
    .map((entry) => ({ entry, score: entry.score ?? entry.xp ?? 0 }))
    .filter(({ entry }) => entry.leaderboardOptIn === true
      || entry.userId === options.currentUserId
      || options.includeAnonymous === true)
    .sort((a, b) => b.score - a.score);

  const rows: LeaderboardRow[] = [];
  visible.forEach(({ entry, score }, index) => {
    const isCurrentUser = entry.userId === options.currentUserId;
    const anonymous = entry.leaderboardOptIn !== true && !isCurrentUser;
    rows.push({
      rank: index > 0 && visible[index - 1].score === score ? rows[index - 1].rank : index + 1,
      userId: anonymous ? `anonymous-${index + 1}` : entry.userId,
      displayName: anonymous ? 'Anonymous learner' : (entry.displayName?.trim() || 'Learner'),
      score,
      isCurrentUser,
      anonymous,
    });
  });
  return options.limit !== undefined ? rows.slice(0, Math.max(0, options.limit)) : rows;
}

export type ChallengePeriod = 'daily' | 'weekly';

export interface ChallengeTemplate {
  id: string;
  title: string;
  description: string;
  metric: AchievementMetric | 'minutesStudied';
  target: number;
  xpReward: number;
}

export const CHALLENGE_TEMPLATES: readonly ChallengeTemplate[] = [
  { id: 'lessons-sprint', title: 'Lesson Sprint', description: 'Complete lessons', metric: 'lessonsCompleted', target: 3, xpReward: 30 },
  { id: 'word-harvest', title: 'Word Harvest', description: 'Learn new words', metric: 'wordsLearned', target: 20, xpReward: 30 },
  { id: 'xp-rush', title: 'XP Rush', description: 'Earn XP', metric: 'totalXp', target: 100, xpReward: 40 },
  { id: 'focus-time', title: 'Focus Time', description: 'Study for minutes', metric: 'minutesStudied', target: 30, xpReward: 30 },
  { id: 'exam-check', title: 'Exam Check', description: 'Complete an exam', metric: 'examsCompleted', target: 1, xpReward: 50 },
  { id: 'deep-dive', title: 'Deep Dive', description: 'Complete lessons', metric: 'lessonsCompleted', target: 5, xpReward: 50 },
  { id: 'vocab-vault', title: 'Vocab Vault', description: 'Learn new words', metric: 'wordsLearned', target: 40, xpReward: 50 },
];

export interface Challenge extends ChallengeTemplate {
  period: ChallengePeriod;
  /** UTC date key (daily) or ISO week key (weekly) this challenge is for. */
  periodKey: string;
}

/** FNV-1a hash: small, stable across platforms and runs. */
function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function toUtcDate(date: Date | string): Date {
  const parsed = date instanceof Date ? date : new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00Z` : date,
  );
  if (Number.isNaN(parsed.getTime())) throw new RangeError(`Invalid date: ${String(date)}`);
  return parsed;
}

/** UTC `YYYY-MM-DD` key for a date. */
export function dateKeyUtc(date: Date | string): string {
  return toUtcDate(date).toISOString().slice(0, 10);
}

/** ISO-8601 week key, e.g. `2026-W01` (weeks start Monday, UTC). */
export function isoWeekKey(date: Date | string): string {
  const d = toUtcDate(date);
  const thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  // Shift to the Thursday of this week; its year is the ISO week-year.
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((thursday.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/**
 * Deterministic challenge for a period: the same date always yields the
 * same challenge on every device, with no server state. Weekly targets and
 * rewards scale up from the daily template.
 */
export function challengeForDate(date: Date | string, period: ChallengePeriod): Challenge {
  const periodKey = period === 'daily' ? dateKeyUtc(date) : isoWeekKey(date);
  const template = CHALLENGE_TEMPLATES[hashSeed(`${period}:${periodKey}`) % CHALLENGE_TEMPLATES.length];
  const scale = period === 'weekly' ? 5 : 1;
  return {
    ...template,
    target: template.target * scale,
    xpReward: template.xpReward * scale,
    period,
    periodKey,
  };
}

/** Today's (or the given date's) daily challenge, deterministically chosen. */
export function dailyChallengeForDate(date: Date | string = new Date()): Challenge {
  return challengeForDate(date, 'daily');
}

/** The weekly challenge for the ISO week containing `date`. */
export function weeklyChallengeForDate(date: Date | string = new Date()): Challenge {
  return challengeForDate(date, 'weekly');
}
