import { api, unwrapList } from '../../lib/api';
import { asRecord, bool, num, str, tryApi, unwrapData, type ApiResult } from '../../lib/apiResult';
import { normalizeChallenges, normalizeLeaderboard, type GroupChallenge, type LeaderboardEntry } from '../community/communityApi';
import { seedChallenges } from '../../data/seed';

/**
 * Progress / gamification endpoints (REST /api/v1):
 *   GET /progress/achievements   GET /progress/weekly-goal
 *   GET /progress/leaderboard    GET /progress/challenges
 * Leaderboard rows are server-only (never invented people). Achievements,
 * weekly goal and challenges may fall back to clearly-labeled local data
 * derived from on-device progress.
 */
export interface Achievement {
  id: string; title: string; description?: string; icon?: string;
  earned: boolean; earnedAt?: string; progress?: number; target?: number;
  source: 'server' | 'local';
}
export interface WeeklyGoal {
  doneMinutes: number; targetMinutes: number; source: 'server' | 'local';
}
export type { GroupChallenge, LeaderboardEntry };

export function normalizeAchievements(payload: unknown): Achievement[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.achievements) ? root.achievements
    : root && Array.isArray(root.badges) ? root.badges
    : unwrapList<unknown>(payload);
  const out: Achievement[] = [];
  for (const item of list) {
    const r = asRecord(item);
    const id = r ? str(r.id, r.code) : undefined;
    const title = r ? str(r.title, r.name) : undefined;
    if (!r || !id || !title) continue;
    out.push({
      id, title, description: str(r.description), icon: str(r.icon),
      earned: bool(r.earned, r.unlocked) ?? Boolean(str(r.earnedAt, r.unlockedAt)),
      earnedAt: str(r.earnedAt, r.unlockedAt),
      progress: num(r.progress, r.current), target: num(r.target, r.goal),
      source: 'server',
    });
  }
  return out;
}

export function normalizeWeeklyGoal(payload: unknown): WeeklyGoal | null {
  const data = unwrapData(payload);
  if (!data) return null;
  const goal = asRecord(data.weeklyGoal) ?? asRecord(data.goal) ?? data;
  const target = num(goal.targetMinutes, goal.target, goal.goalMinutes);
  if (target === undefined || target <= 0) return null;
  return {
    doneMinutes: num(goal.doneMinutes, goal.completedMinutes, goal.minutes, goal.done) ?? 0,
    targetMinutes: target, source: 'server',
  };
}

/** Local badges derived from real on-device numbers (labeled local in UI). */
export function localAchievements(input: {
  xp: number; streak: number; completedLessons: number;
}): Achievement[] {
  const defs: { id: string; title: string; description: string; value: number; target: number }[] = [
    { id: 'first-lesson', title: 'First lesson', description: 'Complete 1 lesson', value: input.completedLessons, target: 1 },
    { id: 'lessons-5', title: 'Getting going', description: 'Complete 5 lessons', value: input.completedLessons, target: 5 },
    { id: 'streak-3', title: '3-day streak', description: 'Learn 3 days in a row', value: input.streak, target: 3 },
    { id: 'streak-7', title: '7-day streak', description: 'Learn 7 days in a row', value: input.streak, target: 7 },
    { id: 'xp-100', title: '100 XP', description: 'Earn 100 XP', value: input.xp, target: 100 },
    { id: 'xp-500', title: '500 XP', description: 'Earn 500 XP', value: input.xp, target: 500 },
  ];
  return defs.map((d) => ({
    id: d.id, title: d.title, description: d.description,
    earned: d.value >= d.target,
    progress: Math.min(d.value, d.target), target: d.target,
    source: 'local' as const,
  }));
}

export function localWeeklyGoal(dailyGoalMinutes: number, minutesToday: number): WeeklyGoal {
  // Local estimate: 5 active days × daily goal; done = today only (the app
  // does not track per-day minutes yet) — UI labels this as local.
  return {
    doneMinutes: minutesToday,
    targetMinutes: Math.max(1, dailyGoalMinutes * 5),
    source: 'local',
  };
}

export function localChallenges(): GroupChallenge[] {
  return seedChallenges.map((c) => ({
    id: c.id, title: c.title, description: c.description, days: c.days, joined: false,
  }));
}

export const progressApi = {
  achievements: (): Promise<ApiResult<Achievement[]>> =>
    tryApi(async () => normalizeAchievements(await api.get<unknown>('/progress/achievements'))),
  weeklyGoal: (): Promise<ApiResult<WeeklyGoal | null>> =>
    tryApi(async () => normalizeWeeklyGoal(await api.get<unknown>('/progress/weekly-goal'))),
  leaderboard: (): Promise<ApiResult<LeaderboardEntry[]>> =>
    tryApi(async () => normalizeLeaderboard(await api.get<unknown>('/progress/leaderboard'))),
  challenges: (): Promise<ApiResult<GroupChallenge[]>> =>
    tryApi(async () => normalizeChallenges(await api.get<unknown>('/progress/challenges'))),
};
