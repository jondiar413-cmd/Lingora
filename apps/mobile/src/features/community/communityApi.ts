import { api, unwrapList } from '../../lib/api';
import { asRecord, bool, num, str, tryApi, unwrapData, type ApiResult } from '../../lib/apiResult';

/**
 * Community endpoints (REST /api/v1, built in parallel with this UI):
 *   GET    /community/friends                     POST /community/friends/requests {userId}
 *   GET    /community/friends/requests            POST /community/friends/requests/:id/accept|decline
 *   DELETE /community/friends/:userId             GET  /community/users/search?q=
 *   GET/POST /community/conversations             GET/POST /community/conversations/:id/messages
 *   GET/POST /community/groups                    POST /community/groups/:id/join|leave
 *   GET/POST /community/groups/:id/messages       GET  /community/groups/:id/challenges
 *   POST   /community/groups/:id/challenges/:challengeId/join
 *   GET    /community/groups/:id/leaderboard      GET  /community/leaderboard
 *   GET/POST /community/posts                    POST /community/reports
 *   GET/POST /community/blocks                    DELETE /community/blocks/:userId
 *   GET/PATCH /users/me/profile (privacy)
 * Every call returns ApiResult so 404/503/offline render honest states.
 */
export type Visibility = 'public' | 'friends' | 'private' | 'group';

export interface CommunityUser {
  id: string; displayName: string; email?: string; level?: string; xp?: number;
}
export interface FriendRequest { id: string; from: CommunityUser; createdAt?: string }
export interface Message { id: string; body: string; senderId?: string; senderName?: string; mine: boolean; createdAt?: string }
export interface Conversation { id: string; title: string; peerId?: string; lastMessage?: string; unread?: number }
export interface Group {
  id: string; name: string; topic?: string; level?: string; memberCount?: number;
  joined: boolean; visibility?: Visibility;
}
export interface GroupChallenge {
  id: string; title: string; description?: string; days?: number; joined: boolean;
  progress?: number; target?: number;
}
export interface LeaderboardEntry { userId: string; displayName: string; xp: number; rank?: number; isMe?: boolean }
export interface SharedContent {
  id: string; title: string; body?: string; contentType: string; visibility: Visibility;
  authorName?: string; createdAt?: string;
}
export interface PrivacySettings {
  profileVisibility: Visibility; showOnLeaderboard: boolean;
  allowFriendRequests: boolean; allowMessages: boolean;
}
export const DEFAULT_PRIVACY: PrivacySettings = {
  profileVisibility: 'friends', showOnLeaderboard: false,
  allowFriendRequests: true, allowMessages: true,
};

