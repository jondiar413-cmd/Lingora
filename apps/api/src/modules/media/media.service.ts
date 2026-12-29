import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { PrismaService } from '../../common/prisma/prisma.service';

export const requestUploadSchema = z.object({
  kind: z.enum(['image', 'audio', 'video', 'document']),
  mimeType: z.string().min(3).max(100),
  sizeBytes: z.number().int().positive().max(200 * 1024 * 1024),
});
export type RequestUploadDto = z.infer<typeof requestUploadSchema>;

/**
 * Media assets (lesson audio, pronunciation recordings, avatars).
 * INTERFACE-ONLY upload: this records the asset and its storage key, but
 * presigned-URL issuance needs an object-storage provider (S3/GCS/R2) and
 * its server-side credentials — TODO once that account exists. No fake URL
 * is returned; uploadUrl is null until storage is configured.
 */
@Injectable()
export class MediaService {
  constructor(private readonly prisma: PrismaService) {}

  async requestUpload(userId: string, dto: RequestUploadDto) {
    const storageKey = `users/${userId}/${randomUUID()}`;
    const asset = await this.prisma.mediaAsset.create({
      data: { ownerId: userId, kind: dto.kind, mimeType: dto.mimeType,
        sizeBytes: dto.sizeBytes, storageKey, status: 'pending_upload' },
    });
    return { asset, uploadUrl: null as string | null,
      note: 'Object storage not configured yet; presigned upload URL unavailable' };
  }

  async completeUpload(userId: string, id: string) {
    const asset = await this.prisma.mediaAsset.findFirst({ where: { id, ownerId: userId } });
    if (!asset) throw new NotFoundException('Media asset not found');
    // TODO: verify object exists + size/mime via storage HEAD before "ready",
    // then enqueue transcoding/thumbnail jobs on BullMQ.
    return this.prisma.mediaAsset.update({ where: { id }, data: { status: 'ready' } });
  }

  listMine(userId: string) {
    return this.prisma.mediaAsset.findMany({
      where: { ownerId: userId, deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 50,
    });
  }
}
