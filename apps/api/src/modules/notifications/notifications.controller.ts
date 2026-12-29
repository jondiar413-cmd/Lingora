import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}
  @Get() list(@CurrentUser() u: AuthenticatedUser) { return this.notifications.list(u.id); }
  @Post('read-all') readAll(@CurrentUser() u: AuthenticatedUser) { return this.notifications.markAllRead(u.id); }
  @Post(':id/read') read(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    return this.notifications.markRead(u.id, id);
  }
}
