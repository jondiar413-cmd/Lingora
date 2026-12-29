// Role-based access control ranks, shared by the API guards and the CMS UI.
// Roles are strictly ordered: viewer < editor < admin. A higher role
// satisfies every lower requirement.
export const ROLES = ['viewer', 'editor', 'admin'] as const;
export type Role = (typeof ROLES)[number];

const ROLE_RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2 };

/** Type guard for untrusted role values (e.g. JWT claims, DB rows). */
export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/** Numeric rank of a role; unknown/missing roles rank below every role. */
export function roleRank(role: Role | null | undefined): number {
  return role != null && isRole(role) ? ROLE_RANK[role] : -1;
}

/**
 * True when `role` meets or exceeds `required`.
 * Null/undefined/unknown roles never satisfy any requirement (fail closed).
 */
export function hasAtLeastRole(
  role: Role | string | null | undefined,
  required: Role,
): boolean {
  return isRole(role) && ROLE_RANK[role] >= ROLE_RANK[required];
}
