import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { DeliveryService } from './delivery.service';
import { PushSubscriptionDto } from './dto';

export type NotificationType =
  | 'MESSAGE'
  | 'GROUP_MESSAGE'
  | 'FRIEND_REQUEST'
  | 'FRIEND_ACCEPT'
  | 'GROUP_ADDED'
  | 'CALL'
  | 'STATUS'
  | 'DEVICE';

const titles: Record<NotificationType, string> = {
  MESSAGE: 'New message',
  GROUP_MESSAGE: 'New group message',
  FRIEND_REQUEST: 'New friend request',
  FRIEND_ACCEPT: 'Friend request accepted',
  GROUP_ADDED: 'You were added to a group',
  CALL: 'Incoming call',
  STATUS: 'New status update',
  DEVICE: 'A new device was added to your account',
};

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly delivery: DeliveryService,
  ) {}

  async notify(
    userId: number,
    type: NotificationType,
    data: Record<string, Prisma.InputJsonValue>,
  ) {
    const isMessage = type === 'MESSAGE' || type === 'GROUP_MESSAGE';
    if (isMessage) {
      const prefs = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { notifyMessages: true, notifyGroups: true },
      });
      const enabled =
        type === 'MESSAGE' ? prefs?.notifyMessages : prefs?.notifyGroups;
      if (!enabled) return;
    }

    // Unread message notifications collapse into one per conversation.
    const existing = isMessage
      ? await this.prisma.notification.findFirst({
          where: {
            userId,
            type,
            readAt: null,
            data: { path: ['chatId'], equals: data.chatId },
          },
        })
      : null;

    const notification = existing
      ? await this.prisma.notification.update({
          where: { id: existing.id },
          data: {
            createdAt: new Date(),
            data: {
              ...data,
              count: Number((existing.data as any).count ?? 1) + 1,
            },
          },
        })
      : await this.prisma.notification.create({
          data: { userId, type, data },
        });

    this.realtime.emitToUser(userId, 'notification:new', notification);

    if (!this.realtime.isOnline(userId)) {
      const url = data.chatId ? `/chats/${data.chatId as number}` : '/chats';
      void this.delivery
        .deliver(userId, titles[type], url)
        .catch((err) => this.logger.warn(String(err)));
    }
  }

  async list(userId: number) {
    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { items, unread };
  }

  async markRead(userId: number, ids?: number[]) {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
      data: { readAt: new Date() },
    });
    return { updated: count };
  }

  async markChatRead(userId: number, chatId: number) {
    await this.prisma.notification.updateMany({
      where: {
        userId,
        readAt: null,
        data: { path: ['chatId'], equals: chatId },
      },
      data: { readAt: new Date() },
    });
  }

  publicKey() {
    return { publicKey: this.delivery.vapidPublicKey };
  }

  async subscribe(userId: number, dto: PushSubscriptionDto) {
    const data = { userId, p256dh: dto.p256dh, auth: dto.auth };
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: dto.endpoint },
      create: { endpoint: dto.endpoint, ...data },
      update: data,
    });
    return { subscribed: true };
  }

  async unsubscribe(userId: number, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({
      where: { userId, endpoint },
    });
    return { subscribed: false };
  }
}
