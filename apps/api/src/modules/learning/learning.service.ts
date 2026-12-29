import { Injectable, NotFoundException } from '@nestjs/common';
import { CEFR_LEVELS, isWithinMvp, type CefrLevel } from '@lingora/shared';
import { z } from 'zod';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  aggregateWeakSkills, recommendNextLesson, summarizeProgress,
  type RecommendableLesson,
} from './recommendation';

export const completeLessonSchema = z.object({
  scorePercent: z.number().int().min(0).max(100).optional(),
  minutesStudied: z.number().int().min(0).max(600).optional(),
  // Client-local date (YYYY-MM-DD) so daily activity follows the learner's tz.
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export type CompleteLessonDto = z.infer<typeof completeLessonSchema>;

/** Published-content reads + per-user lesson progress/recommendation. */
@Injectable()
export class LearningService {
  constructor(private readonly prisma: PrismaService) {}

  levels() {
    return CEFR_LEVELS.map((level) => ({ level, inMvp: isWithinMvp(level) }));
  }

  courses(level?: CefrLevel) {
    return this.prisma.course.findMany({
      where: { status: 'published', deletedAt: null, ...(level ? { level } : {}) },
      orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }],
      select: { id: true, slug: true, title: true, description: true, level: true,
        _count: { select: { chapters: true } } },
    });
  }

  async course(slug: string) {
    const course = await this.prisma.course.findFirst({
      where: { slug, status: 'published', deletedAt: null },
      include: { chapters: {
        where: { status: 'published', deletedAt: null }, orderBy: { sortOrder: 'asc' },
        include: { lessons: {
          where: { status: 'published', deletedAt: null }, orderBy: { sortOrder: 'asc' },
          select: { id: true, slug: true, title: true, type: true, skill: true, level: true, xpReward: true },
        } },
      } },
    });
    if (!course) throw new NotFoundException('Course not found');
    return course;
  }

  async lesson(id: string, locale?: string) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id, status: 'published', deletedAt: null },
      include: {
        exercises: { where: { status: 'published', deletedAt: null }, orderBy: { sortOrder: 'asc' },
          select: { id: true, type: true, skill: true, prompt: true } },
        translations: locale ? { where: { locale } } : false,
      },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    return lesson;
  }

  /**
   * Mark a lesson complete. XP and daily-activity counters are awarded only
   * on the FIRST completion, so replaying a lesson cannot farm XP.
   */
  async completeLesson(userId: string, lessonId: string, dto: CompleteLessonDto) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, status: 'published', deletedAt: null },
      select: { id: true, title: true, level: true, skill: true, type: true, xpReward: true },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    const existing = await this.prisma.lessonProgress.findUnique({
      where: { userId_lessonId: { userId, lessonId } },
    });
    const firstCompletion = existing?.status !== 'completed';
    const xpAwarded = firstCompletion ? lesson.xpReward : 0;
    const now = new Date();
    const progress = await this.prisma.lessonProgress.upsert({
      where: { userId_lessonId: { userId, lessonId } },
      update: {
        status: 'completed',
        scorePercent: dto.scorePercent ?? existing?.scorePercent ?? null,
        completedAt: existing?.completedAt ?? now,
        lastAccessedAt: now,
        ...(firstCompletion ? { xpEarned: xpAwarded } : {}),
      },
      create: {
        userId, lessonId, status: 'completed', scorePercent: dto.scorePercent ?? null,
        xpEarned: xpAwarded, startedAt: now, completedAt: now, lastAccessedAt: now,
      },
    });
    if (firstCompletion) {
      const skill = lesson.skill ?? (lesson.type === 'mixed' ? null : lesson.type);
      const date = new Date(`${dto.date ?? now.toISOString().slice(0, 10)}T00:00:00.000Z`);
      await this.prisma.$transaction([
        this.prisma.dailyActivity.upsert({
          where: { userId_date: { userId, date } },
          update: {
            xpEarned: { increment: xpAwarded }, lessonsDone: { increment: 1 },
            minutesStudied: { increment: dto.minutesStudied ?? 0 },
          },
          create: {
            userId, date, xpEarned: xpAwarded, lessonsDone: 1,
            minutesStudied: dto.minutesStudied ?? 0,
          },
        }),
        ...(skill
          ? [this.prisma.skillProgress.upsert({
              where: { userId_skill: { userId, skill: skill as never } },
              update: { xp: { increment: xpAwarded } },
              create: { userId, skill: skill as never, xp: xpAwarded, level: lesson.level },
            })]
          : []),
      ]);
    }
    return { progress, lesson, xpAwarded, firstCompletion };
  }

  async progress(userId: string) {
    const [lessons, completed, recent] = await Promise.all([
      this.prisma.lesson.findMany({
        where: { status: 'published', deletedAt: null },
        select: { id: true, level: true, skill: true, type: true },
      }),
      this.prisma.lessonProgress.findMany({
        where: { userId, status: 'completed' },
        select: { lessonId: true, xpEarned: true },
      }),
      this.prisma.lessonProgress.findMany({
        where: { userId },
        orderBy: { lastAccessedAt: 'desc' },
        take: 20,
        include: { lesson: { select: { id: true, title: true, level: true, type: true, skill: true } } },
      }),
    ]);
    return { ...summarizeProgress(lessons, completed), recent };
  }

  async next(userId: string) {
    const [profile, lessonRows, completed, skillProgress, attempts] = await Promise.all([
      this.prisma.profile.findUnique({ where: { userId }, select: { currentLevel: true } }),
      this.prisma.lesson.findMany({
        where: { status: 'published', deletedAt: null },
        select: {
          id: true, slug: true, title: true, level: true, skill: true, type: true,
          sortOrder: true, xpReward: true,
          chapter: {
            select: {
              sortOrder: true, title: true,
              course: { select: { sortOrder: true, slug: true, title: true } },
            },
          },
        },
      }),
      this.prisma.lessonProgress.findMany({
        where: { userId, status: 'completed' }, select: { lessonId: true },
      }),
      this.prisma.skillProgress.findMany({ where: { userId } }),
      this.prisma.attempt.findMany({
        where: { userId }, orderBy: { createdAt: 'desc' }, take: 20,
        select: { weakSkills: true },
      }),
    ]);
    const lessons: RecommendableLesson[] = lessonRows.map((l) => ({
      id: l.id, title: l.title, level: l.level, skill: l.skill, type: l.type,
      sortOrder: l.sortOrder,
      chapterSortOrder: l.chapter.sortOrder,
      courseSortOrder: l.chapter.course.sortOrder,
    }));
    const recommendation = recommendNextLesson({
      lessons,
      completedLessonIds: new Set(completed.map((c) => c.lessonId)),
      currentLevel: profile?.currentLevel ?? 'A1',
      skillMastery: Object.fromEntries(skillProgress.map((s) => [s.skill, s.mastery])),
      weakSkills: aggregateWeakSkills(attempts.map((a) => a.weakSkills)),
    });
    const full = recommendation.lesson
      ? lessonRows.find((l) => l.id === recommendation.lesson?.id) ?? null
      : null;
    return {
      lesson: full
        ? {
            id: full.id, slug: full.slug, title: full.title, level: full.level,
            skill: full.skill, type: full.type, xpReward: full.xpReward,
            chapterTitle: full.chapter.title,
            courseSlug: full.chapter.course.slug, courseTitle: full.chapter.course.title,
          }
        : null,
      reason: recommendation.reason,
      weakSkills: recommendation.weakSkills,
      currentLevel: profile?.currentLevel ?? 'A1',
    };
  }
}
