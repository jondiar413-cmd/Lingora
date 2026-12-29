import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../common/prisma/prisma.service';
import { cefrLevelSchema } from '../../common/schemas';
import { PrivacyService } from '../privacy/privacy.service';

export const updateProfileSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  nativeLanguage: z.string().min(2).max(10).optional(),
  locale: z.string().min(2).max(10).optional(),
  timezone: z.string().min(1).max(64).optional(),
  targetLevel: cefrLevelSchema.optional(),
  dailyGoalXp: z.number().int().min(5).max(500).optional(),
  // Phase 4 privacy settings, enforced by the community module.
  visibility: z.enum(['public', 'friends', 'private']).optional(),
  progressSharing: z.enum(['public', 'friends', 'private']).optional(),
  messagingPolicy: z.enum(['everyone', 'friends', 'nobody']).optional(),
}).refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateProfileDto = z.infer<typeof updateProfileSchema>;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly privacy?: PrivacyService,
  ) {}

  async me(userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: {
        id: true, email: true, status: true, createdAt: true, profile: true,
        roles: { select: { role: { select: { name: true } } } },
        devices: { select: { id: true, platform: true, name: true, lastSeenAt: true } },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return { ...user, roles: user.roles.map((r) => r.role.name) };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    return this.prisma.profile.upsert({
      where: { userId },
      update: dto,
      create: { userId, displayName: dto.displayName ?? 'Learner', ...dto },
    });
  }

  /**
   * Legacy alias for DELETE /privacy/account: full soft-delete +
   * session revocation + community anonymisation + purge scheduling.
   * Prefer the privacy endpoint (typed confirmation) in new clients.
   */
  async deleteMe(userId: string) {
    if (this.privacy) return this.privacy.deleteAccount(userId, { confirm: 'DELETE' });
    await this.prisma.$transaction([
      this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
      this.prisma.user.update({ where: { id: userId }, data: { deletedAt: new Date(), status: 'deleted' } }),
    ]);
    return { deleted: true as const };
  }
}
