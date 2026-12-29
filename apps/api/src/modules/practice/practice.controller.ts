import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  createFlashcardSchema, PracticeService, reviewFlashcardSchema, submitQuizSchema,
  type CreateFlashcardDto, type ReviewFlashcardDto, type SubmitQuizDto,
} from './practice.service';

@ApiTags('practice')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('practice')
export class PracticeController {
  constructor(private readonly practice: PracticeService) {}
  @Get('recommendations') recommendations(@CurrentUser() user: AuthenticatedUser) {
    return this.practice.recommendations(user.id);
  }
  @Get('exercises/:id') exercise(@Param('id') id: string) { return this.practice.exerciseQuestions(id); }
  @Post('quiz/submit')
  submit(@CurrentUser() user: AuthenticatedUser, @Body(new ZodValidationPipe(submitQuizSchema)) dto: SubmitQuizDto) {
    return this.practice.submitQuiz(user.id, dto);
  }
  @Get('flashcards/due') due(@CurrentUser() user: AuthenticatedUser) { return this.practice.dueFlashcards(user.id); }
  @Post('flashcards')
  create(@CurrentUser() user: AuthenticatedUser, @Body(new ZodValidationPipe(createFlashcardSchema)) dto: CreateFlashcardDto) {
    return this.practice.createFlashcard(user.id, dto);
  }
  @Post('flashcards/:id/review')
  review(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(reviewFlashcardSchema)) dto: ReviewFlashcardDto) {
    return this.practice.reviewFlashcard(user.id, id, dto.grade);
  }
}
