import { Body, Controller, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  ProgressService, claimChallengeSchema, recordActivitySchema, weeklyGoalSchema,
  type ClaimChallengeDto, type RecordActivityDto, type WeeklyGoalDto,
} from './progress.service';

const todayQuery = z.object({ today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
const leaderboardQuery = todayQuery.extend({
  period: z.enum(['weekly', 'all-time']).default('weekly'),
  scope: z.enum(['global', 'friends']).default('global'),
});

@ApiTags('progress')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('progress')
export class ProgressController {
  constructor(private readonly progress: ProgressService) {}

  @Get('dashboard')
  dashboard(@CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(todayQuery)) q: z.infer<typeof todayQuery>) {
    return this.progress.dashboard(user.id, q.today);
  }

  @Post('activity')
  record(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(recordActivitySchema)) dto: RecordActivityDto) {
    return this.progress.recordActivity(user.id, dto);
  }

  @Get('achievements')
  achievements(@CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(todayQuery)) q: z.infer<typeof todayQuery>) {
    return this.progress.achievements(user.id, q.today);
  }

  @Get('weekly-goal')
  weeklyGoal(@CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(todayQuery)) q: z.infer<typeof todayQuery>) {
    return this.progress.weeklyGoal(user.id, q.today);
  }

  @Put('weekly-goal')
  setWeeklyGoal(@CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(weeklyGoalSchema)) dto: WeeklyGoalDto) {
    return this.progress.setWeeklyGoal(user.id, dto);
  }

  @Get('leaderboard')
  leaderboard(@CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(leaderboardQuery)) q: z.infer<typeof leaderboardQuery>) {
    return this.progress.leaderboard(user.id, q.period, q.scope, q.today);
  }

  @Get('challenges')
  challenges(@CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(todayQuery)) q: z.infer<typeof todayQuery>) {
    return this.progress.challenges(user.id, q.today);
  }

  @Post('challenges/:id/claim')
  claim(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(claimChallengeSchema)) dto: ClaimChallengeDto) {
    return this.progress.claimChallenge(user.id, id, dto.today);
  }
}
