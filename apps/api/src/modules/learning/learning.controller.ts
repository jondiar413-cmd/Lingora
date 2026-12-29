import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { cefrLevelSchema } from '../../common/schemas';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { completeLessonSchema, LearningService, type CompleteLessonDto } from './learning.service';
import {
  PlacementService, submitPlacementSchema, type SubmitPlacementDto,
} from './placement.service';

const coursesQuery = z.object({ level: cefrLevelSchema.optional() });
const lessonQuery = z.object({ locale: z.string().min(2).max(10).optional() });

@ApiTags('learning')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('learning')
export class LearningController {
  constructor(
    private readonly learning: LearningService,
    private readonly placement: PlacementService,
  ) {}
  @Get('levels') levels() { return this.learning.levels(); }
  @Get('courses')
  courses(@Query(new ZodValidationPipe(coursesQuery)) q: z.infer<typeof coursesQuery>) {
    return this.learning.courses(q.level);
  }
  @Get('courses/:slug') course(@Param('slug') slug: string) { return this.learning.course(slug); }
  @Get('lessons/:id')
  lesson(@Param('id') id: string, @Query(new ZodValidationPipe(lessonQuery)) q: z.infer<typeof lessonQuery>) {
    return this.learning.lesson(id, q.locale);
  }
  @Post('lessons/:id/complete')
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(completeLessonSchema)) dto: CompleteLessonDto,
  ) {
    return this.learning.completeLesson(user.id, id, dto);
  }
  @Get('placement/questions') placementQuestions() { return this.placement.questions(); }
  @Post('placement/submit')
  submitPlacement(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(submitPlacementSchema)) dto: SubmitPlacementDto,
  ) {
    return this.placement.submit(user.id, dto);
  }
  @Get('placement/latest') latestPlacement(@CurrentUser() user: AuthenticatedUser) {
    return this.placement.latest(user.id);
  }
  @Get('next') next(@CurrentUser() user: AuthenticatedUser) { return this.learning.next(user.id); }
  @Get('progress') progress(@CurrentUser() user: AuthenticatedUser) { return this.learning.progress(user.id); }
}
