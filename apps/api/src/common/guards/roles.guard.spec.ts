import { ForbiddenException } from '@nestjs/common';
import { hasRequiredRole, RolesGuard } from './roles.guard';

describe('RBAC hasRequiredRole', () => {
  it('viewer can read but cannot mutate; editor/admin can', () => {
    expect(hasRequiredRole(['viewer'], ['viewer', 'editor', 'admin'])).toBe(true);
    expect(hasRequiredRole(['viewer'], ['editor', 'admin'])).toBe(false);
    expect(hasRequiredRole(['editor'], ['editor', 'admin'])).toBe(true);
    expect(hasRequiredRole(['admin'], ['editor', 'admin'])).toBe(true);
    expect(hasRequiredRole(['learner'], ['viewer', 'editor', 'admin'])).toBe(false);
  });

  it('empty required list allows any authenticated user', () => {
    expect(hasRequiredRole(['learner'], undefined)).toBe(true);
    expect(hasRequiredRole([], [])).toBe(true);
  });
});

describe('RolesGuard', () => {
  function guardWith(required: string[] | undefined, userRoles: string[] | null) {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(required) };
    const guard = new RolesGuard(reflector as never);
    const ctx = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => (userRoles ? { user: { id: 'u1', roles: userRoles } } : {}),
      }),
    };
    return { guard, ctx: ctx as never };
  }

  it('allows viewer on read routes, forbids on mutation routes', () => {
    const read = guardWith(['viewer', 'editor', 'admin'], ['viewer']);
    expect(read.guard.canActivate(read.ctx)).toBe(true);
    const write = guardWith(['editor', 'admin'], ['viewer']);
    expect(() => write.guard.canActivate(write.ctx)).toThrow(ForbiddenException);
  });

  it('forbids when there is no authenticated user', () => {
    const { guard, ctx } = guardWith(['admin'], null);
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });
});
