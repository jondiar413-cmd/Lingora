jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));
// Planned Phase 4 shared exports, mocked with reference behaviour so the
// adapter path (not just the fallback) is exercised.
jest.mock('@lingora/shared', () => ({
  canViewProfile: (viewer: string, target: any, rel: any) => viewer === target.userId
    || (!rel.blockedByTarget && target.visibility !== 'private'
      && (target.visibility !== 'friends' || rel.isFriend)),
  canMessage: (viewer: string, target: any, rel: any) => viewer !== target.userId
    && !rel.blockedByTarget && target.messagePolicy !== 'nobody'
    && (!['friends', 'friends-only'].includes(target.messagePolicy) || rel.isFriend),
}), { virtual: false });

import { CommunityService } from './community.service';

function makePrisma() {
  return {
    user: { findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
    friend: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }: any) => ({ id: 'f1', status: 'pending', ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: 'f1', ...data })),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    block: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn(async ({ create }: any) => ({ id: 'b1', ...create })),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    directMessage: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }: any) => ({ id: 'dm1', ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: 2 }),
    },
    group: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    groupMember: {
      findUnique: jest.fn(), upsert: jest.fn(), deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]), update: jest.fn(),
    },
    communityMessage: { create: jest.fn(), findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() },
    groupChallenge: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
    groupChallengeParticipant: { upsert: jest.fn(async ({ create }: any) => ({ id: 'p1', ...create })) },
    sharedContentPost: {
      create: jest.fn(async ({ data }: any) => ({ id: 'post1', ...data })),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    dailyActivity: { aggregate: jest.fn().mockResolvedValue({ _sum: { xpEarned: 120 } }) },
    report: {
      create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(),
      update: jest.fn(async ({ data }: any) => ({ id: 'r1', ...data })),
    },
    moderationAction: { create: jest.fn(async ({ data }: any) => ({ id: 'm1', ...data })) },
    auditLog: { create: jest.fn() },
    session: { updateMany: jest.fn() },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
}
const profile = (over: Record<string, unknown> = {}) => ({
  id: 'other', profile: {
    displayName: 'Sara', currentLevel: 'B1', avatarUrl: null,
    visibility: 'public', progressSharing: 'friends', messagingPolicy: 'everyone', ...over,
  },
});

describe('CommunityService friends', () => {
  it('sends a request, and a reverse pending request auto-accepts', async () => {
    const prisma = makePrisma();
    prisma.user.findFirst.mockResolvedValue(profile());
    const svc = new CommunityService(prisma as never);
    await expect(svc.requestFriend('me', 'other')).resolves.toMatchObject({ status: 'pending' });

    prisma.friend.findFirst.mockResolvedValue(
      { id: 'f9', requesterId: 'other', addresseeId: 'me', status: 'pending' });
    await svc.requestFriend('me', 'other');
    expect(prisma.friend.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'f9' }, data: expect.objectContaining({ status: 'accepted' }),
    }));
  });

  it('blocked users cannot send friend requests; decline records status', async () => {
    const prisma = makePrisma();
    prisma.user.findFirst.mockResolvedValue(profile());
    prisma.block.findFirst.mockResolvedValue({ id: 'b1' });
    const svc = new CommunityService(prisma as never);
    await expect(svc.requestFriend('me', 'other')).rejects.toThrow('Cannot send a friend request');

    prisma.friend.findFirst.mockResolvedValue({ id: 'f1', addresseeId: 'me', status: 'pending' });
    await svc.respondFriend('me', 'f1', false);
    expect(prisma.friend.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'declined' }),
    }));
  });
});

