import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';
import { ChatsService } from './chats.service';
import { CreateGroupDto, UpdateGroupDto } from './dto';
import { MembershipService } from './membership.service';

@Injectable()
export class GroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly membership: MembershipService,
    private readonly chats: ChatsService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
  ) {}

  private async assertAddable(actorId: number, targetId: number) {
    const target = await this.prisma.user.findUnique({
      where: { id: targetId },
      select: { name: true, groupAdd: true },
    });
    if (!target || !(await this.access.areContacts(actorId, targetId))) {
      throw new BadRequestException('You can only add your contacts');
    }
    if (!target.groupAdd) {
      throw new ForbiddenException(
        `${target.name} does not allow being added to groups`,
      );
    }
  }

  async create(userId: number, dto: CreateGroupDto) {
    const members = [...new Set(dto.memberIds)].filter((id) => id !== userId);
    for (const id of members) await this.assertAddable(userId, id);
    const group = await this.prisma.conversation.create({
      data: {
        type: 'GROUP',
        name: dto.name,
        description: dto.description,
        avatar: dto.avatar || null,
        participants: {
          create: [
            { userId, role: 'OWNER' as const },
            ...members.map((id) => ({ userId: id })),
          ],
        },
      },
    });
    await this.announce(members, group.id, userId);
    this.chats.changed([userId, ...members], group.id);
    return this.chats.get(userId, group.id);
  }

  async update(userId: number, groupId: number, dto: UpdateGroupDto) {
    await this.membership.requireGroup(userId, groupId, ['OWNER', 'ADMIN']);
    await this.prisma.conversation.update({
      where: { id: groupId },
      data: {
        name: dto.name,
        description: dto.description,
        avatar: dto.avatar === '' ? null : dto.avatar,
      },
    });
    await this.broadcast(groupId);
    return this.chats.get(userId, groupId);
  }

  async delete(userId: number, groupId: number) {
    await this.membership.requireGroup(userId, groupId, ['OWNER']);
    const members = await this.membership.memberIds(groupId);
    await this.prisma.conversation.delete({ where: { id: groupId } });
    this.chats.changed(members, groupId);
    return { deleted: true };
  }

  async addParticipant(userId: number, groupId: number, targetId: number) {
    await this.membership.requireGroup(userId, groupId, ['OWNER', 'ADMIN']);
    await this.assertAddable(userId, targetId);
    const members = await this.membership.memberIds(groupId);
    if (members.includes(targetId)) {
      throw new BadRequestException('Already a member');
    }
    await this.prisma.$transaction([
      this.prisma.participant.create({
        data: { conversationId: groupId, userId: targetId },
      }),
      this.prisma.conversation.update({
        where: { id: groupId },
        data: { needsRekey: true },
      }),
    ]);
    await this.announce([targetId], groupId, userId);
    await this.broadcast(groupId, true);
    return this.chats.get(userId, groupId);
  }

  /** Admins remove others; anyone may remove themselves (leave). */
  async removeParticipant(userId: number, groupId: number, targetId: number) {
    const mine = await this.membership.requireGroup(userId, groupId);
    if (targetId !== userId) {
      const target = await this.membership.requireGroup(targetId, groupId);
      if (
        mine.role === 'MEMBER' ||
        target.role === 'OWNER' ||
        (target.role === 'ADMIN' && mine.role !== 'OWNER')
      ) {
        throw new ForbiddenException('You cannot remove this member');
      }
    }
    await this.detach(targetId, groupId);
    this.chats.changed([targetId], groupId);
    return { removed: true };
  }

  async setAdmin(
    userId: number,
    groupId: number,
    targetId: number,
    admin: boolean,
  ) {
    await this.membership.requireGroup(
      userId,
      groupId,
      admin ? ['OWNER', 'ADMIN'] : ['OWNER'],
    );
    const target = await this.membership.requireGroup(targetId, groupId);
    if (target.role === 'OWNER') {
      throw new BadRequestException('The owner role cannot be changed');
    }
    await this.prisma.participant.update({
      where: {
        conversationId_userId: { conversationId: groupId, userId: targetId },
      },
      data: { role: admin ? 'ADMIN' : 'MEMBER' },
    });
    await this.broadcast(groupId);
    return this.chats.get(userId, groupId);
  }

  /** Muting affects only the caller's own notifications. */
  async setMuted(
    userId: number,
    groupId: number,
    targetId: number,
    muted: boolean,
  ) {
    if (userId !== targetId) {
      throw new ForbiddenException('You can only mute your own notifications');
    }
    await this.membership.requireGroup(userId, groupId);
    return this.chats.setFlags(userId, groupId, { muted });
  }

  /** Used before an account is deleted. */
  async leaveAll(userId: number) {
    const rows = await this.prisma.participant.findMany({
      where: { userId, conversation: { type: 'GROUP' } },
    });
    for (const row of rows) await this.detach(userId, row.conversationId);
  }

  /** Removes a member, hands over ownership and forces a new group key. */
  private async detach(userId: number, groupId: number) {
    await this.prisma.$transaction(async (tx) => {
      const leaving = await tx.participant.delete({
        where: { conversationId_userId: { conversationId: groupId, userId } },
      });
      await tx.conversationKey.deleteMany({
        where: { conversationId: groupId, userId },
      });
      const heir = await tx.participant.findFirst({
        where: { conversationId: groupId },
        // enum order is OWNER, ADMIN, MEMBER
        orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
      });
      if (!heir) {
        await tx.conversation.delete({ where: { id: groupId } });
        return;
      }
      if (leaving.role === 'OWNER') {
        await tx.participant.update({
          where: {
            conversationId_userId: {
              conversationId: groupId,
              userId: heir.userId,
            },
          },
          data: { role: 'OWNER' },
        });
      }
      await tx.conversation.update({
        where: { id: groupId },
        data: { needsRekey: true },
      });
    });
    await this.broadcast(groupId, true);
  }

  private async announce(userIds: number[], groupId: number, by: number) {
    for (const id of userIds) {
      await this.notifications.notify(id, 'GROUP_ADDED', {
        chatId: groupId,
        userId: by,
      });
    }
  }

  private async broadcast(groupId: number, keysChanged = false) {
    const members = await this.membership.memberIds(groupId);
    this.chats.changed(members, groupId);
    if (keysChanged) {
      this.realtime.emitToUsers(members, 'key:update', { chatId: groupId });
    }
  }
}
