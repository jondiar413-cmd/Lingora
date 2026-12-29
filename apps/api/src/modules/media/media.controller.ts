import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { MediaService, requestUploadSchema, type RequestUploadDto } from './media.service';

@ApiTags('media')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}
  @Get('mine') mine(@CurrentUser() u: AuthenticatedUser) { return this.media.listMine(u.id); }
  @Post('uploads')
  request(@CurrentUser() u: AuthenticatedUser, @Body(new ZodValidationPipe(requestUploadSchema)) dto: RequestUploadDto) {
    return this.media.requestUpload(u.id, dto);
  }
  @Post('uploads/:id/complete') complete(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    return this.media.completeUpload(u.id, id);
  }
}
