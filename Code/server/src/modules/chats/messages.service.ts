import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { MediaService } from '../media/media.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';
import { visibleMessages } from './chats.service';
import { ForwardDto, SendMessageDto } from './dto';
import { Membership, MembershipService } from './membership.service';
import { messageInclude, toMessageView } from './message-view';

const MAX_SCHEDULE_MS = 365 * 24 * 60 * 60 * 1000;

@Injectable()
export class MessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly membership: MembershipService,
    private readonly media: MediaService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
  ) {}

  async list(userId: number, chatId: number, before?: number, take = 50) {
    const mine = await this.membership.require(userId, chatId);
    const rows = await this.prisma.message.findMany({
      where: visibleMessages(userId, chatId, mine.joinedAt),
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(take, 1), 100),
      ...(before ? { cursor: { id: before }, skip: 1 } : {}),
      include: messageInclude,
    });
    await this.markDelivered(
      userId,
      rows.filter((m) => m.senderId !== userId).map((m) => m.id),
    );
    return rows.reverse().map((m) => toMessageView(m, userId));
  }

  /** Validates that a payload may be posted to a chat by this member. */
  private async check(mine: Membership, dto: SendMessageDto) {
    await this.membership.assertCanPost(mine);
    const { currentKeyVersion, needsRekey } = mine.conversation;
    if (needsRekey || dto.keyVersion !== currentKeyVersion) {
      throw new ConflictException('The chat key has changed');
    }
    if (dto.type === 'SYSTEM') {
      throw new BadRequestException('Invalid message type');
    }
    if (dto.replyToId) {
      const target = await this.prisma.message.findFirst({
        where: {
          AND: [
            { id: dto.replyToId },
            visibleMessages(mine.userId, mine.conversationId, mine.joinedAt),
          ],
        },
        select: { id: true },
      });
      if (!target) throw new BadRequestException('Replied message not found');
    }
    for (const id of dto.mediaIds ?? []) {
      await this.media.requireAccess(mine.userId, id);
    }
  }

  async send(
    userId: number,
    chatId: number,
    dto: SendMessageDto,
    options: { forwarded?: boolean; scheduledFor?: string } = {},
  ) {
    const mine = await this.membership.require(userId, chatId);
    await this.check(mine, dto);

    let scheduledFor: Date | null = null;
    if (options.scheduledFor) {
      scheduledFor = new Date(options.scheduledFor);
      const delay = scheduledFor.getTime() - Date.now();
      if (!(delay > 0 && delay <= MAX_SCHEDULE_MS)) {
        throw new BadRequestException(
          'Schedule a time within the next 12 months',
        );
      }
    }
    const message = await this.prisma.message.create({
      data: {
        conversationId: chatId,
        senderId: userId,
        type: dto.type ?? 'TEXT',
        ciphertext: dto.ciphertext,
        iv: dto.iv,
        keyVersion: dto.keyVersion,
        replyToId: dto.replyToId,
        forwarded: options.forwarded ?? false,
        scheduledFor,
        media: {
          create: [...new Set(dto.mediaIds ?? [])].map((mediaId) => ({
            mediaId,
          })),
        },
      },
    });
    if (!scheduledFor) await this.publish(message.id);
    return this.view(userId, message.id);
  }

  /** Marks a message as sent and delivers it. Safe to call only once. */
  async publish(messageId: number) {
    const draft = await this.prisma.message.findUniqueOrThrow({
      where: { id: messageId },
      include: { conversation: true },
    });
    const sentAt = new Date();
    const ttl = draft.conversation.disappearingSeconds;
    const { count } = await this.prisma.message.updateMany({
      where: { id: messageId, sentAt: null },
      data: {
        sentAt,
        expiresAt: ttl ? new Date(sentAt.getTime() + ttl * 1000) : null,
      },
    });
    if (!count) return;

    const participants = await this.prisma.participant.findMany({
      where: { conversationId: draft.conversationId },
    });
    const row = await this.load(messageId);
    const group = draft.conversation.type === 'GROUP';
    for (const p of participants) {
      const view = toMessageView(row, p.userId);
      this.realtime.emitToUser(p.userId, 'message:receive', view);
      if (group) this.realtime.emitToUser(p.userId, 'group:message', view);
      if (view.mediaIds.length) {
        const event = group ? 'group:media' : 'media:send';
        this.realtime.emitToUser(p.userId, event, view);
      }
      if (p.userId !== row.senderId && !p.muted) {
        await this.notifications.notify(
          p.userId,
          group ? 'GROUP_MESSAGE' : 'MESSAGE',
          { chatId: draft.conversationId, userId: row.senderId },
        );
      }
    }
  }

  /** Releases a due scheduled message, or drops it if no longer permitted. */
  async release(messageId: number) {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
    });
    if (!message || message.sentAt) return;
    try {
      const mine = await this.membership.require(
        message.senderId,
        message.conversationId,
      );
      await this.membership.assertCanPost(mine);
    } catch {
      await this.prisma.message.delete({ where: { id: messageId } });
      return;
    }
    await this.publish(messageId);
  }

  async scheduled(userId: number, chatId: number) {
    await this.membership.require(userId, chatId);
    const rows = await this.prisma.message.findMany({
      where: { conversationId: chatId, senderId: userId, sentAt: null },
      orderBy: { scheduledFor: 'asc' },
      include: messageInclude,
    });
    return rows.map((m) => toMessageView(m, userId));
  }

  async remove(
    userId: number,
    chatId: number,
    messageId: number,
    scope: string,
  ) {
    const { mine, message } = await this.find(userId, messageId, chatId);
    if (!message.sentAt) {
      await this.prisma.message.delete({ where: { id: messageId } });
      return { deleted: true };
    }
    if (scope !== 'everyone') {
      await this.prisma.hiddenMessage.upsert({
        where: { messageId_userId: { messageId, userId } },
        create: { messageId, userId },
        update: {},
      });
      this.realtime.emitToUser(userId, 'message:removed', {
        chatId,
        messageId,
      });
      return { deleted: true };
    }
    const moderator =
      mine.conversation.type === 'GROUP' && mine.role !== 'MEMBER';
    if (message.senderId !== userId && !moderator) {
      throw new ForbiddenException('Only the sender can delete for everyone');
    }
    await this.prisma.$transaction([
      this.prisma.messageMedia.deleteMany({ where: { messageId } }),
      this.prisma.reaction.deleteMany({ where: { messageId } }),
      this.prisma.star.deleteMany({ where: { messageId } }),
      this.prisma.message.update({
        where: { id: messageId },
        data: { deletedAt: new Date(), ciphertext: '', iv: '', pinnedAt: null },
      }),
    ]);
    await this.updated(messageId);
    return { deleted: true };
  }

  async react(
    userId: number,
    chatId: number,
    messageId: number,
    emoji: string,
    add: boolean,
  ) {
    const { mine, message } = await this.find(userId, messageId, chatId);
    if (message.deletedAt || !message.sentAt) {
      throw new BadRequestException('Cannot react to this message');
    }
    await this.membership.assertCanPost(mine);
    if (add) {
      await this.prisma.reaction.upsert({
        where: { messageId_userId_emoji: { messageId, userId, emoji } },
        create: { messageId, userId, emoji },
        update: {},
      });
    } else {
      await this.prisma.reaction.deleteMany({
        where: { messageId, userId, emoji },
      });
    }
    await this.updated(messageId);
    return this.view(userId, messageId);
  }

  /** The client re-encrypts the content separately for every target chat. */
  async forward(
    userId: number,
    chatId: number,
    messageId: number,
    dto: ForwardDto,
  ) {
    const { message } = await this.find(userId, messageId, chatId);
    if (message.deletedAt || !message.sentAt) {
      throw new BadRequestException('Cannot forward this message');
    }
    // check every target first so a bad one does not leave a partial forward
    for (const target of dto.targets) {
      await this.check(await this.membership.require(userId, target.chatId), {
        ...target,
        replyToId: undefined,
      });
    }
    const sent: Awaited<ReturnType<MessagesService['send']>>[] = [];
    for (const { chatId: targetId, ...payload } of dto.targets) {
      sent.push(
        await this.send(
          userId,
          targetId,
          { ...payload, type: message.type, replyToId: undefined },
          { forwarded: true },
        ),
      );
    }
    return sent;
  }

  async markDelivered(userId: number, messageIds: number[]) {
    if (!messageIds.length) return;
    const rows = await this.prisma.message.findMany({
      where: {
        id: { in: messageIds },
        senderId: { not: userId },
        sentAt: { not: null },
        conversation: { participants: { some: { userId } } },
        receipts: { none: { userId, deliveredAt: { not: null } } },
      },
      select: { id: true, senderId: true, conversationId: true },
    });
    const deliveredAt = new Date();
    for (const m of rows) {
      await this.prisma.messageReceipt.upsert({
        where: { messageId_userId: { messageId: m.id, userId } },
        create: { messageId: m.id, userId, deliveredAt },
        update: { deliveredAt },
      });
      this.realtime.emitToUser(m.senderId, 'message:delivered', {
        chatId: m.conversationId,
        messageId: m.id,
        userId,
        deliveredAt,
      });
    }
  }

  async markRead(userId: number, chatId: number) {
    const mine = await this.membership.require(userId, chatId);
    const now = new Date();
    const unread = await this.prisma.message.findMany({
      where: {
        AND: [
          visibleMessages(userId, chatId, mine.joinedAt),
          { senderId: { not: userId } },
          { receipts: { none: { userId, readAt: { not: null } } } },
        ],
      },
      select: { id: true, senderId: true },
    });
    await this.prisma.participant.update({
      where: { conversationId_userId: { conversationId: chatId, userId } },
      data: { lastReadAt: now },
    });
    await this.notifications.markChatRead(userId, chatId);
    const { readReciepts } = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { readReciepts: true },
    });
    const ids = unread.map((m) => m.id);
    await this.markDelivered(userId, ids);
    // With read receipts off, nothing about reading leaves this account.
    if (readReciepts && ids.length) {
      await this.prisma.messageReceipt.updateMany({
        where: { userId, messageId: { in: ids } },
        data: { readAt: now },
      });
      for (const senderId of new Set(unread.map((m) => m.senderId))) {
        this.realtime.emitToUser(senderId, 'message:read', {
          chatId,
          userId,
          readAt: now,
          messageIds: unread
            .filter((m) => m.senderId === senderId)
            .map((m) => m.id),
        });
      }
    }
    return { read: ids.length };
  }

  async pin(userId: number, messageId: number, pinned: boolean) {
    const { mine, message } = await this.find(userId, messageId);
    if (message.deletedAt || !message.sentAt) {
      throw new BadRequestException('Cannot pin this message');
    }
    await this.membership.assertCanPost(mine);
    await this.prisma.message.update({
      where: { id: messageId },
      data: { pinnedAt: pinned ? new Date() : null },
    });
    await this.updated(messageId);
    return { pinned };
  }

  async pins(userId: number, chatId: number) {
    const mine = await this.membership.require(userId, chatId);
    const rows = await this.prisma.message.findMany({
      where: {
        AND: [
          visibleMessages(userId, chatId, mine.joinedAt),
          { pinnedAt: { not: null } },
        ],
      },
      orderBy: { pinnedAt: 'desc' },
      include: messageInclude,
    });
    return rows.map((m) => toMessageView(m, userId));
  }

  async star(userId: number, messageId: number, starred: boolean) {
    await this.find(userId, messageId);
    if (starred) {
      await this.prisma.star.upsert({
        where: { messageId_userId: { messageId, userId } },
        create: { messageId, userId },
        update: {},
      });
    } else {
      await this.prisma.star.deleteMany({ where: { messageId, userId } });
    }
    return { starred };
  }

  async starred(userId: number) {
    const rows = await this.prisma.message.findMany({
      where: {
        stars: { some: { userId } },
        sentAt: { not: null },
        deletedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        hiddenFor: { none: { userId } },
        conversation: { participants: { some: { userId } } },
      },
      orderBy: { sentAt: 'desc' },
      take: 200,
      include: messageInclude,
    });
    return rows.map((m) => toMessageView(m, userId));
  }

  /** Re-sends a changed message to everyone in the chat. */
  private async updated(messageId: number) {
    const row = await this.load(messageId);
    for (const id of await this.membership.memberIds(row.conversationId)) {
      // `starred` is personal, so each member gets their own view
      this.realtime.emitToUser(id, 'message:update', toMessageView(row, id));
    }
  }

  private load(id: number) {
    return this.prisma.message.findUniqueOrThrow({
      where: { id },
      include: messageInclude,
    });
  }

  private async view(userId: number, id: number) {
    return toMessageView(await this.load(id), userId);
  }

  /** A message the user can see (or their own pending scheduled one). */
  private async find(userId: number, messageId: number, chatId?: number) {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
      include: { hiddenFor: { where: { userId } } },
    });
    if (!message || (chatId && message.conversationId !== chatId)) {
      throw new NotFoundException('Message not found');
    }
    const mine = await this.membership.require(userId, message.conversationId);
    const visible = message.sentAt
      ? message.sentAt >= mine.joinedAt &&
        !message.hiddenFor.length &&
        (!message.expiresAt || message.expiresAt > new Date())
      : message.senderId === userId;
    if (!visible) throw new NotFoundException('Message not found');
    return { mine, message };
  }
}
