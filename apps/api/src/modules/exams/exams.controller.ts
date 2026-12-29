import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { COMMUNITY_RATE_LIMIT } from '../../common/rate-limit/rate-limit.config';
import {
  ExamsService, autosaveSchema, buildExamSchema, submitExamSchema,
  type AutosaveDto, type BuildExamDto, type SubmitExamDto,
} from './exams.service';

const examThrottle = Throttle({
  default: { ttl: COMMUNITY_RATE_LIMIT.ttlMs, limit: COMMUNITY_RATE_LIMIT.limit },
});

@ApiTags('exams')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('exams')
export class ExamsController {
  constructor(private readonly exams: ExamsService) {}

  @Get() list() { return this.exams.list(); }
  @Get('templates') templates() { return this.exams.templates(); }
  @Get('attempts') history(@CurrentUser() user: AuthenticatedUser) { return this.exams.history(user.id); }

  @examThrottle
  @Post('build')
  build(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(buildExamSchema)) dto: BuildExamDto) {
    return this.exams.build(user.id, dto);
  }

  @Post('templates/:slug/start')
  startTemplate(@CurrentUser() user: AuthenticatedUser, @Param('slug') slug: string) {
    return this.exams.startTemplate(user.id, slug);
  }

  @Post(':id/start') start(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.exams.start(user.id, id);
  }

  @Patch('attempts/:attemptId/answers')
  autosave(@CurrentUser() user: AuthenticatedUser, @Param('attemptId') attemptId: string,
    @Body(new ZodValidationPipe(autosaveSchema)) dto: AutosaveDto) {
    return this.exams.autosave(user.id, attemptId, dto);
  }

  @Post('attempts/:attemptId/submit')
  submit(@CurrentUser() user: AuthenticatedUser, @Param('attemptId') attemptId: string,
    @Body(new ZodValidationPipe(submitExamSchema)) dto: SubmitExamDto) {
    return this.exams.submit(user.id, attemptId, dto);
  }

  @Get('attempts/:attemptId/report')
  report(@CurrentUser() user: AuthenticatedUser, @Param('attemptId') attemptId: string) {
    return this.exams.report(user.id, attemptId);
  }
}
