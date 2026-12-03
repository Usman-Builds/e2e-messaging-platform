import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { RealtimeService } from '../realtime/realtime.service';
import { MembershipService } from './membership.service';
import { messageInclude, toMessageView } from './message-view';

/** Messages `userId` may currently see in a chat they joined at `joinedAt`. */
export function visibleMessages(
  userId: number,
  conversationId: number,
  joinedAt: Date,
): Prisma.MessageWhereInput {
  return {
    conversationId,
    sentAt: { not: null, gte: joinedAt },
    OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    hiddenFor: { none: { userId } },
  };
}

@Injectable()
export class ChatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly membership: MembershipService,
    private readonly realtime: RealtimeService,
  ) {}

  async openDirect(userId: number, otherId: number) {
    if (userId === otherId) {
      throw new BadRequestException('You cannot chat with yourself');
    }
    const directKey = [userId, otherId].sort((a, b) => a - b).join(':');
    const existing = await this.prisma.conversation.findUnique({
      where: { directKey },
    });
    if (existing) return this.get(userId, existing.id);
    if (!(await this.access.areContacts(userId, otherId))) {
      throw new ForbiddenException('You can only message your contacts');
    }
    const created = await this.prisma.conversation.upsert({
      where: { directKey },
      update: {},
      create: {
        type: 'DIRECT',
        directKey,
        participants: { create: [{ userId }, { userId: otherId }] },
      },
    });
    this.changed([userId, otherId], created.id);
    return this.get(userId, created.id);
  }

  async get(userId: number, chatId: number) {
    const mine = await this.membership.require(userId, chatId);
    const chat = await this.prisma.conversation.findUniqueOrThrow({
      where: { id: chatId },
      include: { participants: { orderBy: { joinedAt: 'asc' } } },
    });
    const visible = visibleMessages(userId, chatId, mine.joinedAt);
    const [views, last, unread] = await Promise.all([
      this.access.userViews(
        userId,
        chat.participants.map((p) => p.userId),
      ),
      this.prisma.message.findFirst({
        where: visible,
        orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
        include: messageInclude,
      }),
      this.prisma.message.count({
        where: {
          AND: [
            visible,
            { senderId: { not: userId }, deletedAt: null },
            mine.lastReadAt ? { sentAt: { gt: mine.lastReadAt } } : {},
          ],
        },
      }),
    ]);
    return {
      id: chat.id,
      type: chat.type,
      name: chat.name,
      description: chat.description,
      avatar: chat.avatar,
      currentKeyVersion: chat.currentKeyVersion,
      needsRekey: chat.needsRekey,
      disappearingSeconds: chat.disappearingSeconds,
      createdAt: chat.createdAt,
      me: {
        role: mine.role,
        muted: mine.muted,
        pinned: mine.pinned,
        archived: mine.archived,
      },
      participants: chat.participants.map((p) => ({
        role: p.role,
        user: views.get(p.userId)!,
      })),
      lastMessage: last && toMessageView(last, userId),
      unreadCount: unread,
    };
  }

  async list(userId: number) {
    const rows = await this.prisma.participant.findMany({
      where: { userId },
      select: { conversationId: true },
    });
    const chats = await Promise.all(
      rows.map((r) => this.get(userId, r.conversationId)),
    );
    const activity = (c: (typeof chats)[number]) =>
      (c.lastMessage?.sentAt ?? c.createdAt).getTime();
    return chats.sort(
      (a, b) =>
        Number(b.me.pinned) - Number(a.me.pinned) || activity(b) - activity(a),
    );
  }

  /** Per-user flags: archive, pin and mute. */
  async setFlags(
    userId: number,
    chatId: number,
    data: { archived?: boolean; pinned?: boolean; muted?: boolean },
  ) {
    await this.membership.require(userId, chatId);
    await this.prisma.participant.update({
      where: { conversationId_userId: { conversationId: chatId, userId } },
      data,
    });
    this.changed([userId], chatId);
    return data;
  }

  async setDisappearing(
    userId: number,
    chatId: number,
    seconds: number | null,
  ) {
    const mine = await this.membership.require(userId, chatId);
    if (mine.conversation.type === 'GROUP' && mine.role === 'MEMBER') {
      throw new ForbiddenException('Only group admins can change the timer');
    }
    await this.membership.assertCanPost(mine);
    const disappearingSeconds = seconds || null;
    await this.prisma.conversation.update({
      where: { id: chatId },
      data: { disappearingSeconds },
    });
    this.changed(await this.membership.memberIds(chatId), chatId);
    return { disappearingSeconds };
  }

  changed(userIds: number[], chatId: number) {
    this.realtime.emitToUsers(userIds, 'chat:update', { chatId });
  }
}
