import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';

@Injectable()
export class FriendService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
  ) {}

  async findByUsername(username: string) {
    const user = await this.prisma.user.findUnique({
      where: { username: username.toLowerCase().trim() },
      select: { id: true },
    });
    if (!user) throw new BadRequestException('User not found');
    return user.id;
  }

  async sendRequest(senderId: number, receiverUsername: string) {
    return this.sendRequestTo(
      senderId,
      await this.findByUsername(receiverUsername),
    );
  }

  async sendRequestTo(senderId: number, receiverId: number) {
    if (receiverId === senderId) {
      throw new BadRequestException('You cannot send a request to yourself');
    }
    // Blocks are reported as a missing user so they are not disclosed.
    if (await this.access.isBlocked(senderId, receiverId)) {
      throw new BadRequestException('User not found');
    }
    const between = {
      OR: [
        { senderId, receiverId },
        { senderId: receiverId, receiverId: senderId },
      ],
    };
    const existing = await this.prisma.friendRequest.findFirst({
      where: { ...between, status: { in: ['PENDING', 'ACCEPTED'] } },
    });
    if (existing?.status === 'ACCEPTED') {
      throw new BadRequestException('You are already friends');
    }
    if (existing) {
      throw new BadRequestException(
        existing.senderId === senderId
          ? 'Friend request already sent'
          : 'This user already sent you a request',
      );
    }
    // asking again at once after a refusal is not allowed
    const refused = await this.prisma.friendRequest.findFirst({
      where: {
        senderId,
        receiverId,
        status: 'REJECTED',
        updatedAt: { gt: new Date(Date.now() - 24 * 3600_000) },
      },
    });
    if (refused) {
      throw new BadRequestException(
        'You cannot send a request to this user right now',
      );
    }
    // Old rejected rows would otherwise collide with the unique key.
    await this.prisma.friendRequest.deleteMany({ where: between });
    const request = await this.prisma.friendRequest.create({
      data: { senderId, receiverId },
    });
    await this.notifications.notify(receiverId, 'FRIEND_REQUEST', {
      userId: senderId,
      requestId: request.id,
    });
    return request;
  }

  async respondToRequest(userId: number, requestId: number, accept: boolean) {
    const request = await this.prisma.friendRequest.findUnique({
      where: { id: requestId },
    });
    if (!request || request.receiverId !== userId) {
      throw new BadRequestException('Friend request not found');
    }
    if (request.status !== 'PENDING') {
      throw new BadRequestException('This request has already been processed');
    }
    const updated = await this.prisma.friendRequest.update({
      where: { id: requestId },
      data: { status: accept ? 'ACCEPTED' : 'REJECTED' },
    });
    if (accept) {
      await this.notifications.notify(request.senderId, 'FRIEND_ACCEPT', {
        userId,
      });
      this.contactsChanged(userId, request.senderId);
    }
    return updated;
  }

  async getFriends(userId: number) {
    return this.access.listViews(userId, await this.access.contactIds(userId));
  }

  async removeFriend(userId: number, friendId: number) {
    const deleted = await this.prisma.friendRequest.deleteMany({
      where: {
        status: 'ACCEPTED',
        OR: [
          { senderId: userId, receiverId: friendId },
          { senderId: friendId, receiverId: userId },
        ],
      },
    });
    if (deleted.count === 0) {
      throw new BadRequestException('Friend relationship not found');
    }
    await this.prisma.contactPreference.deleteMany({
      where: {
        OR: [
          { ownerId: userId, contactId: friendId },
          { ownerId: friendId, contactId: userId },
        ],
      },
    });
    this.contactsChanged(userId, friendId);
    return { message: 'Friend removed successfully' };
  }

  async getIncomingRequests(userId: number) {
    const requests = await this.prisma.friendRequest.findMany({
      where: { receiverId: userId, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
    });
    const views = await this.access.userViews(
      userId,
      requests.map((r) => r.senderId),
    );
    return requests.map((r) => ({ ...r, sender: views.get(r.senderId) }));
  }

  contactsChanged(a: number, b: number) {
    this.realtime.emitToUsers([a, b], 'contact:status', { changed: true });
  }
}
