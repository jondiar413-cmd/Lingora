import { HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { calculateStreak } from '@lingora/shared';
import { ApiError } from '../../common/errors/api-error';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  ACHIEVEMENT_CATALOG, evaluateAchievements, type AchievementStats,
} from '../../common/shared-phase4';

export const recordActivitySchema = z.object({
  xpEarned: z.number().int().min(0).max(1000).default(0),
  minutesStudied: z.number().int().min(0).max(1440).default(0),
  lessonsDone: z.number().int().min(0).max(100).default(0),
  reviewsDone: z.number().int().min(0).max(1000).default(0),
  // Client-local date (YYYY-MM-DD) so streaks follow the learner's timezone.
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type RecordActivityDto = z.infer<typeof recordActivitySchema>;

export const weeklyGoalSchema = z.object({
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  targetXp: z.number().int().min(0).max(100_000).default(350),
  targetMinutes: z.number().int().min(0).max(100_000).default(150),
  targetLessons: z.number().int().min(0).max(10_000).default(7),
});
export type WeeklyGoalDto = z.infer<typeof weeklyGoalSchema>;

export const claimChallengeSchema = z.object({
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type ClaimChallengeDto = z.infer<typeof claimChallengeSchema>;

const DAY_MS = 86_400_000;
export function mondayOf(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  const offset = (d.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(d.getTime() - offset * DAY_MS).toISOString().slice(0, 10);
}
function addDays(dateStr: string, days: number): string {
  return new Date(new Date(`${dateStr}T00:00:00.000Z`).getTime() + days * DAY_MS)
    .toISOString().slice(0, 10);
}
const dbDate = (dateStr: string) => new Date(`${dateStr}T00:00:00.000Z`);

interface ChallengeDef {
  id: string; period: 'daily' | 'weekly'; periodStart: string;
  metric: 'xp' | 'lessons' | 'reviews' | 'minutes';
  title: string; target: number; rewardXp: number;
}

function challengeDefs(today: string, dailyGoalXp: number): ChallengeDef[] {
  const weekStart = mondayOf(today);
  return [
    { id: `daily:${today}:xp`, period: 'daily', periodStart: today, metric: 'xp', title: 'Daily XP goal', target: dailyGoalXp, rewardXp: 10 },
    { id: `daily:${today}:reviews`, period: 'daily', periodStart: today, metric: 'reviews', title: 'Review 10 flashcards', target: 10, rewardXp: 5 },
    { id: `weekly:${weekStart}:xp`, period: 'weekly', periodStart: weekStart, metric: 'xp', title: 'Weekly XP goal', target: dailyGoalXp * 5, rewardXp: 50 },
    { id: `weekly:${weekStart}:lessons`, period: 'weekly', periodStart: weekStart, metric: 'lessons', title: 'Complete 5 lessons this week', target: 5, rewardXp: 30 },
  ];
}
const METRIC_FIELD = {
  xp: 'xpEarned', lessons: 'lessonsDone', reviews: 'reviewsDone', minutes: 'minutesStudied',
} as const;

/**
 * Streaks/XP/achievements, weekly goals, privacy-aware leaderboards and
 * daily/weekly challenges. Achievement evaluation is the shared
 * evaluateAchievements(); awards are persisted idempotently.
 */
@Injectable()
export class ProgressService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard(userId: string, today: string) {
    const [activity, skills, achievements] = await Promise.all([
      this.prisma.dailyActivity.findMany({ where: { userId }, orderBy: { date: 'desc' }, take: 90 }),
      this.prisma.skillProgress.findMany({ where: { userId } }),
      this.prisma.userAchievement.findMany({
        where: { userId }, include: { achievement: true }, orderBy: { unlockedAt: 'desc' },
      }),
    ]);
    const rows = activity as Array<{ date: Date; xpEarned: number }>;
    const activeDates = rows.filter((a) => a.xpEarned > 0)
      .map((a) => a.date.toISOString().slice(0, 10));
    return {
      streakDays: calculateStreak(activeDates, today),
      totalXp: rows.reduce((sum, a) => sum + a.xpEarned, 0),
      today: rows.find((a) => a.date.toISOString().slice(0, 10) === today) ?? null,
      last90Days: activity,
      skills,
      achievements: (achievements as Array<Record<string, any>>)
        .map((a) => ({ ...a.achievement, unlockedAt: a.unlockedAt })),
    };
  }

  private async stats(userId: string, today: string): Promise<AchievementStats> {
    const [agg, active, examsDone, wordsLearned] = await Promise.all([
      this.prisma.dailyActivity.aggregate({
        where: { userId },
        _sum: { xpEarned: true, minutesStudied: true, lessonsDone: true, reviewsDone: true },
      }),
      this.prisma.dailyActivity.findMany({
        where: { userId, xpEarned: { gt: 0 } },
        orderBy: { date: 'desc' }, take: 366, select: { date: true },
      }) as Promise<Array<{ date: Date }>>,
      this.prisma.examAttempt.count({ where: { userId, submittedAt: { not: null } } }),
      this.prisma.savedWord.count({ where: { userId } }),
    ]);
    return {
      totalXp: agg?._sum?.xpEarned ?? 0,
      minutesStudied: agg?._sum?.minutesStudied ?? 0,
      lessonsDone: agg?._sum?.lessonsDone ?? 0,
      reviewsDone: agg?._sum?.reviewsDone ?? 0,
      streakDays: calculateStreak(active.map((a) => a.date.toISOString().slice(0, 10)), today),
      examsDone,
      wordsLearned,
    };
  }

  /** Award any newly-earned achievements; returns their definitions. */
  async awardAchievements(userId: string, today: string) {
    const [stats, unlockedRows] = await Promise.all([
      this.stats(userId, today),
      this.prisma.userAchievement.findMany({
        where: { userId }, include: { achievement: { select: { slug: true } } },
      }) as Promise<Array<{ achievement: { slug: string } }>>,
    ]);
    const unlocked = unlockedRows.map((r) => r.achievement.slug);
    const newSlugs = evaluateAchievements(stats, unlocked);
    const newlyUnlocked = [];
    for (const slug of newSlugs) {
      const def = ACHIEVEMENT_CATALOG.find((a) => a.slug === slug);
      if (!def) continue; // shared returned an unknown slug: ignore, don't invent
      const achievement = await this.prisma.achievement.upsert({
        where: { slug },
        update: {},
        create: {
          slug: def.slug, title: def.title, description: def.description,
          icon: def.icon, xpReward: def.xpReward,
          criteria: def.criteria as unknown as object,
        },
      });
      await this.prisma.userAchievement.upsert({
        where: { userId_achievementId: { userId, achievementId: achievement.id } },
        update: {}, create: { userId, achievementId: achievement.id },
      });
      newlyUnlocked.push(def);
    }
    return { stats, newlyUnlocked };
  }

  async recordActivity(userId: string, dto: RecordActivityDto) {
    const date = dbDate(dto.date);
    const counters = {
      xpEarned: dto.xpEarned, minutesStudied: dto.minutesStudied,
      lessonsDone: dto.lessonsDone, reviewsDone: dto.reviewsDone,
    };
    const activity = await this.prisma.dailyActivity.upsert({
      where: { userId_date: { userId, date } },
      update: {
        xpEarned: { increment: counters.xpEarned },
        minutesStudied: { increment: counters.minutesStudied },
        lessonsDone: { increment: counters.lessonsDone },
        reviewsDone: { increment: counters.reviewsDone },
      },
      create: { userId, date, ...counters },
    });
    const { newlyUnlocked } = await this.awardAchievements(userId, dto.date);
    return { ...activity, newlyUnlocked };
  }

  async achievements(userId: string, today: string) {
    const [{ stats }, unlockedRows] = await Promise.all([
      this.awardAchievements(userId, today),
      this.prisma.userAchievement.findMany({
        where: { userId }, include: { achievement: { select: { slug: true } } },
      }) as Promise<Array<{ unlockedAt: Date; achievement: { slug: string } }>>,
    ]);
    const unlockedAt = new Map(unlockedRows.map((r) => [r.achievement.slug, r.unlockedAt]));
    return {
      stats,
      achievements: ACHIEVEMENT_CATALOG.map((def) => ({
        ...def,
        unlocked: unlockedAt.has(def.slug),
        unlockedAt: unlockedAt.get(def.slug) ?? null,
        progress: Math.min(stats[def.criteria.type], def.criteria.threshold),
      })),
    };
  }

  // ------------------------------------------------------------ weekly goal
  async weeklyGoal(userId: string, weekStartInput: string) {
    const weekStart = mondayOf(weekStartInput);
    const [goal, agg] = await Promise.all([
      this.prisma.weeklyGoal.findUnique({
        where: { userId_weekStart: { userId, weekStart: dbDate(weekStart) } },
      }),
      this.prisma.dailyActivity.aggregate({
        where: { userId, date: { gte: dbDate(weekStart), lt: dbDate(addDays(weekStart, 7)) } },
        _sum: { xpEarned: true, minutesStudied: true, lessonsDone: true },
      }),
    ]);
    const targets = goal ?? { targetXp: 350, targetMinutes: 150, targetLessons: 7 };
    return {
      weekStart,
      targetXp: targets.targetXp, targetMinutes: targets.targetMinutes,
      targetLessons: targets.targetLessons,
      progress: {
        xp: agg?._sum?.xpEarned ?? 0,
        minutes: agg?._sum?.minutesStudied ?? 0,
        lessons: agg?._sum?.lessonsDone ?? 0,
      },
      isCustom: Boolean(goal),
    };
  }

  async setWeeklyGoal(userId: string, dto: WeeklyGoalDto) {
    const weekStart = dbDate(mondayOf(dto.weekStart));
    const targets = {
      targetXp: dto.targetXp, targetMinutes: dto.targetMinutes,
      targetLessons: dto.targetLessons,
    };
    await this.prisma.weeklyGoal.upsert({
      where: { userId_weekStart: { userId, weekStart } },
      update: targets, create: { userId, weekStart, ...targets },
    });
    return this.weeklyGoal(userId, dto.weekStart);
  }

  // ------------------------------------------------------------- leaderboard
  /**
   * Privacy-aware: global board only lists progressSharing=public users;
   * friends board lists friends who share with friends/public. Blocked
   * users are excluded both ways. The caller always sees their own row.
   */
  async leaderboard(
    userId: string, period: 'weekly' | 'all-time', scope: 'global' | 'friends', today: string,
  ) {
    const since = period === 'weekly' ? dbDate(mondayOf(today)) : new Date(0);
    const [grouped, friendRows, blockRows] = await Promise.all([
      this.prisma.dailyActivity.groupBy({
        by: ['userId'],
        where: { date: { gte: since } },
        _sum: { xpEarned: true },
        orderBy: { _sum: { xpEarned: 'desc' } },
        take: 200,
      }),
      this.prisma.friend.findMany({
        where: { status: 'accepted', OR: [{ requesterId: userId }, { addresseeId: userId }] },
        select: { requesterId: true, addresseeId: true },
      }) as Promise<Array<{ requesterId: string; addresseeId: string }>>,
      this.prisma.block.findMany({
        where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
        select: { blockerId: true, blockedId: true },
      }) as Promise<Array<{ blockerId: string; blockedId: string }>>,
    ]);
    const friendIds = new Set(friendRows.map((r) => (r.requesterId === userId ? r.addresseeId : r.requesterId)));
    const blockedIds = new Set(blockRows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)));
    const candidateIds = grouped.map((g) => g.userId).filter((id) => !blockedIds.has(id));
    const profiles = await this.prisma.profile.findMany({
      where: { userId: { in: candidateIds } },
      select: { userId: true, displayName: true, avatarUrl: true, progressSharing: true },
    }) as Array<{ userId: string; displayName: string; avatarUrl: string | null; progressSharing: string }>;
    const byUser = new Map(profiles.map((p) => [p.userId, p]));
    const entries = grouped
      .filter((g) => !blockedIds.has(g.userId))
      .filter((g) => {
        if (g.userId === userId) return true;
        const sharing = byUser.get(g.userId)?.progressSharing ?? 'friends';
        if (scope === 'global') return sharing === 'public';
        return friendIds.has(g.userId) && sharing !== 'private';
      })
      .slice(0, 50)
      .map((g, i) => ({
        rank: i + 1,
        userId: g.userId,
        displayName: byUser.get(g.userId)?.displayName ?? 'Learner',
        avatarUrl: byUser.get(g.userId)?.avatarUrl ?? null,
        xp: g._sum.xpEarned ?? 0,
        isMe: g.userId === userId,
        isFriend: friendIds.has(g.userId),
      }));
    return { period, scope, entries };
  }

  // -------------------------------------------------------------- challenges
  private async challengeProgress(userId: string, def: ChallengeDef): Promise<number> {
    const end = def.period === 'daily' ? addDays(def.periodStart, 1) : addDays(def.periodStart, 7);
    const field = METRIC_FIELD[def.metric];
    const agg = await this.prisma.dailyActivity.aggregate({
      where: { userId, date: { gte: dbDate(def.periodStart), lt: dbDate(end) } },
      _sum: { [field]: true },
    });
    return (agg?._sum?.[field] as number | null) ?? 0;
  }

  async challenges(userId: string, today: string) {
    const profile = await this.prisma.profile.findUnique({
      where: { userId }, select: { dailyGoalXp: true },
    });
    const defs = challengeDefs(today, profile?.dailyGoalXp ?? 50);
    const claims = await this.prisma.periodChallenge.findMany({
      where: { userId, rewardClaimedAt: { not: null } },
      select: { period: true, periodStart: true, metric: true },
    }) as Array<{ period: string; periodStart: Date; metric: string }>;
    const claimed = new Set(claims.map(
      (c) => `${c.period}:${c.periodStart.toISOString().slice(0, 10)}:${c.metric}`,
    ));
    return Promise.all(defs.map(async (def) => {
      const progress = await this.challengeProgress(userId, def);
      return {
        ...def, progress,
        completed: progress >= def.target,
        rewardClaimed: claimed.has(def.id),
      };
    }));
  }

  async claimChallenge(userId: string, challengeId: string, today: string) {
    const profile = await this.prisma.profile.findUnique({
      where: { userId }, select: { dailyGoalXp: true },
    });
    const def = challengeDefs(today, profile?.dailyGoalXp ?? 50).find((d) => d.id === challengeId);
    if (!def) {
      throw new ApiError('CHALLENGE_NOT_FOUND', 'Challenge not found for the current period', HttpStatus.NOT_FOUND);
    }
    const progress = await this.challengeProgress(userId, def);
    if (progress < def.target) {
      throw new ApiError(
        'CHALLENGE_INCOMPLETE',
        `Challenge progress ${progress}/${def.target}; reward cannot be claimed yet`,
        HttpStatus.CONFLICT,
      );
    }
    const where = {
      userId_period_periodStart_metric: {
        userId, period: def.period, periodStart: dbDate(def.periodStart), metric: def.metric,
      },
    };
    const existing = await this.prisma.periodChallenge.findUnique({ where });
    if (existing?.rewardClaimedAt) {
      return { challengeId, rewardXp: def.rewardXp, alreadyClaimed: true };
    }
    const now = new Date();
    await this.prisma.periodChallenge.upsert({
      where,
      update: { completedAt: now, rewardClaimedAt: now, target: def.target, rewardXp: def.rewardXp },
      create: {
        userId, period: def.period, periodStart: dbDate(def.periodStart),
        metric: def.metric, target: def.target, rewardXp: def.rewardXp,
        completedAt: now, rewardClaimedAt: now,
      },
    });
    // Reward XP lands in today's activity (and may unlock achievements).
    await this.recordActivity(userId, {
      xpEarned: def.rewardXp, minutesStudied: 0, lessonsDone: 0, reviewsDone: 0, date: today,
    });
    return { challengeId, rewardXp: def.rewardXp, alreadyClaimed: false };
  }
}
