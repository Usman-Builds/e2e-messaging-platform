import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { MembershipService } from '../chats/membership.service';
import { RealtimeService } from '../realtime/realtime.service';
import { ConfirmKeyDto, IdentityKeyDto, PublishKeyDto } from './dto';

/**
 * Stores public keys and wrapped chat keys. The server never holds anything
 * that can unwrap them.
 */
@Injectable()
export class KeysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly membership: MembershipService,
    private readonly realtime: RealtimeService,
  ) {}

  async mine(userId: number) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        publicKey: true,
        encryptedPrivateKey: true,
        privateKeyIv: true,
        privateKeySalt: true,
      },
    });
  }

  async saveIdentity(userId: number, dto: IdentityKeyDto) {
    const current = await this.mine(userId);
    const replaced = !!current.publicKey && current.publicKey !== dto.publicKey;
    await this.prisma.user.update({ where: { id: userId }, data: dto });
    if (replaced) await this.invalidate(userId);
    return { publicKey: dto.publicKey, replaced };
  }

  /** A new identity cannot open old wrapped keys, so every chat must rekey. */
  private async invalidate(userId: number) {
    const chats = await this.prisma.participant.findMany({
      where: { userId },
      select: { conversationId: true },
    });
    const ids = chats.map((c) => c.conversationId);
    await this.prisma.$transaction([
      this.prisma.conversationKey.deleteMany({ where: { userId } }),
      this.prisma.statusKey.deleteMany({ where: { userId } }),
      this.prisma.conversation.updateMany({
        where: { id: { in: ids }, currentKeyVersion: { gt: 0 } },
        data: { needsRekey: true },
      }),
    ]);
    for (const chatId of ids) {
      this.realtime.emitToUsers(
        await this.membership.memberIds(chatId),
        'key:update',
        { chatId },
      );
    }
  }

  async publicKey(viewerId: number, userId: number) {
    const related =
      viewerId === userId ||
      (await this.access.areContacts(viewerId, userId)) ||
      (await this.prisma.conversation.count({
        where: {
          AND: [
            { participants: { some: { userId: viewerId } } },
            { participants: { some: { userId } } },
          ],
        },
      })) > 0;
    if (!related) throw new NotFoundException('User not found');
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, publicKey: true },
    });
  }

  async chatKeys(userId: number, chatId: number) {
    const mine = await this.membership.require(userId, chatId);
    const [keys, members] = await Promise.all([
      this.prisma.conversationKey.findMany({
        where: { conversationId: chatId, userId },
        orderBy: { version: 'asc' },
      }),
      this.prisma.participant.findMany({
        where: { conversationId: chatId },
        select: { userId: true, user: { select: { publicKey: true } } },
      }),
    ]);
    return {
      conversationId: chatId,
      currentVersion: mine.conversation.currentKeyVersion,
      needsRekey: mine.conversation.needsRekey,
      keys,
      members: members.map((m) => ({
        userId: m.userId,
        publicKey: m.user.publicKey,
      })),
    };
  }

  /** Publishes the next chat key, wrapped once for every current member. */
  async publish(userId: number, dto: PublishKeyDto, rotation: boolean) {
    const mine = await this.membership.require(userId, dto.conversationId);
    await this.membership.assertCanPost(mine);
    if (rotation !== mine.conversation.currentKeyVersion > 0) {
      throw new ConflictException(
        rotation ? 'No key to rotate yet' : 'A key already exists',
      );
    }
    const me = await this.mine(userId);
    if (!me.publicKey) {
      throw new ForbiddenException('Set up your encryption keys first');
    }

    await this.prisma.$transaction(async (tx) => {
      // the version check makes concurrent publishers lose cleanly
      const { count } = await tx.conversation.updateMany({
        where: {
          id: dto.conversationId,
          currentKeyVersion: dto.version - 1,
        },
        data: { currentKeyVersion: dto.version, needsRekey: false },
      });
      if (!count) throw new ConflictException('The chat key has changed');
      const members = await tx.participant.findMany({
        where: { conversationId: dto.conversationId },
        select: { userId: true, user: { select: { publicKey: true } } },
      });
      const given = new Set(dto.keys.map((k) => k.userId));
      const keyed = members.filter((m) => m.user.publicKey);
      if (
        given.size !== dto.keys.length ||
        given.size !== keyed.length ||
        !keyed.every((m) => given.has(m.userId))
      ) {
        throw new BadRequestException(
          'Provide exactly one key for every member who has encryption set up',
        );
      }
      // a one-to-one chat is useless unless both sides can read it
      if (
        mine.conversation.type === 'DIRECT' &&
        keyed.length !== members.length
      ) {
        throw new BadRequestException(
          'Your contact has not set up encryption yet',
        );
      }
      await tx.conversationKey.createMany({
        data: dto.keys.map((k) => ({
          conversationId: dto.conversationId,
          version: dto.version,
          userId: k.userId,
          wrappedKey: k.wrappedKey,
          iv: k.iv,
          wrappedById: userId,
          wrapperPublicKey: me.publicKey!,
          confirmedAt: k.userId === userId ? new Date() : null,
        })),
      });
    });
    this.realtime.emitToUsers(
      await this.membership.memberIds(dto.conversationId),
      'key:update',
      { chatId: dto.conversationId, version: dto.version },
    );
    return { conversationId: dto.conversationId, version: dto.version };
  }

  /** A member confirms they could unwrap a key. */
  async confirm(userId: number, dto: ConfirmKeyDto) {
    await this.membership.require(userId, dto.conversationId);
    const { count } = await this.prisma.conversationKey.updateMany({
      where: {
        userId,
        conversationId: dto.conversationId,
        version: dto.version,
      },
      data: { confirmedAt: new Date() },
    });
    if (!count) throw new NotFoundException('Key not found');
    return { confirmed: true };
  }
}
