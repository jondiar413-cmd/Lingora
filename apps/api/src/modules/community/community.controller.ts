import {
  Body, Controller, Delete, Get, Param, Post, Query, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard, type AuthenticatedUser } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { COMMUNITY_RATE_LIMIT, MESSAGE_RATE_LIMIT } from '../../common/rate-limit/rate-limit.config';
import {
  CommunityService, createChallengeSchema, createGroupSchema, directMessageSchema,
  moderationActionSchema, postMessageSchema, reportSchema, sharedPostSchema,
  type CreateChallengeDto, type CreateGroupDto, type DirectMessageDto,
  type ModerationActionDto, type PostMessageDto, type ReportDto, type SharedPostDto,
} from './community.service';

const respondSchema = z.object({ accept: z.boolean() });
const searchQuery = z.object({ q: z.string().min(2).max(80) });
const groupsQuery = z.object({ scope: z.enum(['public', 'mine']).default('public') });
const threadQuery = z.object({
  after: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
const afterQuery = z.object({ after: z.string().datetime().optional() });
const postsQuery = z.object({ authorId: z.string().min(1).optional() });
const queueQuery = z.object({
  status: z.enum(['open', 'reviewing', 'resolved', 'dismissed']).default('open'),
});

const communityThrottle = Throttle({
  default: { ttl: COMMUNITY_RATE_LIMIT.ttlMs, limit: COMMUNITY_RATE_LIMIT.limit },
});
const messageThrottle = Throttle({
  default: { ttl: MESSAGE_RATE_LIMIT.ttlMs, limit: MESSAGE_RATE_LIMIT.limit },
});

@ApiTags('community')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('community')
export class CommunityController {
  constructor(private readonly community: CommunityService) {}

  // Friends
  @Get('friends') friends(@CurrentUser() u: AuthenticatedUser) { return this.community.friends(u.id); }
  @Get('friends/requests') friendRequests(@CurrentUser() u: AuthenticatedUser) {
    return this.community.friendRequests(u.id);
  }
  @communityThrottle
  @Post('friends/:userId/request') request(@CurrentUser() u: AuthenticatedUser, @Param('userId') id: string) {
    return this.community.requestFriend(u.id, id);
  }
  @Post('friends/:friendId/respond')
  respond(@CurrentUser() u: AuthenticatedUser, @Param('friendId') id: string,
    @Body(new ZodValidationPipe(respondSchema)) dto: z.infer<typeof respondSchema>) {
    return this.community.respondFriend(u.id, id, dto.accept);
  }
  @Delete('friends/:userId') removeFriend(@CurrentUser() u: AuthenticatedUser, @Param('userId') id: string) {
    return this.community.removeFriend(u.id, id);
  }

  // Search / profiles (privacy + block aware)
  @communityThrottle
  @Get('users/search')
  search(@CurrentUser() u: AuthenticatedUser, @Query(new ZodValidationPipe(searchQuery)) q: z.infer<typeof searchQuery>) {
    return this.community.searchUsers(u.id, q.q);
  }
  @Get('users/:id') profile(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    return this.community.viewProfile(u.id, id);
  }

  // Direct messages (REST polling: GET .../messages?after=<ISO cursor>)
  @Get('conversations') conversations(@CurrentUser() u: AuthenticatedUser) {
    return this.community.conversations(u.id);
  }
  @Get('conversations/:userId/messages')
  thread(@CurrentUser() u: AuthenticatedUser, @Param('userId') id: string,
    @Query(new ZodValidationPipe(threadQuery)) q: z.infer<typeof threadQuery>) {
    return this.community.directMessages(u.id, id, q.after, q.limit);
  }
  @messageThrottle
  @Post('conversations/:userId/messages')
  sendDm(@CurrentUser() u: AuthenticatedUser, @Param('userId') id: string,
    @Body(new ZodValidationPipe(directMessageSchema)) dto: DirectMessageDto) {
    return this.community.sendDirectMessage(u.id, id, dto);
  }
  @Post('conversations/:userId/read')
  markRead(@CurrentUser() u: AuthenticatedUser, @Param('userId') id: string) {
    return this.community.markConversationRead(u.id, id);
  }

  // Groups
  @Get('groups')
  groups(@CurrentUser() u: AuthenticatedUser, @Query(new ZodValidationPipe(groupsQuery)) q: z.infer<typeof groupsQuery>) {
    return this.community.listGroups(u.id, q.scope);
  }
  @Post('groups')
  createGroup(@CurrentUser() u: AuthenticatedUser, @Body(new ZodValidationPipe(createGroupSchema)) dto: CreateGroupDto) {
    return this.community.createGroup(u.id, dto);
  }
  @Get('groups/:id') group(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    return this.community.getGroup(u.id, id);
  }
  @Post('groups/:id/join') join(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    return this.community.joinGroup(u.id, id);
  }
  @Post('groups/:id/leave') leave(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    return this.community.leaveGroup(u.id, id);
  }
  @Get('groups/:id/messages')
  messages(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string,
    @Query(new ZodValidationPipe(afterQuery)) q: z.infer<typeof afterQuery>) {
    return this.community.groupMessages(u.id, id, q.after);
  }
  @messageThrottle
  @Post('groups/:id/messages')
  post(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(postMessageSchema)) dto: PostMessageDto) {
    return this.community.postMessage(u.id, id, dto);
  }

  // Group challenges
  @Get('groups/:id/challenges')
  challenges(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    return this.community.listGroupChallenges(u.id, id);
  }
  @Post('groups/:id/challenges')
  createChallenge(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(createChallengeSchema)) dto: CreateChallengeDto) {
    return this.community.createGroupChallenge(u.id, id, dto);
  }
  @Post('groups/:id/challenges/:challengeId/join')
  joinChallenge(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string,
    @Param('challengeId') challengeId: string) {
    return this.community.joinGroupChallenge(u.id, id, challengeId);
  }
  @Get('groups/:id/challenges/:challengeId/leaderboard')
  challengeLeaderboard(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string,
    @Param('challengeId') challengeId: string) {
    return this.community.groupChallengeLeaderboard(u.id, id, challengeId);
  }

  // Shared content
  @Get('posts')
  posts(@CurrentUser() u: AuthenticatedUser, @Query(new ZodValidationPipe(postsQuery)) q: z.infer<typeof postsQuery>) {
    return this.community.listPosts(u.id, q.authorId);
  }
  @communityThrottle
  @Post('posts')
  createPost(@CurrentUser() u: AuthenticatedUser, @Body(new ZodValidationPipe(sharedPostSchema)) dto: SharedPostDto) {
    return this.community.createPost(u.id, dto);
  }
  @Delete('posts/:id') deletePost(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    return this.community.deletePost(u.id, id);
  }

  // Reports / blocks
  @communityThrottle
  @Post('reports')
  report(@CurrentUser() u: AuthenticatedUser, @Body(new ZodValidationPipe(reportSchema)) dto: ReportDto) {
    return this.community.report(u.id, dto);
  }
  @Get('blocks') blocks(@CurrentUser() u: AuthenticatedUser) { return this.community.listBlocks(u.id); }
  @Post('blocks/:userId') block(@CurrentUser() u: AuthenticatedUser, @Param('userId') id: string) {
    return this.community.block(u.id, id);
  }
  @Delete('blocks/:userId') unblock(@CurrentUser() u: AuthenticatedUser, @Param('userId') id: string) {
    return this.community.unblock(u.id, id);
  }

  // Moderation queue (RBAC: editor/admin; suspend additionally admin-only)
  @Roles('editor', 'admin')
  @Get('moderation/reports')
  moderationQueue(@Query(new ZodValidationPipe(queueQuery)) q: z.infer<typeof queueQuery>) {
    return this.community.moderationQueue(q.status);
  }
  @Roles('editor', 'admin')
  @Post('moderation/reports/:id/action')
  moderate(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string,
    @Body(new ZodValidationPipe(moderationActionSchema)) dto: ModerationActionDto) {
    return this.community.moderate(u, id, dto);
  }
}
