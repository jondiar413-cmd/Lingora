import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { getEnv } from '../config/env';

export interface AuthenticatedUser { id: string; email: string; roles: string[]; sessionId?: string; }

/**
 * Verifies the short-lived access JWT (Authorization: Bearer <token>).
 * Roles ride in the token for cheap checks; sensitive/admin mutations should
 * additionally re-check roles + session revocation against the DB (see CMS).
 * TODO: check Session.revokedAt via a Redis denylist for instant revocation
 * of access tokens before their (15 min) expiry.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers?.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Missing bearer token');
    try {
      const payload = jwt.verify(header.slice(7), getEnv().JWT_ACCESS_SECRET) as jwt.JwtPayload;
      if (!payload.sub) throw new Error('no subject');
      req.user = {
        id: payload.sub,
        email: String(payload.email ?? ''),
        roles: Array.isArray(payload.roles) ? payload.roles.map(String) : [],
        sessionId: typeof payload.sid === 'string' ? payload.sid : undefined,
      } satisfies AuthenticatedUser;
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }
}
