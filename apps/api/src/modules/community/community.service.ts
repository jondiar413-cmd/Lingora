import {
  BadRequestException, ForbiddenException, HttpStatus, Injectable, NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import type { ReportStatus } from '@prisma/client';
import { ApiError } from '../../common/errors/api-error';
import { PrismaService } from '../../common/prisma/prisma.service';
import { canMessage, canViewProfile, type PrivacyInput } from '../../common/shared-phase4';

export const createGroupSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(500).default(''),
  visibility: z.enum(['public', 'private']).default('public'),
});
export type CreateGroupDto = z.infer<typeof createGroupSchema>;

export const postMessageSchema = z.object({
  body: z.string().min(1).max(2000),
  parentId: z.string().min(1).optional(),
});
export type PostMessageDto = z.infer<typeof postMessageSchema>;

export const reportSchema = z.object({
  targetType: z.enum(['message', 'group', 'user', 'post', 'direct_message']),
  targetId: z.string().min(1),
  reportedUserId: z.string().min(1).optional(),
  reason: z.string().min(3).max(500),
});
export type ReportDto = z.infer<typeof reportSchema>;

export const directMessageSchema = z.object({ body: z.string().min(1).max(2000) });
export type DirectMessageDto = z.infer<typeof directMessageSchema>;

export const createChallengeSchema = z.object({
  title: z.string().min(2).max(120),
  metric: z.enum(['xp', 'lessons', 'reviews', 'minutes']).default('xp'),
  target: z.number().int().min(1).max(1_000_000),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
}).refine((v) => new Date(v.endsAt) > new Date(v.startsAt), 'endsAt must be after startsAt');
export type CreateChallengeDto = z.infer<typeof createChallengeSchema>;

export const sharedPostSchema = z.object({
  kind: z.enum(['post', 'achievement', 'lesson', 'vocabulary', 'tip']).default('post'),
  title: z.string().max(160).default(''),
  body: z.string().min(1).max(4000),
  visibility: z.enum(['public', 'friends', 'group', 'private']).default('public'),
  groupId: z.string().min(1).optional(),
  metadata: z.record(z.unknown()).default({}),
}).refine((v) => v.visibility !== 'group' || Boolean(v.groupId),
  'groupId is required for group-visible posts');
export type SharedPostDto = z.infer<typeof sharedPostSchema>;

export const moderationActionSchema = z.object({
  action: z.enum(['dismiss', 'remove_content', 'warn', 'suspend_user', 'restore_content']),
  note: z.string().max(1000).default(''),
});
export type ModerationActionDto = z.infer<typeof moderationActionSchema>;

const PROFILE_SELECT = {
  displayName: true, currentLevel: true, avatarUrl: true,
  visibility: true, progressSharing: true, messagingPolicy: true,
} as const;

interface ProfileRow {
  displayName: string; currentLevel: string; avatarUrl: string | null;
  visibility: string; progressSharing: string; messagingPolicy: string;
}

/**
 * Friends, privacy-aware search/profiles, direct messages (REST,
 * polling-ready with `after` cursors — no WebSocket gateway yet; that needs
 * @nestjs/websockets and is deliberately deferred), groups, group challenges
 * with activity-derived leaderboards, shared-content posts, reports/blocks
 * and the admin/editor moderation queue.
 *
 * A block in either direction hides profiles/search results, stops DMs and
 * friend requests, and filters the blocked author's group messages/posts
 * out of the blocker's reads.
 */
@Injectable()
export class CommunityService {
  constructor(private readonly prisma: PrismaService) {}

  private async isBlockedEitherWay(userId: string, otherId: string): Promise<boolean> {
    const row = await this.prisma.block.findFirst({
      where: { OR: [
        { blockerId: userId, blockedId: otherId },
        { blockerId: otherId, blockedId: userId },
      ] },
      select: { id: true },
    });
    return Boolean(row);
  }

