import {
  Body, Controller, Delete, Get, Param, Post, Put, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  NotificationPreferencesService, notificationPreferencesSchema, pushTokenSchema,
  type NotificationPreferences, type PushTokenDto,
} from './notification-preferences.service';

/**
 * Separate controller (new file) so the existing notifications inbox
 * controller is untouched. Routes:
 *   GET    /notifications/preferences
 *   PUT    /notifications/preferences
 *   POST   /notifications/push-token
 *   DELETE /notifications/push-token/:deviceId
 */
@ApiTags('notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationPreferencesController {
  constructor(private readonly prefs: NotificationPreferencesService) {}

  @Get('preferences')
  get(@CurrentUser() u: AuthenticatedUser) {
    return this.prefs.getPreferences(u.id);
  }

  @Put('preferences')
  update(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(notificationPreferencesSchema)) dto: NotificationPreferences,
  ) {
    return this.prefs.updatePreferences(u.id, dto);
  }

  @Post('push-token')
  register(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(pushTokenSchema)) dto: PushTokenDto,
  ) {
    return this.prefs.registerPushToken(u.id, dto);
  }

  @Delete('push-token/:deviceId')
  unregister(@CurrentUser() u: AuthenticatedUser, @Param('deviceId') deviceId: string) {
    return this.prefs.unregisterPushToken(u.id, deviceId);
  }
}
