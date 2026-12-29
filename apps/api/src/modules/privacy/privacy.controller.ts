import { Body, Controller, Delete, Get, Patch, Put, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  consentUpdateSchema, deleteAccountSchema, preferencesUpdateSchema,
  PrivacyService,
  type ConsentUpdateDto, type DeleteAccountDto, type PreferencesUpdateDto,
} from './privacy.service';

/**
 * Data-rights endpoints (authenticated, own data only — the user id always
 * comes from the access token, never from the request):
 *   GET    /privacy/export       JSON download of the user's data
 *   GET    /privacy/consents     current consent states + policy version
 *   PUT    /privacy/consents     grant/revoke consents (ledgered)
 *   GET    /privacy/preferences  profile visibility/messaging preferences
 *   PATCH  /privacy/preferences  update those preferences
 *   DELETE /privacy/account      soft-delete + anonymise + schedule purge
 */
@ApiTags('privacy')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('privacy')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Get('export')
  async export(@CurrentUser() user: AuthenticatedUser, @Res() res: Response): Promise<void> {
    const data = await this.privacy.exportData(user.id);
    res
      .status(200)
      .setHeader('Content-Type', 'application/json; charset=utf-8')
      .setHeader('Content-Disposition', 'attachment; filename="lingora-data-export.json"')
      .setHeader('Cache-Control', 'no-store')
      .send(JSON.stringify(data, null, 2));
  }

  @Get('consents')
  consents(@CurrentUser() user: AuthenticatedUser) {
    return this.privacy.getConsents(user.id);
  }

  @Put('consents')
  updateConsents(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(consentUpdateSchema)) dto: ConsentUpdateDto,
  ) {
    return this.privacy.updateConsents(user.id, dto);
  }

  @Get('preferences')
  preferences(@CurrentUser() user: AuthenticatedUser) {
    return this.privacy.getPreferences(user.id);
  }

  @Patch('preferences')
  updatePreferences(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(preferencesUpdateSchema)) dto: PreferencesUpdateDto,
  ) {
    return this.privacy.updatePreferences(user.id, dto);
  }

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Delete('account')
  deleteAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(deleteAccountSchema)) dto: DeleteAccountDto,
  ) {
    return this.privacy.deleteAccount(user.id, dto);
  }
}
