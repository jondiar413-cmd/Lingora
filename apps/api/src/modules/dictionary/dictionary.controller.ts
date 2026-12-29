import { Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { DictionaryService } from './dictionary.service';

const searchQuery = z.object({
  q: z.string().min(1).max(64),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

@ApiTags('dictionary')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('dictionary')
export class DictionaryController {
  constructor(private readonly dictionary: DictionaryService) {}
  @Get('search')
  search(@Query(new ZodValidationPipe(searchQuery)) q: z.infer<typeof searchQuery>) {
    return this.dictionary.search(q.q, q.limit);
  }
  @Get('saved') saved(@CurrentUser() user: AuthenticatedUser) { return this.dictionary.saved(user.id); }
  @Get(':id') entry(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.dictionary.entry(id, user.id);
  }
  @Post(':id/save') save(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.dictionary.save(user.id, id);
  }
  @Delete(':id/save') unsave(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.dictionary.unsave(user.id, id);
  }
}
