import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { toUserView, UserView, viewableUser } from './user-view';

/** Friendship, blocking and privacy rules shared by every feature. */
@Injectable()
export class AccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async contactIds(userId: number): Promise<number[]> {
    const rows = await this.prisma.friendRequest.findMany({
      where: {
        status: 'ACCEPTED',
        OR: [{ senderId: userId }, { receiverId: userId }],
      },
      select: { senderId: true, receiverId: true },
    });
    return rows.map((r) => (r.senderId === userId ? r.receiverId : r.senderId));
  }

  async areContacts(a: number, b: number) {
    const row = await this.prisma.friendRequest.findFirst({
      where: {
        status: 'ACCEPTED',
        OR: [
          { senderId: a, receiverId: b },
          { senderId: b, receiverId: a },
        ],
      },
      select: { id: true },
    });
    return !!row;
  }

  /** Users on either side of a block with `userId`. */
  async blockedIds(userId: number): Promise<Set<number>> {
    const rows = await this.prisma.block.findMany({
      where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
    });
    return new Set(
      rows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)),
    );
  }

  async isBlocked(a: number, b: number) {
    const count = await this.prisma.block.count({
      where: {
        OR: [
          { blockerId: a, blockedId: b },
          { blockerId: b, blockedId: a },
        ],
      },
    });
    return count > 0;
  }

  async userViews(
    viewerId: number,
    userIds: number[],
  ): Promise<Map<number, UserView>> {
    if (!userIds.length) return new Map();
    const [users, contacts, blocked] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: userIds } },
        select: viewableUser,
      }),
      this.contactIds(viewerId),
      this.blockedIds(viewerId),
    ]);
    const contactSet = new Set(contacts);
    return new Map(
      users.map((u) => [
        u.id,
        toUserView(
          u,
          {
            isSelf: u.id === viewerId,
            isContact: contactSet.has(u.id),
            isBlocked: blocked.has(u.id),
          },
          this.realtime.isOnline(u.id),
        ),
      ]),
    );
  }

  /** Views in the same order as `userIds`. */
  async listViews(viewerId: number, userIds: number[]): Promise<UserView[]> {
    const views = await this.userViews(viewerId, userIds);
    return userIds.flatMap((id) => views.get(id) ?? []);
  }
}
