import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { QueueService } from '../../common/queue/queue.service';

/**
 * In-app notifications + push enqueue. Delivery itself is a BullMQ worker
 * (TODO: FCM/APNs sender consuming the "notifications" queue); without
 * REDIS_URL the in-app row is still created and the push is dropped loudly.
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService, private readonly queue: QueueService) {}

  list(userId: string) {
    return this.prisma.notification.findMany({
      where: { userId }, orderBy: { createdAt: 'desc' }, take: 50,
    });
  }

  async markRead(userId: string, id: string): Promise<{ read: boolean }> {
    const r = await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null }, data: { readAt: new Date() },
    });
    return { read: r.count > 0 };
  }

  async markAllRead(userId: string): Promise<{ updated: number }> {
    const r = await this.prisma.notification.updateMany({
      where: { userId, readAt: null }, data: { readAt: new Date() },
    });
    return { updated: r.count };
  }

  /** Internal API for other modules (streak reminders, achievements, ...). */
  async notify(userId: string, type: 'streak' | 'achievement' | 'reminder' | 'community' | 'system' | 'billing',
    title: string, body = '') {
    const row = await this.prisma.notification.create({ data: { userId, type, title, body } });
    await this.queue.enqueue('notifications', 'push', { notificationId: row.id, userId });
    return row;
  }
}
