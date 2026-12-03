import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { FriendService } from '../friend/friend.service';
import { ContactPreferenceDto } from './dto';

@Injectable()
export class ContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly friends: FriendService,
  ) {}

  /** Sends a request, or accepts the one already waiting from that user. */
  async add(userId: number, username: string) {
    const otherId = await this.friends.findByUsername(username);
    const incoming = await this.prisma.friendRequest.findFirst({
      where: { senderId: otherId, receiverId: userId, status: 'PENDING' },
    });
    return incoming
      ? this.friends.respondToRequest(userId, incoming.id, true)
      : this.friends.sendRequestTo(userId, otherId);
  }

  async list(userId: number) {
    const ids = await this.access.contactIds(userId);
    const [views, prefs] = await Promise.all([
      this.access.listViews(userId, ids),
      this.prisma.contactPreference.findMany({ where: { ownerId: userId } }),
    ]);
    const byId = new Map(prefs.map((p) => [p.contactId, p]));
    return views
      .map((v) => ({
        ...v,
        pinned: byId.get(v.id)?.pinned ?? false,
        favorite: byId.get(v.id)?.favorite ?? false,
      }))
      .sort(
        (a, b) =>
          Number(b.pinned) - Number(a.pinned) ||
          Number(b.favorite) - Number(a.favorite) ||
          a.name.localeCompare(b.name),
      );
  }

  async search(userId: number, query: string) {
    const needle = String(query ?? '')
      .trim()
      .toLowerCase();
    if (!needle) return { contacts: [], others: [] };
    const contacts = (await this.list(userId)).filter(
      (c) =>
        c.name.toLowerCase().includes(needle) || c.username?.includes(needle),
    );
    const exclude = [
      userId,
      ...(await this.access.contactIds(userId)),
      ...(await this.access.blockedIds(userId)),
    ];
    // Strangers are findable by username prefix only, never by email.
    const others =
      needle.length >= 3
        ? await this.prisma.user.findMany({
            where: { username: { startsWith: needle }, id: { notIn: exclude } },
            select: { id: true },
            take: 20,
          })
        : [];
    return {
      contacts,
      others: await this.access.listViews(
        userId,
        others.map((o) => o.id),
      ),
    };
  }

  async blocked(userId: number) {
    const rows = await this.prisma.block.findMany({
      where: { blockerId: userId },
    });
    return this.access.listViews(
      userId,
      rows.map((r) => r.blockedId),
    );
  }

  async block(userId: number, targetId: number) {
    if (userId === targetId) {
      throw new BadRequestException('You cannot block yourself');
    }
    const target = await this.prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true },
    });
    if (!target) throw new BadRequestException('User not found');
    await this.prisma.$transaction([
      this.prisma.block.upsert({
        where: {
          blockerId_blockedId: { blockerId: userId, blockedId: targetId },
        },
        create: { blockerId: userId, blockedId: targetId },
        update: {},
      }),
      this.prisma.friendRequest.deleteMany({
        where: {
          OR: [
            { senderId: userId, receiverId: targetId },
            { senderId: targetId, receiverId: userId },
          ],
        },
      }),
      this.prisma.contactPreference.deleteMany({
        where: {
          OR: [
            { ownerId: userId, contactId: targetId },
            { ownerId: targetId, contactId: userId },
          ],
        },
      }),
    ]);
    this.friends.contactsChanged(userId, targetId);
    return { blocked: true };
  }

  async unblock(userId: number, targetId: number) {
    await this.prisma.block.deleteMany({
      where: { blockerId: userId, blockedId: targetId },
    });
    return { blocked: false };
  }

  async setPreference(
    userId: number,
    contactId: number,
    dto: ContactPreferenceDto,
  ) {
    if (!(await this.access.areContacts(userId, contactId))) {
      throw new BadRequestException('Not in your contacts');
    }
    // With an empty body this endpoint simply pins.
    const data =
      dto.pinned === undefined && dto.favorite === undefined
        ? { pinned: true }
        : { pinned: dto.pinned, favorite: dto.favorite };
    return this.prisma.contactPreference.upsert({
      where: { ownerId_contactId: { ownerId: userId, contactId } },
      create: { ownerId: userId, contactId, ...data },
      update: data,
    });
  }
}