export function normalizeUser(value: unknown): CommunityUser | null {
  const r = asRecord(value);
  if (!r) return null;
  const nested = asRecord(r.user) ?? asRecord(r.friend) ?? asRecord(r.peer) ?? r;
  const id = str(nested.id, nested.userId, r.userId, r.friendId);
  if (!id) return null;
  return {
    id,
    displayName: str(nested.displayName, nested.name, nested.email) ?? 'Learner',
    email: str(nested.email),
    level: str(nested.level, nested.cefrLevel),
    xp: num(nested.xp),
  };
}
export function normalizeUsers(payload: unknown): CommunityUser[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.users) ? root.users
    : root && Array.isArray(root.friends) ? root.friends
    : unwrapList<unknown>(payload);
  return list.map(normalizeUser).filter((u): u is CommunityUser => u !== null);
}
export function normalizeRequests(payload: unknown): FriendRequest[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.requests) ? root.requests : unwrapList<unknown>(payload);
  const out: FriendRequest[] = [];
  for (const item of list) {
    const r = asRecord(item);
    if (!r) continue;
    const from = normalizeUser(asRecord(r.from) ?? asRecord(r.sender) ?? asRecord(r.requester) ?? r);
    const id = str(r.id, r.requestId);
    if (!from || !id) continue;
    out.push({ id, from, createdAt: str(r.createdAt) });
  }
  return out;
}
export function normalizeMessage(value: unknown, myId?: string): Message | null {
  const r = asRecord(value);
  if (!r) return null;
  const body = str(r.body, r.text, r.content);
  if (!body) return null;
  const sender = asRecord(r.sender) ?? asRecord(r.author);
  const senderId = str(r.senderId, r.authorId, sender?.id);
  return {
    id: str(r.id) ?? `${senderId ?? 'msg'}-${str(r.createdAt) ?? body.slice(0, 24)}`,
    body, senderId,
    senderName: str(r.senderName, sender?.displayName, sender?.name),
    mine: bool(r.mine, r.isMine) ?? (myId !== undefined && senderId === myId),
    createdAt: str(r.createdAt),
  };
}
export function normalizeMessages(payload: unknown, myId?: string): Message[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.messages) ? root.messages : unwrapList<unknown>(payload);
  return list.map((m) => normalizeMessage(m, myId)).filter((m): m is Message => m !== null);
}
export function normalizeConversations(payload: unknown): Conversation[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.conversations) ? root.conversations : unwrapList<unknown>(payload);
  const out: Conversation[] = [];
  for (const item of list) {
    const r = asRecord(item);
    const id = r ? str(r.id, r.conversationId) : undefined;
    if (!r || !id) continue;
    const peer = normalizeUser(asRecord(r.peer) ?? asRecord(r.otherUser) ?? asRecord(r.participant));
    const last = asRecord(r.lastMessage);
    out.push({
      id,
      title: str(r.title, peer?.displayName) ?? 'Conversation',
      peerId: peer?.id ?? str(r.peerId),
      lastMessage: str(r.lastMessage, last?.body, last?.text),
      unread: num(r.unread, r.unreadCount),
    });
  }
  return out;
}
function asVisibility(v: unknown): Visibility | undefined {
  return v === 'public' || v === 'friends' || v === 'private' || v === 'group' ? v : undefined;
}
export function normalizeGroups(payload: unknown): Group[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.groups) ? root.groups : unwrapList<unknown>(payload);
  const out: Group[] = [];
  for (const item of list) {
    const r = asRecord(item);
    const id = r ? str(r.id, r.groupId) : undefined;
    const name = r ? str(r.name, r.title) : undefined;
    if (!r || !id || !name) continue;
    out.push({
      id, name, topic: str(r.topic, r.description), level: str(r.level, r.cefrLevel),
      memberCount: num(r.memberCount, r.members),
      joined: bool(r.joined, r.isMember) ?? false,
      visibility: asVisibility(r.visibility),
    });
  }
  return out;
}
export function normalizeChallenges(payload: unknown): GroupChallenge[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.challenges) ? root.challenges : unwrapList<unknown>(payload);
  const out: GroupChallenge[] = [];
  for (const item of list) {
    const r = asRecord(item);
    const id = r ? str(r.id, r.challengeId) : undefined;
    const title = r ? str(r.title, r.name) : undefined;
    if (!r || !id || !title) continue;
    out.push({
      id, title, description: str(r.description), days: num(r.days, r.durationDays),
      joined: bool(r.joined, r.entered) ?? false,
      progress: num(r.progress), target: num(r.target, r.goal),
    });
  }
  return out;
}
export function normalizeLeaderboard(payload: unknown): LeaderboardEntry[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.leaderboard) ? root.leaderboard
    : root && Array.isArray(root.entries) ? root.entries
    : unwrapList<unknown>(payload);
  const out: LeaderboardEntry[] = [];
  list.forEach((item, i) => {
    const r = asRecord(item);
    if (!r) return;
    const user = normalizeUser(r);
    const xp = num(r.xp, r.score, user?.xp);
    if (!user || xp === undefined) return;
    out.push({
      userId: user.id, displayName: user.displayName, xp,
      rank: num(r.rank) ?? i + 1, isMe: bool(r.isMe, r.mine),
    });
  });
  return out.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
}
export function normalizeShared(payload: unknown): SharedContent[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.shared) ? root.shared
    : root && Array.isArray(root.posts) ? root.posts
    : unwrapList<unknown>(payload);
  const out: SharedContent[] = [];
  for (const item of list) {
    const r = asRecord(item);
    const id = r ? str(r.id) : undefined;
    const title = r ? str(r.title, r.name) : undefined;
    if (!r || !id || !title) continue;
    const author = normalizeUser(asRecord(r.author) ?? asRecord(r.user));
    out.push({
      id, title, body: str(r.body, r.content, r.description),
      contentType: str(r.contentType, r.type) ?? 'note',
      visibility: asVisibility(r.visibility) ?? 'friends',
      authorName: author?.displayName ?? str(r.authorName),
      createdAt: str(r.createdAt),
    });
  }
  return out;
}
export function normalizePrivacy(payload: unknown): PrivacySettings {
  const data = unwrapData(payload) ?? {};
  const nested = asRecord(data.privacy) ?? data;
  return {
    profileVisibility: asVisibility(nested.profileVisibility) ?? DEFAULT_PRIVACY.profileVisibility,
    showOnLeaderboard: bool(nested.showOnLeaderboard) ?? DEFAULT_PRIVACY.showOnLeaderboard,
    allowFriendRequests: bool(nested.allowFriendRequests) ?? DEFAULT_PRIVACY.allowFriendRequests,
    allowMessages: bool(nested.allowMessages) ?? DEFAULT_PRIVACY.allowMessages,
  };
}