  private async blockedIds(userId: string): Promise<Set<string>> {
    const rows = await this.prisma.block.findMany({
      where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
      select: { blockerId: true, blockedId: true },
    }) as Array<{ blockerId: string; blockedId: string }>;
    return new Set(rows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)));
  }

  private async friendIds(userId: string): Promise<Set<string>> {
    const rows = await this.prisma.friend.findMany({
      where: { status: 'accepted', OR: [{ requesterId: userId }, { addresseeId: userId }] },
      select: { requesterId: true, addresseeId: true },
    }) as Array<{ requesterId: string; addresseeId: string }>;
    return new Set(rows.map((r) => (r.requesterId === userId ? r.addresseeId : r.requesterId)));
  }

  private async privacyInput(viewerId: string, targetId: string, profile: ProfileRow | null): Promise<PrivacyInput> {
    const [friends, isBlocked] = await Promise.all([
      this.friendIds(viewerId), this.isBlockedEitherWay(viewerId, targetId),
    ]);
    return {
      viewerId, targetId, isFriend: friends.has(targetId), isBlocked,
      visibility: profile?.visibility ?? 'public',
      messagingPolicy: profile?.messagingPolicy ?? 'everyone',
    };
  }

  private async targetProfile(userId: string): Promise<{ id: string; profile: ProfileRow | null }> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null, status: 'active' },
      select: { id: true, profile: { select: PROFILE_SELECT } },
    });
    if (!user) throw new NotFoundException('User not found');
    return user as { id: string; profile: ProfileRow | null };
  }

  // -------------------------------------------------------------- friends
  async requestFriend(userId: string, addresseeId: string) {
    if (userId === addresseeId) throw new BadRequestException('Cannot friend yourself');
    await this.targetProfile(addresseeId);
    if (await this.isBlockedEitherWay(userId, addresseeId)) {
      throw new ForbiddenException('Cannot send a friend request to this user');
    }
    const existing = await this.prisma.friend.findFirst({
      where: { OR: [
        { requesterId: userId, addresseeId },
        { requesterId: addresseeId, addresseeId: userId },
      ] },
    });
    if (existing?.status === 'accepted') return existing;
    if (existing && existing.requesterId === addresseeId && existing.status === 'pending') {
      return this.prisma.friend.update({
        where: { id: existing.id }, data: { status: 'accepted', respondedAt: new Date() },
      });
    }
    if (existing) {
      return this.prisma.friend.update({
        where: { id: existing.id },
        data: { requesterId: userId, addresseeId, status: 'pending', respondedAt: null },
      });
    }
    return this.prisma.friend.create({ data: { requesterId: userId, addresseeId } });
  }

  async respondFriend(userId: string, friendId: string, accept: boolean) {
    const row = await this.prisma.friend.findFirst({
      where: { id: friendId, addresseeId: userId, status: 'pending' },
    });
    if (!row) throw new NotFoundException('Friend request not found');
    return this.prisma.friend.update({
      where: { id: friendId },
      data: { status: accept ? 'accepted' : 'declined', respondedAt: new Date() },
    });
  }

  async friendRequests(userId: string) {
    const rows = await this.prisma.friend.findMany({
      where: { status: 'pending', OR: [{ requesterId: userId }, { addresseeId: userId }] },
      orderBy: { createdAt: 'desc' },
      include: {
        requester: { select: { id: true, profile: { select: { displayName: true, avatarUrl: true } } } },
        addressee: { select: { id: true, profile: { select: { displayName: true, avatarUrl: true } } } },
      },
    }) as Array<{ requesterId: string; addresseeId: string }>;
    return {
      incoming: rows.filter((r) => r.addresseeId === userId),
      outgoing: rows.filter((r) => r.requesterId === userId),
    };
  }

  async removeFriend(userId: string, otherId: string): Promise<{ removed: boolean }> {
    const r = await this.prisma.friend.deleteMany({
      where: { OR: [
        { requesterId: userId, addresseeId: otherId },
        { requesterId: otherId, addresseeId: userId },
      ] },
    });
    return { removed: r.count > 0 };
  }

  friends(userId: string) {
    return this.prisma.friend.findMany({
      where: { status: 'accepted', OR: [{ requesterId: userId }, { addresseeId: userId }] },
      include: {
        requester: { select: { id: true, profile: { select: { displayName: true, avatarUrl: true, currentLevel: true } } } },
        addressee: { select: { id: true, profile: { select: { displayName: true, avatarUrl: true, currentLevel: true } } } },
      },
    });
  }

  // -------------------------------------------------- search and profiles
  async searchUsers(userId: string, query: string) {
    const q = query.trim();
    if (q.length < 2) throw new BadRequestException('Search query must be at least 2 characters');
    const [rows, blocked, friends] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          id: { not: userId }, deletedAt: null, status: 'active',
          profile: { displayName: { contains: q, mode: 'insensitive' } },
        },
        take: 50,
        select: { id: true, profile: { select: PROFILE_SELECT } },
      }) as Promise<Array<{ id: string; profile: ProfileRow | null }>>,
      this.blockedIds(userId),
      this.friendIds(userId),
    ]);
    return rows
      .filter((u) => canViewProfile({
        viewerId: userId, targetId: u.id,
        visibility: u.profile?.visibility ?? 'public',
        messagingPolicy: u.profile?.messagingPolicy,
        isFriend: friends.has(u.id), isBlocked: blocked.has(u.id),
      }))
      .map((u) => ({
        id: u.id,
        displayName: u.profile?.displayName ?? 'Learner',
        avatarUrl: u.profile?.avatarUrl ?? null,
        currentLevel: u.profile?.currentLevel ?? null,
        isFriend: friends.has(u.id),
      }));
  }

  async viewProfile(viewerId: string, targetId: string) {
    const user = await this.targetProfile(targetId);
    const input = await this.privacyInput(viewerId, targetId, user.profile);
    if (!canViewProfile(input)) throw new NotFoundException('User not found');
    const showProgress = viewerId === targetId
      || user.profile?.progressSharing === 'public'
      || (user.profile?.progressSharing === 'friends' && input.isFriend);
    const progress = showProgress
      ? await this.prisma.dailyActivity.aggregate({ where: { userId: targetId }, _sum: { xpEarned: true } })
      : null;
    return {
      id: user.id,
      displayName: user.profile?.displayName ?? 'Learner',
      avatarUrl: user.profile?.avatarUrl ?? null,
      currentLevel: user.profile?.currentLevel ?? null,
      isFriend: Boolean(input.isFriend),
      canMessage: canMessage(input),
      totalXp: progress?._sum?.xpEarned ?? null,
    };
  }

  // ------------------------------------------------------- direct messages
  async sendDirectMessage(userId: string, recipientId: string, dto: DirectMessageDto) {
    if (userId === recipientId) throw new BadRequestException('Cannot message yourself');
    const recipient = await this.targetProfile(recipientId);
    const input = await this.privacyInput(userId, recipientId, recipient.profile);
    if (!canMessage(input)) throw new ForbiddenException('You cannot message this user');
    const duplicate = await this.prisma.directMessage.findFirst({
      where: { senderId: userId, body: dto.body, createdAt: { gt: new Date(Date.now() - 10_000) } },
      select: { id: true },
    });
    if (duplicate) {
      throw new ApiError('MESSAGE_TOO_FAST', 'Duplicate message sent too quickly', HttpStatus.TOO_MANY_REQUESTS);
    }
    return this.prisma.directMessage.create({
      data: { senderId: userId, recipientId, body: dto.body },
    });
  }

  async conversations(userId: string) {
    const [messages, blocked] = await Promise.all([
      this.prisma.directMessage.findMany({
        where: { deletedAt: null, OR: [{ senderId: userId }, { recipientId: userId }] },
        orderBy: { createdAt: 'desc' }, take: 500,
        include: {
          sender: { select: { id: true, profile: { select: { displayName: true, avatarUrl: true } } } },
          recipient: { select: { id: true, profile: { select: { displayName: true, avatarUrl: true } } } },
        },
      }) as Promise<Array<Record<string, any>>>,
      this.blockedIds(userId),
    ]);
    const byOther = new Map<string, {
      userId: string; displayName: string; avatarUrl: string | null;
      lastMessage: unknown; unreadCount: number;
    }>();
    for (const m of messages) {
      const other = m.senderId === userId ? m.recipient : m.sender;
      if (!other || blocked.has(other.id)) continue;
      const entry = byOther.get(other.id) ?? {
        userId: other.id,
        displayName: other.profile?.displayName ?? 'Learner',
        avatarUrl: other.profile?.avatarUrl ?? null,
        lastMessage: m, unreadCount: 0,
      };
      if (m.recipientId === userId && !m.readAt) entry.unreadCount++;
      byOther.set(other.id, entry);
    }
    return [...byOther.values()];
  }

  async directMessages(userId: string, otherId: string, after?: string, limit = 100) {
    if (await this.isBlockedEitherWay(userId, otherId)) {
      throw new NotFoundException('Conversation not found');
    }
    const messages = await this.prisma.directMessage.findMany({
      where: {
        deletedAt: null,
        OR: [
          { senderId: userId, recipientId: otherId },
          { senderId: otherId, recipientId: userId },
        ],
        ...(after ? { createdAt: { gt: new Date(after) } } : {}),
      },
      orderBy: { createdAt: 'asc' },
      take: Math.min(Math.max(limit, 1), 200),
    }) as Array<{ createdAt: Date }>;
    return {
      messages,
      cursor: messages.length ? messages[messages.length - 1].createdAt.toISOString() : (after ?? null),
    };
  }

  async markConversationRead(userId: string, otherId: string): Promise<{ updated: number }> {
    const r = await this.prisma.directMessage.updateMany({
      where: { senderId: otherId, recipientId: userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: r.count };
  }

  // --------------------------------------------------------------- groups
  createGroup(userId: string, dto: CreateGroupDto) {
    return this.prisma.group.create({
      data: { ...dto, ownerId: userId, members: { create: { userId, role: 'owner' } } },
    });
  }

  listGroups(userId: string, scope: 'public' | 'mine' = 'public') {
    const select = {
      id: true, name: true, description: true, visibility: true, ownerId: true,
      _count: { select: { members: true } },
    } as const;
    return scope === 'mine'
      ? this.prisma.group.findMany({
          where: { deletedAt: null, members: { some: { userId } } },
          orderBy: { createdAt: 'desc' }, take: 100, select,
        })
      : this.prisma.group.findMany({
          where: { visibility: 'public', deletedAt: null },
          orderBy: { createdAt: 'desc' }, take: 50, select,
        });
  }

  async getGroup(userId: string, groupId: string) {
    const group = await this.prisma.group.findFirst({
      where: { id: groupId, deletedAt: null },
      include: {
        members: {
          include: { user: { select: { id: true, profile: { select: { displayName: true, avatarUrl: true } } } } },
        },
      },
    });
    if (!group) throw new NotFoundException('Group not found');
    const isMember = (group.members as Array<{ userId: string }>).some((m) => m.userId === userId);
    if (group.visibility === 'private' && !isMember) throw new NotFoundException('Group not found');
    return { ...group, isMember };
  }

  async joinGroup(userId: string, groupId: string) {
    const group = await this.prisma.group.findFirst({ where: { id: groupId, deletedAt: null } });
    if (!group) throw new NotFoundException('Group not found');
    if (group.visibility === 'private') throw new ForbiddenException('Group is private (invite-only)');
    return this.prisma.groupMember.upsert({
      where: { groupId_userId: { groupId, userId } }, update: {}, create: { groupId, userId },
    });
  }

  async leaveGroup(userId: string, groupId: string): Promise<{ left: boolean }> {
    const group = await this.prisma.group.findFirst({
      where: { id: groupId, deletedAt: null },
      include: { members: { orderBy: { createdAt: 'asc' } } },
    });
    if (!group) throw new NotFoundException('Group not found');
    const members = group.members as Array<{ userId: string; role: string }>;
    if (!members.some((m) => m.userId === userId)) throw new ForbiddenException('Not a group member');
    if (group.ownerId === userId) {
      const successor = members.find((m) => m.userId !== userId);
      if (!successor) {
        await this.prisma.group.update({ where: { id: groupId }, data: { deletedAt: new Date() } });
      } else {
        await this.prisma.$transaction([
          this.prisma.group.update({ where: { id: groupId }, data: { ownerId: successor.userId } }),
          this.prisma.groupMember.update({
            where: { groupId_userId: { groupId, userId: successor.userId } }, data: { role: 'owner' },
          }),
        ]);
      }
    }
    await this.prisma.groupMember.deleteMany({ where: { groupId, userId } });
    return { left: true };
  }

  private async assertMember(userId: string, groupId: string): Promise<{ role: string }> {
    const member = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId } },
    });
    if (!member) throw new ForbiddenException('Members only');
    return member as { role: string };
  }

  async postMessage(userId: string, groupId: string, dto: PostMessageDto) {
    await this.assertMember(userId, groupId);
    return this.prisma.communityMessage.create({ data: { groupId, authorId: userId, ...dto } });
  }

  async groupMessages(userId: string, groupId: string, after?: string) {
    await this.assertMember(userId, groupId);
    const [messages, blocked] = await Promise.all([
      this.prisma.communityMessage.findMany({
        where: { groupId, deletedAt: null, ...(after ? { createdAt: { gt: new Date(after) } } : {}) },
        orderBy: { createdAt: after ? 'asc' : 'desc' }, take: 100,
        include: { author: { select: { id: true, profile: { select: { displayName: true, avatarUrl: true } } } } },
      }) as Promise<Array<{ authorId: string }>>,
      this.blockedIds(userId),
    ]);
    return messages.filter((m) => !blocked.has(m.authorId));
  }

  // ------------------------------------------------------ group challenges
  async createGroupChallenge(userId: string, groupId: string, dto: CreateChallengeDto) {
    const member = await this.assertMember(userId, groupId);
    if (member.role !== 'owner' && member.role !== 'moderator') {
      throw new ForbiddenException('Only group owners/moderators can create challenges');
    }
    return this.prisma.groupChallenge.create({
      data: {
        groupId, createdById: userId, title: dto.title, metric: dto.metric,
        target: dto.target, startsAt: new Date(dto.startsAt), endsAt: new Date(dto.endsAt),
        participants: { create: { userId } },
      },
    });
  }

  async listGroupChallenges(userId: string, groupId: string) {
    await this.assertMember(userId, groupId);
    return this.prisma.groupChallenge.findMany({
      where: { groupId, deletedAt: null }, orderBy: { endsAt: 'asc' }, take: 50,
      include: { _count: { select: { participants: true } } },
    });
  }

  async joinGroupChallenge(userId: string, groupId: string, challengeId: string) {
    await this.assertMember(userId, groupId);
    const challenge = await this.prisma.groupChallenge.findFirst({
      where: { id: challengeId, groupId, deletedAt: null, status: 'active' },
    });
    if (!challenge) throw new NotFoundException('Challenge not found');
    return this.prisma.groupChallengeParticipant.upsert({
      where: { challengeId_userId: { challengeId, userId } },
      update: {}, create: { challengeId, userId },
    });
  }

  /** Progress is summed from DailyActivity in the window — never client-reported. */
  async groupChallengeLeaderboard(userId: string, groupId: string, challengeId: string) {
    await this.assertMember(userId, groupId);
    const challenge = await this.prisma.groupChallenge.findFirst({
      where: { id: challengeId, groupId, deletedAt: null },
      include: {
        participants: {
          include: { user: { select: { id: true, profile: { select: { displayName: true, avatarUrl: true } } } } },
        },
      },
    });
    if (!challenge) throw new NotFoundException('Challenge not found');
    const field = ({ xp: 'xpEarned', lessons: 'lessonsDone', reviews: 'reviewsDone', minutes: 'minutesStudied' } as Record<string, string>)[challenge.metric as string] ?? 'xpEarned';
    const entries = await Promise.all(
      (challenge.participants as Array<Record<string, any>>).map(async (p) => {
        const agg = await this.prisma.dailyActivity.aggregate({
          where: { userId: p.userId, date: { gte: challenge.startsAt, lte: challenge.endsAt } },
          _sum: { [field]: true },
        });
        const progress = (agg?._sum?.[field] as number | null) ?? 0;
        return {
          userId: p.userId as string,
          displayName: (p.user?.profile?.displayName as string) ?? 'Learner',
          avatarUrl: (p.user?.profile?.avatarUrl as string | null) ?? null,
          progress, target: challenge.target as number,
          completed: progress >= (challenge.target as number),
        };
      }),
    );
    entries.sort((a, b) => b.progress - a.progress);
    return {
      challenge: {
        id: challenge.id, title: challenge.title, metric: challenge.metric,
        target: challenge.target, startsAt: challenge.startsAt, endsAt: challenge.endsAt,
        status: challenge.status,
      },
      leaderboard: entries.map((e, i) => ({ rank: i + 1, ...e })),
    };
  }

  // -------------------------------------------------------- shared content
  async createPost(userId: string, dto: SharedPostDto) {
    if (dto.visibility === 'group' && dto.groupId) await this.assertMember(userId, dto.groupId);
    return this.prisma.sharedContentPost.create({
      data: {
        authorId: userId, kind: dto.kind, title: dto.title, body: dto.body,
        visibility: dto.visibility,
        groupId: dto.visibility === 'group' ? dto.groupId : null,
        metadata: dto.metadata as unknown as object,
      },
    });
  }

  async listPosts(userId: string, authorId?: string) {
    const [friends, memberships, blocked] = await Promise.all([
      this.friendIds(userId),
      this.prisma.groupMember.findMany({ where: { userId }, select: { groupId: true } }) as Promise<Array<{ groupId: string }>>,
      this.blockedIds(userId),
    ]);
    const posts = await this.prisma.sharedContentPost.findMany({
      where: {
        deletedAt: null,
        ...(authorId ? { authorId } : {}),
        OR: [
          { visibility: 'public' },
          { authorId: userId },
          { visibility: 'friends', authorId: { in: [...friends] } },
          { visibility: 'group', groupId: { in: memberships.map((m) => m.groupId) } },
        ],
      },
      orderBy: { createdAt: 'desc' }, take: 100,
      include: { author: { select: { id: true, profile: { select: { displayName: true, avatarUrl: true } } } } },
    }) as Array<{ authorId: string }>;
    return posts.filter((p) => !blocked.has(p.authorId));
  }

  async deletePost(userId: string, postId: string): Promise<{ deleted: boolean }> {
    const r = await this.prisma.sharedContentPost.updateMany({
      where: { id: postId, authorId: userId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (!r.count) throw new NotFoundException('Post not found');
    return { deleted: true };
  }

  // -------------------------------------------------------- reports/blocks
  report(userId: string, dto: ReportDto) {
    return this.prisma.report.create({ data: { reporterId: userId, ...dto } });
  }

  async block(userId: string, blockedId: string) {
    if (userId === blockedId) throw new BadRequestException('Cannot block yourself');
    await this.targetProfile(blockedId);
    const row = await this.prisma.block.upsert({
      where: { blockerId_blockedId: { blockerId: userId, blockedId } },
      update: {}, create: { blockerId: userId, blockedId },
    });
    await this.removeFriend(userId, blockedId); // blocking severs friendship/requests
    return row;
  }

  async unblock(userId: string, blockedId: string): Promise<{ removed: boolean }> {
    const r = await this.prisma.block.deleteMany({ where: { blockerId: userId, blockedId } });
    return { removed: r.count > 0 };
  }

  listBlocks(userId: string) {
    return this.prisma.block.findMany({
      where: { blockerId: userId },
      include: { blocked: { select: { id: true, profile: { select: { displayName: true, avatarUrl: true } } } } },
    });
  }

  // ------------------------------------------------------------ moderation
  moderationQueue(status = 'open') {
    return this.prisma.report.findMany({
      where: { status: status as ReportStatus }, orderBy: { createdAt: 'asc' }, take: 100,
      include: {
        reporter: { select: { id: true, profile: { select: { displayName: true } } } },
        reportedUser: { select: { id: true, profile: { select: { displayName: true } } } },
        moderationActions: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
    });
  }

  async moderate(moderator: { id: string; roles: string[] }, reportId: string, dto: ModerationActionDto) {
    const report = await this.prisma.report.findFirst({ where: { id: reportId } });
    if (!report) throw new NotFoundException('Report not found');
    if (dto.action === 'suspend_user' && !moderator.roles.includes('admin')) {
      throw new ForbiddenException('Only admins can suspend users');
    }
    const now = new Date();
    if (dto.action === 'remove_content' || dto.action === 'restore_content') {
      const deletedAt = dto.action === 'remove_content' ? now : null;
      const where = { id: report.targetId };
      if (report.targetType === 'message') {
        await this.prisma.communityMessage.updateMany({ where, data: { deletedAt } });
      } else if (report.targetType === 'direct_message') {
        await this.prisma.directMessage.updateMany({ where, data: { deletedAt } });
      } else if (report.targetType === 'post') {
        await this.prisma.sharedContentPost.updateMany({ where, data: { deletedAt } });
      } else if (report.targetType === 'group') {
        await this.prisma.group.updateMany({ where, data: { deletedAt } });
      }
    }
    if (dto.action === 'suspend_user') {
      const targetUserId = report.reportedUserId ?? (report.targetType === 'user' ? report.targetId : null);
      if (!targetUserId) throw new BadRequestException('Report does not identify a user to suspend');
      await this.prisma.user.update({ where: { id: targetUserId }, data: { status: 'suspended' } });
      await this.prisma.session.updateMany({
        where: { userId: targetUserId, revokedAt: null }, data: { revokedAt: now },
      });
    }
    const action = await this.prisma.moderationAction.create({
      data: {
        reportId, moderatorId: moderator.id, action: dto.action,
        targetType: report.targetType, targetId: report.targetId, note: dto.note,
      },
    });
    const updated = await this.prisma.report.update({
      where: { id: reportId },
      data: { status: dto.action === 'dismiss' ? 'dismissed' : 'resolved' },
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: moderator.id, action: `community.moderation.${dto.action}`,
        entityType: report.targetType, entityId: report.targetId,
        metadata: { reportId, note: dto.note } as unknown as object,
      },
    });
    return { report: updated, action };
  }
}
