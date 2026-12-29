import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  SyncService, syncPushSchema, syncReconcileSchema,
  type SyncPushDto, type SyncReconcileDto,
} from './sync.service';

const pullQuery = z.object({
  since: z.string().datetime().optional(),
  entityType: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/).max(64).optional(),
});

@ApiTags('sync')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Post('push')
  push(@CurrentUser() u: AuthenticatedUser, @Body(new ZodValidationPipe(syncPushSchema)) dto: SyncPushDto) {
    return this.sync.push(u.id, dto);
  }

  @Get('pull')
  pull(@CurrentUser() u: AuthenticatedUser, @Query(new ZodValidationPipe(pullQuery)) q: z.infer<typeof pullQuery>) {
    return this.sync.pull(u.id, q.since, q.entityType);
  }

  @Post('reconcile')
  reconcile(@CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(syncReconcileSchema)) dto: SyncReconcileDto) {
    return this.sync.reconcile(u.id, dto);
  }
}
