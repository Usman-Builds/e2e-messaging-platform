import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { RealtimeService } from '../realtime/realtime.service';
import { MembershipService } from './membership.service';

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
    await this.membership.require(userId, chatId);
    const [chat] = await this.describe(userId, { conversationId: chatId });
    return chat;
  }

  async list(userId: number) {
    const chats = await this.describe(userId, {});
    return chats.sort(
      (a, b) =>
        Number(b.me.pinned) - Number(a.me.pinned) ||
        b.activityAt.getTime() - a.activityAt.getTime(),
    );
  }

  /** The user's chats, in a handful of queries however many there are. */
  private async describe(userId: number, where: { conversationId?: number }) {
    const rows = await this.prisma.participant.findMany({
      where: { ...where, userId },
      include: {
        conversation: {
          include: { participants: { orderBy: { joinedAt: 'asc' } } },
        },
      },
    });
    const views = await this.access.userViews(
      userId,
      rows.flatMap((r) => r.conversation.participants.map((p) => p.userId)),
    );
    return rows.map(({ conversation: chat, ...mine }) => ({
      id: chat.id,
      type: chat.type,
      disappearingSeconds: chat.disappearingSeconds,
      createdAt: chat.createdAt,
      activityAt: chat.updatedAt,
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
    }));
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
