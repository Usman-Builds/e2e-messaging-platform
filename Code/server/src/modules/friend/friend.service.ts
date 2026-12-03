import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class FriendService {
  constructor(private readonly prisma: PrismaService) {}

  // 📩 Send friend request
  async sendRequest(senderId: number, receiverUsername: string) {
    if (!receiverUsername) {
      throw new BadRequestException('Receiver username is required');
    }

    const username = receiverUsername.toLowerCase().trim();

    const receiver = await this.prisma.user.findUnique({
      where: { username },
    });

    if (!receiver) {
      throw new BadRequestException('User not found');
    }

    if (receiver.id === senderId) {
      throw new BadRequestException('You cannot send a request to yourself');
    }

    // check existing request (any direction safety)
    const existing = await this.prisma.friendRequest.findFirst({
      where: {
        OR: [
          {
            senderId,
            receiverId: receiver.id,
          },
          {
            senderId: receiver.id,
            receiverId: senderId,
          },
        ],
        status: {
          in: ['PENDING', 'ACCEPTED'],
        },
      },
    });

    if (existing) {
      if (existing.status === 'PENDING') {
        throw new BadRequestException('Friend request already sent');
      }

      if (existing.status === 'ACCEPTED') {
        throw new BadRequestException('You are already friends');
      }
    }

    return this.prisma.friendRequest.create({
      data: {
        senderId,
        receiverId: receiver.id,
        status: 'PENDING',
      },
    });
  }

  // ✅ Accept / Reject request
  async respondToRequest(userId: number, requestId: number, accept: boolean) {
    const request = await this.prisma.friendRequest.findUnique({
      where: { id: requestId },
    });

    if (!request) {
      throw new BadRequestException('Friend request not found');
    }

    if (request.receiverId !== userId) {
      throw new BadRequestException(
        'You are not allowed to perform this action',
      );
    }

    if (request.status !== 'PENDING') {
      throw new BadRequestException('This request has already been processed');
    }

    return this.prisma.friendRequest.update({
      where: { id: requestId },
      data: {
        status: accept ? 'ACCEPTED' : 'REJECTED',
      },
    });
  }

  // 👥 Get friend list
  async getFriends(userId: number) {
    const friends = await this.prisma.friendRequest.findMany({
      where: {
        status: 'ACCEPTED',
        OR: [{ senderId: userId }, { receiverId: userId }],
      },
      include: {
        sender: true,
        receiver: true,
      },
    });

    return friends.map((f) => (f.senderId === userId ? f.receiver : f.sender));
  }

  // ❌ Remove friend
  async removeFriend(userId: number, friendUserId: number) {
    const deleted = await this.prisma.friendRequest.deleteMany({
      where: {
        status: 'ACCEPTED',
        OR: [
          { senderId: userId, receiverId: friendUserId },
          { senderId: friendUserId, receiverId: userId },
        ],
      },
    });

    if (deleted.count === 0) {
      throw new BadRequestException('Friend relationship not found');
    }

    return {
      message: 'Friend removed successfully',
    };
  }

  // 📥 Incoming requests
  async getIncomingRequests(userId: number) {
    return this.prisma.friendRequest.findMany({
      where: {
        receiverId: userId,
        status: 'PENDING',
      },
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            username: true,
            avatar: true,
          },
        },
      },
    });
  }
}
