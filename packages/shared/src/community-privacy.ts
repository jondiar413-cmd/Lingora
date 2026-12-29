/**
 * Community privacy decisions: who may view a profile, send a message, or
 * see shared content. Pure and fail-closed: unknown/missing visibility is
 * treated as the most restrictive level, and a block in either direction
 * overrides every other rule (except viewing your own content).
 */

export type ProfileVisibility = 'private' | 'friends' | 'public';
export type SharedContentVisibility = 'private' | 'friends' | 'group' | 'public';
export type MessagePolicy = 'public' | 'friends-only' | 'nobody';

export const VISIBILITY_LEVELS: readonly SharedContentVisibility[] = [
  'private', 'friends', 'group', 'public',
];

export function isVisibilityLevel(value: unknown): value is SharedContentVisibility {
  return typeof value === 'string'
    && (VISIBILITY_LEVELS as readonly string[]).includes(value);
}

export type RelationshipKind = 'self' | 'friend' | 'group-member' | 'stranger' | 'blocked';

export interface Relationship {
  isSelf?: boolean;
  isFriend?: boolean;
  /** Viewer belongs to the group the content was shared with. */
  isGroupMember?: boolean;
  /** Target/owner has blocked the viewer. */
  blockedByTarget?: boolean;
  /** Viewer has blocked the target/owner. */
  hasBlockedTarget?: boolean;
}

export type RelationshipInput = RelationshipKind | Relationship | null | undefined;

function normalizeRelationship(input: RelationshipInput): Required<Relationship> {
  const base: Required<Relationship> = {
    isSelf: false, isFriend: false, isGroupMember: false,
    blockedByTarget: false, hasBlockedTarget: false,
  };
  if (!input) return base;
  if (typeof input === 'string') {
    if (input === 'self') base.isSelf = true;
    else if (input === 'friend') base.isFriend = true;
    else if (input === 'group-member') base.isGroupMember = true;
    else if (input === 'blocked') base.blockedByTarget = true;
    return base;
  }
  return {
    isSelf: input.isSelf === true,
    isFriend: input.isFriend === true,
    isGroupMember: input.isGroupMember === true,
    blockedByTarget: input.blockedByTarget === true,
    hasBlockedTarget: input.hasBlockedTarget === true,
  };
}

export type UserRef = string | { userId?: string; id?: string } | null | undefined;

function userIdOf(ref: UserRef): string | null {
  if (!ref) return null;
  return typeof ref === 'string' ? ref : (ref.userId ?? ref.id ?? null);
}

function resolveRelationship(
  viewer: UserRef,
  ownerId: string | null,
  relationship: RelationshipInput,
): Required<Relationship> {
  const rel = normalizeRelationship(relationship);
  const viewerId = userIdOf(viewer);
  if (viewerId !== null && ownerId !== null && viewerId === ownerId) rel.isSelf = true;
  return rel;
}

function isBlocked(rel: Required<Relationship>): boolean {
  return rel.blockedByTarget || rel.hasBlockedTarget;
}

export interface ProfilePrivacySettings {
  userId?: string;
  id?: string;
  profileVisibility?: ProfileVisibility | string | null;
  visibility?: ProfileVisibility | string | null;
}

/**
 * May `viewer` see the target's profile? `private` = self only,
 * `friends` = self + friends, `public` = anyone (including signed-out).
 * Missing/unknown visibility fails closed to `private`; blocks override.
 */
export function canViewProfile(
  viewer: UserRef,
  target: ProfilePrivacySettings,
  relationship?: RelationshipInput,
): boolean {
  const rel = resolveRelationship(viewer, userIdOf(target), relationship);
  if (rel.isSelf) return true;
  if (isBlocked(rel)) return false;
  const visibility = target.profileVisibility ?? target.visibility;
  if (visibility === 'public') return true;
  if (visibility === 'friends') return rel.isFriend;
  return false;
}

/** Normalise stored message-policy values (aliases included); default friends-only. */
export function normalizeMessagePolicy(
  value: string | null | undefined,
): MessagePolicy {
  switch ((value ?? '').trim().toLowerCase()) {
    case 'public': case 'everyone': case 'anyone': return 'public';
    case 'nobody': case 'none': case 'no-one': return 'nobody';
    default: return 'friends-only'; // 'friends', 'friends-only', missing, unknown
  }
}

export interface MessagePrivacySettings {
  userId?: string;
  id?: string;
  messagePolicy?: string | null;
  messagingVisibility?: string | null;
}

/**
 * May `viewer` message the target? Never yourself, never across a block,
 * never signed-out. `public` = any signed-in user, `friends-only` (the
 * default) = friends, `nobody` = no one.
 */
export function canMessage(
  viewer: UserRef,
  target: MessagePrivacySettings,
  relationship?: RelationshipInput,
): boolean {
  const rel = resolveRelationship(viewer, userIdOf(target), relationship);
  if (rel.isSelf || isBlocked(rel)) return false;
  if (userIdOf(viewer) === null && !rel.isFriend) return false; // signed-out
  const policy = normalizeMessagePolicy(target.messagePolicy ?? target.messagingVisibility);
  if (policy === 'public') return userIdOf(viewer) !== null;
  if (policy === 'friends-only') return rel.isFriend;
  return false;
}

export interface SharedContent {
  ownerId?: string;
  authorId?: string;
  visibility?: SharedContentVisibility | string | null;
  groupId?: string | null;
}

/**
 * May `viewer` see shared content? `private` = owner only, `friends` =
 * owner + friends, `group` = owner + members of the target group (friends
 * are not automatically included), `public` = anyone. Missing/unknown
 * visibility fails closed to `private`; blocks override.
 */
export function canViewSharedContent(
  viewer: UserRef,
  content: SharedContent,
  relationship?: RelationshipInput,
): boolean {
  const rel = resolveRelationship(viewer, content.ownerId ?? content.authorId ?? null, relationship);
  if (rel.isSelf) return true;
  if (isBlocked(rel)) return false;
  switch (content.visibility) {
    case 'public': return true;
    case 'friends': return rel.isFriend;
    case 'group': return rel.isGroupMember;
    default: return false; // 'private' and anything unknown
  }
}
