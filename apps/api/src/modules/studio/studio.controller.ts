import {
  Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  attemptCustomQuizSchema, createCustomQuizSchema, createDeckSchema,
  createNoteSchema, createSavedContentSchema, createStudioFlashcardSchema,
  createTextAnalysisSchema, listFlashcardsQuerySchema, listNotesQuerySchema,
  listSavedContentQuerySchema, reviewPlanQuerySchema, StudioService,
  updateCustomQuizSchema, updateDeckSchema, updateNoteSchema,
  updateSavedContentSchema, updateStudioFlashcardSchema,
  type AttemptCustomQuizDto, type CreateCustomQuizDto, type CreateDeckDto,
  type CreateNoteDto, type CreateSavedContentDto,
  type CreateStudioFlashcardDto, type CreateTextAnalysisDto,
  type ListFlashcardsQuery, type ListNotesQuery, type ListSavedContentQuery,
  type ReviewPlanQuery, type UpdateCustomQuizDto, type UpdateDeckDto,
  type UpdateNoteDto, type UpdateSavedContentDto,
  type UpdateStudioFlashcardDto,
} from './studio.service';

/** Personal Learning Studio: everything is private to the signed-in user. */
@ApiTags('studio')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('studio')
export class StudioController {
  constructor(private readonly studio: StudioService) {}

  // Notes
  @Get('notes')
  listNotes(@CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listNotesQuerySchema)) q: ListNotesQuery) {
    return this.studio.listNotes(user.id, q);
  }
  @Post('notes')
  createNote(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createNoteSchema)) dto: CreateNoteDto) {
    return this.studio.createNote(user.id, dto);
  }
  @Get('notes/:id') getNote(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.getNote(user.id, id);
  }
  @Patch('notes/:id')
  updateNote(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(updateNoteSchema)) dto: UpdateNoteDto) {
    return this.studio.updateNote(user.id, id, dto);
  }
  @Delete('notes/:id') deleteNote(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.deleteNote(user.id, id);
  }

  // Decks + custom flashcards
  @Get('decks') listDecks(@CurrentUser() user: AuthenticatedUser) {
    return this.studio.listDecks(user.id);
  }
  @Post('decks')
  createDeck(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createDeckSchema)) dto: CreateDeckDto) {
    return this.studio.createDeck(user.id, dto);
  }
  @Get('decks/:id') getDeck(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.getDeck(user.id, id);
  }
  @Patch('decks/:id')
  updateDeck(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(updateDeckSchema)) dto: UpdateDeckDto) {
    return this.studio.updateDeck(user.id, id, dto);
  }
  @Delete('decks/:id') deleteDeck(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.deleteDeck(user.id, id);
  }
  @Get('flashcards')
  listFlashcards(@CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listFlashcardsQuerySchema)) q: ListFlashcardsQuery) {
    return this.studio.listFlashcards(user.id, q);
  }
  @Post('flashcards')
  createFlashcard(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createStudioFlashcardSchema)) dto: CreateStudioFlashcardDto) {
    return this.studio.createFlashcard(user.id, dto);
  }
  @Patch('flashcards/:id')
  updateFlashcard(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(updateStudioFlashcardSchema)) dto: UpdateStudioFlashcardDto) {
    return this.studio.updateFlashcard(user.id, id, dto);
  }
  @Delete('flashcards/:id')
  deleteFlashcard(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.deleteFlashcard(user.id, id);
  }

  // Custom quizzes
  @Get('quizzes') listQuizzes(@CurrentUser() user: AuthenticatedUser) {
    return this.studio.listQuizzes(user.id);
  }
  @Post('quizzes')
  createQuiz(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCustomQuizSchema)) dto: CreateCustomQuizDto) {
    return this.studio.createQuiz(user.id, dto);
  }
  @Get('quizzes/:id') getQuiz(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.getQuiz(user.id, id);
  }
  @Get('quizzes/:id/take') takeQuiz(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.takeQuiz(user.id, id);
  }
  @Patch('quizzes/:id')
  updateQuiz(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCustomQuizSchema)) dto: UpdateCustomQuizDto) {
    return this.studio.updateQuiz(user.id, id, dto);
  }
  @Delete('quizzes/:id') deleteQuiz(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.deleteQuiz(user.id, id);
  }
  @Post('quizzes/:id/attempts')
  attemptQuiz(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(attemptCustomQuizSchema)) dto: AttemptCustomQuizDto) {
    return this.studio.attemptQuiz(user.id, id, dto);
  }
  @Get('quizzes/:id/attempts')
  listQuizAttempts(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.listQuizAttempts(user.id, id);
  }

  // Saved-content library
  @Get('saved')
  listSaved(@CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listSavedContentQuerySchema)) q: ListSavedContentQuery) {
    return this.studio.listSavedContent(user.id, q);
  }
  @Post('saved')
  saveContent(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSavedContentSchema)) dto: CreateSavedContentDto) {
    return this.studio.saveContent(user.id, dto);
  }
  @Patch('saved/:id')
  updateSaved(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(updateSavedContentSchema)) dto: UpdateSavedContentDto) {
    return this.studio.updateSavedContent(user.id, id, dto);
  }
  @Delete('saved/:id') deleteSaved(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.deleteSavedContent(user.id, id);
  }

  // Personal review plan (SRS queue summary)
  @Get('review-plan')
  reviewPlan(@CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(reviewPlanQuerySchema)) q: ReviewPlanQuery) {
    return this.studio.reviewPlan(user.id, q);
  }

  // Text analysis (AI feedback when configured; honest state otherwise)
  @Get('text-analyses') listTextAnalyses(@CurrentUser() user: AuthenticatedUser) {
    return this.studio.listTextAnalyses(user.id);
  }
  @Post('text-analyses')
  createTextAnalysis(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createTextAnalysisSchema)) dto: CreateTextAnalysisDto) {
    return this.studio.createTextAnalysis(user.id, dto);
  }
  @Get('text-analyses/:id')
  getTextAnalysis(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.getTextAnalysis(user.id, id);
  }
  @Post('text-analyses/:id/retry')
  retryTextAnalysis(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.retryTextAnalysis(user.id, id);
  }
  @Delete('text-analyses/:id')
  deleteTextAnalysis(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.studio.deleteTextAnalysis(user.id, id);
  }
}
