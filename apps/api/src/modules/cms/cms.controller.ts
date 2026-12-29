import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  CmsService, lessonsQuerySchema, patchLessonSchema, patchVocabularySchema, publishSchema,
  upsertCourseSchema, upsertLessonSchema, upsertVocabularySchema, vocabularyQuerySchema,
  type LessonsQuery, type PatchLessonDto, type PatchVocabularyDto, type UpsertCourseDto,
  type UpsertLessonDto, type UpsertVocabularyDto, type VocabularyQuery,
} from './cms.service';

/**
 * CMS RBAC: viewer/editor/admin may read (including drafts);
 * only editor/admin may mutate. Method-level @Roles overrides the class one
 * (RolesGuard uses getAllAndOverride: handler first).
 */
@ApiTags('cms')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('viewer', 'editor', 'admin')
@Controller('cms')
export class CmsController {
  constructor(private readonly cms: CmsService) {}

  @Get('courses') courses() { return this.cms.listCourses(); }

  @Roles('editor', 'admin')
  @Post('courses')
  createCourse(@CurrentUser() u: AuthenticatedUser, @Body(new ZodValidationPipe(upsertCourseSchema)) dto: UpsertCourseDto) {
    return this.cms.createCourse(u.id, dto);
  }

  @Roles('editor', 'admin')
  @Patch('courses/:id')
  updateCourse(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(upsertCourseSchema)) dto: UpsertCourseDto) {
    return this.cms.updateCourse(u.id, id, dto);
  }

  @Roles('editor', 'admin')
  @Patch('courses/:id/status')
  courseStatus(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(publishSchema)) dto: z.infer<typeof publishSchema>) {
    return this.cms.setCourseStatus(u.id, id, dto.status);
  }

  @Get('lessons')
  lessons(@Query(new ZodValidationPipe(lessonsQuerySchema)) q: LessonsQuery) {
    return this.cms.listLessons(q);
  }

  @Get('lessons/:id') lesson(@Param('id') id: string) { return this.cms.getLesson(id); }

  @Roles('editor', 'admin')
  @Post('lessons')
  createLesson(@CurrentUser() u: AuthenticatedUser, @Body(new ZodValidationPipe(upsertLessonSchema)) dto: UpsertLessonDto) {
    return this.cms.createLesson(u.id, dto);
  }

  @Roles('editor', 'admin')
  @Patch('lessons/:id')
  updateLesson(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(patchLessonSchema)) dto: PatchLessonDto) {
    return this.cms.updateLesson(u.id, id, dto);
  }

  @Roles('editor', 'admin')
  @Patch('lessons/:id/status')
  lessonStatus(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(publishSchema)) dto: z.infer<typeof publishSchema>) {
    return this.cms.setLessonStatus(u.id, id, dto.status);
  }

  @Get('vocabulary')
  vocabulary(@Query(new ZodValidationPipe(vocabularyQuerySchema)) q: VocabularyQuery) {
    return this.cms.listVocabulary(q);
  }

  @Roles('editor', 'admin')
  @Post('vocabulary')
  createVocabulary(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertVocabularySchema)) dto: UpsertVocabularyDto,
  ) {
    return this.cms.createVocabulary(u.id, dto);
  }

  @Roles('editor', 'admin')
  @Patch('vocabulary/:id')
  updateVocabulary(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(patchVocabularySchema)) dto: PatchVocabularyDto) {
    return this.cms.updateVocabulary(u.id, id, dto);
  }

  @Roles('editor', 'admin')
  @Patch('vocabulary/:id/status')
  vocabularyStatus(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(publishSchema)) dto: z.infer<typeof publishSchema>) {
    return this.cms.setVocabularyStatus(u.id, id, dto.status);
  }
}
