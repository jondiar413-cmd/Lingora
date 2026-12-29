import { Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../common/prisma/prisma.service';
import { cefrLevelSchema } from '../../common/schemas';

export const upsertCourseSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/).max(80),
  title: z.string().min(1).max(160),
  description: z.string().max(2000).default(''),
  level: cefrLevelSchema,
  sortOrder: z.number().int().min(0).default(0),
});
export type UpsertCourseDto = z.infer<typeof upsertCourseSchema>;

export const upsertLessonSchema = z.object({
  chapterId: z.string().min(1),
  slug: z.string().regex(/^[a-z0-9-]+$/).max(80),
  title: z.string().min(1).max(160),
  level: cefrLevelSchema,
  xpReward: z.number().int().min(0).max(500).default(10),
  blocks: z.array(z.record(z.unknown())).default([]),
});
export type UpsertLessonDto = z.infer<typeof upsertLessonSchema>;

/** Partial lesson edit (PATCH); at least one field required. */
export const patchLessonSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  slug: z.string().regex(/^[a-z0-9-]+$/).max(80).optional(),
  level: cefrLevelSchema.optional(),
  type: z.enum(['reading', 'listening', 'speaking', 'writing', 'grammar', 'vocabulary', 'mixed']).optional(),
  skill: z.enum(['listening', 'speaking', 'reading', 'writing', 'grammar', 'vocabulary', 'pronunciation']).nullable().optional(),
  xpReward: z.number().int().min(0).max(500).optional(),
  sortOrder: z.number().int().min(0).optional(),
  blocks: z.array(z.record(z.unknown())).optional(),
}).refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type PatchLessonDto = z.infer<typeof patchLessonSchema>;

export const publishSchema = z.object({ status: z.enum(['draft', 'published', 'archived']) });
export type ContentStatusDto = z.infer<typeof publishSchema>['status'];

const stringList = z.array(z.string().max(500)).max(50).default([]);

export const upsertVocabularySchema = z.object({
  headword: z.string().min(1).max(80),
  partOfSpeech: z.string().min(1).max(40),
  ipa: z.string().max(80).default(''),
  level: cefrLevelSchema.optional(),
  definition: z.string().min(1).max(2000),
  faTranslation: z.string().max(500).default(''),
  exampleEn: z.string().max(1000).default(''),
  exampleFa: z.string().max(1000).default(''),
  examples: stringList,
  synonyms: stringList,
  antonyms: stringList,
  collocations: stringList,
  wordFamily: stringList,
});
export type UpsertVocabularyDto = z.infer<typeof upsertVocabularySchema>;

export const patchVocabularySchema = upsertVocabularySchema.partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type PatchVocabularyDto = z.infer<typeof patchVocabularySchema>;

