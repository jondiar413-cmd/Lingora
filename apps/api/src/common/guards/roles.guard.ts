import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import type { AuthenticatedUser } from './jwt-auth.guard';

/** Pure RBAC check (unit-tested). Empty required list = any authenticated user. */
export function hasRequiredRole(userRoles: string[], required?: string[]): boolean {
  if (!required?.length) return true;
  return required.some((r) => userRoles.includes(r));
}

/** Must run after JwtAuthGuard. No @Roles metadata = any authenticated user. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[] | undefined>(ROLES_KEY, [
      ctx.getHandler(), ctx.getClass(),
    ]);
    if (!required?.length) return true;
    const user = ctx.switchToHttp().getRequest().user as AuthenticatedUser | undefined;
    if (!user || !hasRequiredRole(user.roles, required)) {
      throw new ForbiddenException('Insufficient role');
    }
    return true;
  }
}
