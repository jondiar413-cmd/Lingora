import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';
/** Usage: @Roles('admin', 'editor') — enforced by RolesGuard. */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