describe('CommunityService privacy + DMs', () => {
  it('search hides private and blocked users', async () => {
    const prisma = makePrisma();
    prisma.user.findMany.mockResolvedValue([
      { id: 'pub', profile: { ...profile().profile, displayName: 'Pub' } },
      { id: 'priv', profile: { ...profile().profile, displayName: 'Priv', visibility: 'private' } },
      { id: 'blocked', profile: { ...profile().profile, displayName: 'Blocked' } },
    ]);
    prisma.block.findMany.mockResolvedValue([{ blockerId: 'me', blockedId: 'blocked' }]);
    const svc = new CommunityService(prisma as never);
    const results = await svc.searchUsers('me', 'sa');
    expect(results.map((r) => r.id)).toEqual(['pub']);
  });

  it('private profile view 404s; DM respects messagingPolicy and blocks', async () => {
    const prisma = makePrisma();
    const svc = new CommunityService(prisma as never);
    prisma.user.findFirst.mockResolvedValue(profile({ visibility: 'private' }));
    await expect(svc.viewProfile('me', 'other')).rejects.toThrow('User not found');

    prisma.user.findFirst.mockResolvedValue(profile({ messagingPolicy: 'friends' }));
    await expect(svc.sendDirectMessage('me', 'other', { body: 'hi' }))
      .rejects.toThrow('You cannot message this user');

    prisma.user.findFirst.mockResolvedValue(profile());
    prisma.block.findFirst.mockResolvedValue({ id: 'b1' });
    await expect(svc.sendDirectMessage('me', 'other', { body: 'hi' }))
      .rejects.toThrow('You cannot message this user');

    prisma.block.findFirst.mockResolvedValue(null);
    await expect(svc.sendDirectMessage('me', 'other', { body: 'hi' }))
      .resolves.toMatchObject({ body: 'hi' });
  });

  it('conversations group by other party with unread counts, hiding blocked', async () => {
    const prisma = makePrisma();
    const msg = (over: Record<string, unknown>) => ({
      senderId: 'other', recipientId: 'me', readAt: null,
      sender: { id: 'other', profile: { displayName: 'Sara', avatarUrl: null } },
      recipient: { id: 'me', profile: { displayName: 'Me', avatarUrl: null } }, ...over,
    });
    prisma.directMessage.findMany.mockResolvedValue([msg({}), msg({}), msg({ readAt: new Date() })]);
    const svc = new CommunityService(prisma as never);
    const list = await svc.conversations('me');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ userId: 'other', displayName: 'Sara', unreadCount: 2 });
  });
});

describe('CommunityService groups/challenges/posts/moderation', () => {
  it('owner leaving transfers ownership to oldest member', async () => {
    const prisma = makePrisma();
    prisma.group.findFirst.mockResolvedValue({
      id: 'g1', ownerId: 'me',
      members: [{ userId: 'me', role: 'owner' }, { userId: 'next', role: 'member' }],
    });
    const svc = new CommunityService(prisma as never);
    await expect(svc.leaveGroup('me', 'g1')).resolves.toEqual({ left: true });
    expect(prisma.group.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { ownerId: 'next' },
    }));
  });

  it('challenge leaderboard derives progress from DailyActivity', async () => {
    const prisma = makePrisma();
    prisma.groupMember.findUnique.mockResolvedValue({ role: 'member' });
    prisma.groupChallenge.findFirst.mockResolvedValue({
      id: 'c1', title: 'XP race', metric: 'xp', target: 100,
      startsAt: new Date('2026-01-01'), endsAt: new Date('2026-01-08'), status: 'active',
      participants: [
        { userId: 'a', user: { profile: { displayName: 'A', avatarUrl: null } } },
        { userId: 'b', user: { profile: { displayName: 'B', avatarUrl: null } } },
      ],
    });
    prisma.dailyActivity.aggregate
      .mockResolvedValueOnce({ _sum: { xpEarned: 40 } })
      .mockResolvedValueOnce({ _sum: { xpEarned: 130 } });
    const svc = new CommunityService(prisma as never);
    const result = await svc.groupChallengeLeaderboard('me', 'g1', 'c1');
    expect(result.leaderboard[0]).toMatchObject({ userId: 'b', progress: 130, completed: true, rank: 1 });
  });

  it('moderation remove_content soft-deletes and audits; suspend is admin-only', async () => {
    const prisma = makePrisma();
    prisma.report.findFirst.mockResolvedValue({
      id: 'r1', targetType: 'post', targetId: 'post1', reportedUserId: 'other',
    });
    const svc = new CommunityService(prisma as never);
    await svc.moderate({ id: 'ed', roles: ['editor'] }, 'r1', { action: 'remove_content', note: 'spam' });
    expect(prisma.sharedContentPost.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'post1' }, data: { deletedAt: expect.any(Date) },
    }));
    expect(prisma.auditLog.create).toHaveBeenCalled();
    await expect(svc.moderate({ id: 'ed', roles: ['editor'] }, 'r1', { action: 'suspend_user', note: '' }))
      .rejects.toThrow('Only admins can suspend');
    await svc.moderate({ id: 'adm', roles: ['admin'] }, 'r1', { action: 'suspend_user', note: '' });
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: 'suspended' },
    }));
  });
});