const enc = encodeURIComponent;
export const communityApi = {
  friends: (): Promise<ApiResult<CommunityUser[]>> =>
    tryApi(async () => normalizeUsers(await api.get<unknown>('/community/friends'))),
  requests: (): Promise<ApiResult<FriendRequest[]>> =>
    tryApi(async () => normalizeRequests(await api.get<unknown>('/community/friends/requests'))),
  searchUsers: (q: string): Promise<ApiResult<CommunityUser[]>> =>
    tryApi(async () => normalizeUsers(await api.get<unknown>(`/community/users/search?q=${enc(q)}`))),
  sendRequest: (userId: string) =>
    tryApi(() => api.post<unknown>(`/community/friends/${enc(userId)}/request`)),
  respondRequest: (id: string, accept: boolean) =>
    tryApi(() => api.post<unknown>(`/community/friends/${enc(id)}/respond`, { accept })),
  removeFriend: (userId: string) =>
    tryApi(() => api.delete<unknown>(`/community/friends/${enc(userId)}`)),
  conversations: (): Promise<ApiResult<Conversation[]>> =>
    tryApi(async () => normalizeConversations(await api.get<unknown>('/community/conversations'))),
  startConversation: (userId: string): Promise<ApiResult<Conversation | null>> =>
    // DM threads are keyed by peer user id on the API; opening a thread is
    // just navigating to it (messages load via conversations/:userId/messages).
    tryApi(async () => ({ id: userId, peerId: userId, title: '' })),
  messages: (conversationId: string, myId?: string): Promise<ApiResult<Message[]>> =>
    tryApi(async () => normalizeMessages(
      await api.get<unknown>(`/community/conversations/${enc(conversationId)}/messages`), myId)),
  sendMessage: (conversationId: string, body: string): Promise<ApiResult<Message | null>> =>
    tryApi(async () => normalizeMessage(
      unwrapData(await api.post<unknown>(`/community/conversations/${enc(conversationId)}/messages`, { body })))),
  groups: (): Promise<ApiResult<Group[]>> =>
    tryApi(async () => normalizeGroups(await api.get<unknown>('/community/groups'))),
  createGroup: (input: { name: string; topic: string; level: string; visibility: Visibility }) =>
    tryApi(() => api.post<unknown>('/community/groups', input)),
  joinGroup: (id: string) => tryApi(() => api.post<unknown>(`/community/groups/${enc(id)}/join`)),
  leaveGroup: (id: string) => tryApi(() => api.post<unknown>(`/community/groups/${enc(id)}/leave`)),
  groupMessages: (id: string, myId?: string): Promise<ApiResult<Message[]>> =>
    tryApi(async () => normalizeMessages(await api.get<unknown>(`/community/groups/${enc(id)}/messages`), myId)),
  sendGroupMessage: (id: string, body: string): Promise<ApiResult<Message | null>> =>
    tryApi(async () => normalizeMessage(
      unwrapData(await api.post<unknown>(`/community/groups/${enc(id)}/messages`, { body })))),
  groupChallenges: (id: string): Promise<ApiResult<GroupChallenge[]>> =>
    tryApi(async () => normalizeChallenges(await api.get<unknown>(`/community/groups/${enc(id)}/challenges`))),
  joinChallenge: (groupId: string, challengeId: string) =>
    tryApi(() => api.post<unknown>(`/community/groups/${enc(groupId)}/challenges/${enc(challengeId)}/join`)),
  groupLeaderboard: (id: string): Promise<ApiResult<LeaderboardEntry[]>> =>
    tryApi(async () => {
      const challenges = normalizeChallenges(
        await api.get<unknown>(`/community/groups/${enc(id)}/challenges`));
      if (!challenges[0]) return [];
      return normalizeLeaderboard(await api.get<unknown>(
        `/community/groups/${enc(id)}/challenges/${enc(challenges[0].id)}/leaderboard`));
    }),
  shared: (): Promise<ApiResult<SharedContent[]>> =>
    tryApi(async () => normalizeShared(await api.get<unknown>('/community/posts'))),
  share: (input: { title: string; body: string; contentType: string; visibility: Visibility }) =>
    tryApi(() => api.post<unknown>('/community/posts', { ...input, kind: 'post' })),
  report: (input: { targetType: string; targetId: string; reason: string }) =>
    tryApi(() => api.post<unknown>('/community/reports', input)),
  blocks: (): Promise<ApiResult<CommunityUser[]>> =>
    tryApi(async () => normalizeUsers(await api.get<unknown>('/community/blocks'))),
  block: (userId: string) => tryApi(() => api.post<unknown>(`/community/blocks/${enc(userId)}`)),
  unblock: (userId: string) => tryApi(() => api.delete<unknown>(`/community/blocks/${enc(userId)}`)),
  privacy: (): Promise<ApiResult<PrivacySettings>> =>
    tryApi(async () => {
      const me = unwrapData(await api.get<unknown>('/users/me')) ?? {};
      const profile = asRecord(me.profile) ?? {};
      return normalizePrivacy({
        profileVisibility: profile.visibility,
        showOnLeaderboard: profile.progressSharing === 'public',
        allowMessages: profile.messagingPolicy !== 'nobody',
      });
    }),
  updatePrivacy: (patch: Partial<PrivacySettings>): Promise<ApiResult<PrivacySettings>> =>
    tryApi(async () => {
      const body: Record<string, string> = {};
      if (patch.profileVisibility && patch.profileVisibility !== 'group') {
        body.visibility = patch.profileVisibility;
      }
      if (patch.showOnLeaderboard !== undefined) {
        body.progressSharing = patch.showOnLeaderboard ? 'public' : 'private';
      }
      if (patch.allowMessages !== undefined) {
        body.messagingPolicy = patch.allowMessages ? 'friends' : 'nobody';
      }
      await api.patch<unknown>('/users/me/profile', body);
      return { ...DEFAULT_PRIVACY, ...patch };
    }),
};