export const vocabularyQuerySchema = z.object({
  q: z.string().min(1).max(64).optional(),
  status: z.enum(['draft', 'published', 'archived']).optional(),
  level: cefrLevelSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type VocabularyQuery = z.infer<typeof vocabularyQuerySchema>;

export const lessonsQuerySchema = z.object({
  status: z.enum(['draft', 'published', 'archived']).optional(),
  level: cefrLevelSchema.optional(),
  chapterId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type LessonsQuery = z.infer<typeof lessonsQuerySchema>;

/**
 * Content management. RBAC is enforced in the controller: viewer = read-only,
 * editor/admin = mutations. Every mutation writes a ContentVersion snapshot
 * + AuditLog row (action cms.<entity>.<verb>).
 * TODO: chapter/exercise/question CRUD (same pattern), media picker,
 * review workflow (draft -> in-review -> published).
 */
@Injectable()
export class CmsService {
  constructor(private readonly prisma: PrismaService) {}

  listCourses() {
    return this.prisma.course.findMany({ where: { deletedAt: null }, orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }] });
  }

  async createCourse(actorId: string, dto: UpsertCourseDto) {
    const course = await this.prisma.course.create({ data: { ...dto, authorId: actorId } });
    await this.snapshot(actorId, 'course', course.id, course, 'create');
    return course;
  }

  async updateCourse(actorId: string, id: string, dto: UpsertCourseDto) {
    await this.mustFindCourse(id);
    const course = await this.prisma.course.update({ where: { id }, data: dto });
    await this.snapshot(actorId, 'course', id, course, 'update');
    return course;
  }

  async setCourseStatus(actorId: string, id: string, status: ContentStatusDto) {
    await this.mustFindCourse(id);
    const course = await this.prisma.course.update({ where: { id }, data: { status } });
    await this.snapshot(actorId, 'course', id, course, status === 'published' ? 'publish' : 'status');
    return course;
  }

  listLessons(query: LessonsQuery) {
    return this.prisma.lesson.findMany({
      where: {
        deletedAt: null,
        ...(query.status ? { status: query.status } : {}),
        ...(query.level ? { level: query.level } : {}),
        ...(query.chapterId ? { chapterId: query.chapterId } : {}),
      },
      orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }],
      take: query.limit ?? 100,
    });
  }

  async getLesson(id: string) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id, deletedAt: null },
      include: { exercises: { where: { deletedAt: null }, orderBy: { sortOrder: 'asc' } } },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    return lesson;
  }

  async createLesson(actorId: string, dto: UpsertLessonDto) {
    const lesson = await this.prisma.lesson.create({
      data: { ...dto, blocks: dto.blocks as unknown as object[] },
    });
    await this.snapshot(actorId, 'lesson', lesson.id, lesson, 'create');
    return lesson;
  }

  async updateLesson(actorId: string, id: string, dto: PatchLessonDto) {
    await this.mustFindLesson(id);
    const { blocks, ...rest } = dto;
    const lesson = await this.prisma.lesson.update({
      where: { id },
      data: { ...rest, ...(blocks ? { blocks: blocks as unknown as object[] } : {}) },
    });
    await this.snapshot(actorId, 'lesson', id, lesson, 'update');
    return lesson;
  }

  async setLessonStatus(actorId: string, id: string, status: ContentStatusDto) {
    await this.mustFindLesson(id);
    const lesson = await this.prisma.lesson.update({ where: { id }, data: { status } });
    await this.snapshot(actorId, 'lesson', id, lesson, status === 'published' ? 'publish' : 'status');
    return lesson;
  }

  listVocabulary(query: VocabularyQuery) {
    return this.prisma.vocabularyEntry.findMany({
      where: {
        deletedAt: null,
        ...(query.q ? { headword: { contains: query.q, mode: 'insensitive' as const } } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.level ? { level: query.level } : {}),
      },
      orderBy: { headword: 'asc' },
      take: query.limit ?? 50,
    });
  }

  async createVocabulary(actorId: string, dto: UpsertVocabularyDto) {
    // New entries start as drafts; publish explicitly via the status route.
    const entry = await this.prisma.vocabularyEntry.create({
      data: { ...dto, status: 'draft' },
    });
    await this.snapshot(actorId, 'vocabulary', entry.id, entry, 'create');
    return entry;
  }

  async updateVocabulary(actorId: string, id: string, dto: PatchVocabularyDto) {
    await this.mustFindVocabulary(id);
    const entry = await this.prisma.vocabularyEntry.update({ where: { id }, data: dto });
    await this.snapshot(actorId, 'vocabulary', id, entry, 'update');
    return entry;
  }

  async setVocabularyStatus(actorId: string, id: string, status: ContentStatusDto) {
    await this.mustFindVocabulary(id);
    const entry = await this.prisma.vocabularyEntry.update({ where: { id }, data: { status } });
    await this.snapshot(actorId, 'vocabulary', id, entry, status === 'published' ? 'publish' : 'status');
    return entry;
  }

  private async mustFindCourse(id: string): Promise<void> {
    const course = await this.prisma.course.findFirst({ where: { id, deletedAt: null } });
    if (!course) throw new NotFoundException('Course not found');
  }

  private async mustFindLesson(id: string): Promise<void> {
    const lesson = await this.prisma.lesson.findFirst({ where: { id, deletedAt: null } });
    if (!lesson) throw new NotFoundException('Lesson not found');
  }

  private async mustFindVocabulary(id: string): Promise<void> {
    const entry = await this.prisma.vocabularyEntry.findFirst({ where: { id, deletedAt: null } });
    if (!entry) throw new NotFoundException('Vocabulary entry not found');
  }

  private async snapshot(
    actorId: string, entityType: string, entityId: string, payload: unknown, verb = 'save',
  ): Promise<void> {
    const last = await this.prisma.contentVersion.findFirst({
      where: { entityType, entityId }, orderBy: { version: 'desc' }, select: { version: true },
    });
    await this.prisma.$transaction([
      this.prisma.contentVersion.create({
        data: { entityType, entityId, version: (last?.version ?? 0) + 1,
          payload: JSON.parse(JSON.stringify(payload)) as object, authorId: actorId },
      }),
      this.prisma.auditLog.create({
        data: { actorId, action: `cms.${entityType}.${verb}`, entityType, entityId },
      }),
    ]);
  }
}
