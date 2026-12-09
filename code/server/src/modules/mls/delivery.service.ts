import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Device, Prisma } from '@prisma/client';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { MembershipService } from '../chats/membership.service';
import { MediaService } from '../media/media.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';
import { DevicesService } from './devices.service';
import { AckDto, CommitDto, MlsMessageDto } from './dto';

const PAGE = 200;
export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const sameDevice = (a: { deviceId: string }) => (b: { deviceId: string }) =>
  a.deviceId === b.deviceId;

/**
 * Orders MLS commits and queues ciphertext per device. At most one commit is
 * accepted per epoch, and every write to a chat's queue first locks the chat
 * row, so ids within a chat appear in the order they were issued.
 */
@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly membership: MembershipService,
    private readonly devices: DevicesService,
    private readonly media: MediaService,
    private readonly realtime: RealtimeService,
    private readonly notifications: NotificationsService,
  ) {}

  /** What the group holds, and which devices should be added or removed. */
  async state(user: AuthUser, chatId: number) {
    const device = await this.devices.require(user);
    const mine = await this.membership.require(user.id, chatId);
    const { members, missing, stale } = await this.roster(this.prisma, chatId);
    const own = members.find((m) => m.deviceId === device.id);
    return {
      chatId,
      epoch: mine.conversation.mlsEpoch,
      // a group nobody can use any more may be started again
      exists: members.some(
        (m) => !stale.some((s) => s.deviceId === m.deviceId),
      ),
      joined: !!own && !own.resync,
      members: members.map(({ deviceId, userId }) => ({ deviceId, userId })),
      missing,
      stale,
    };
  }

  private async roster(db: Prisma.TransactionClient, chatId: number) {
    const [participants, group] = await Promise.all([
      db.participant.findMany({
        where: { conversationId: chatId },
        select: {
          userId: true,
          muted: true,
          user: {
            select: {
              devices: { where: { revokedAt: null }, select: { id: true } },
            },
          },
        },
      }),
      db.groupDevice.findMany({
        where: { conversationId: chatId },
        include: { device: true },
      }),
    ]);
    const present = new Set(participants.map((p) => p.userId));
    const members = group.map((g) => ({
      deviceId: g.deviceId,
      userId: g.device.userId,
      resync: g.resync,
      gone: !!g.device.revokedAt || !present.has(g.device.userId),
    }));
    const current = new Set(
      members.filter((m) => !m.resync).map((m) => m.deviceId),
    );
    return {
      participants,
      members,
      stale: members
        .filter((m) => m.gone || m.resync)
        .map(({ deviceId, userId }) => ({ deviceId, userId })),
      missing: participants.flatMap((p) =>
        p.user.devices
          .filter((d) => !current.has(d.id))
          .map((d) => ({ deviceId: d.id, userId: p.userId })),
      ),
    };
  }

  /** Takes a prekey for each device that is about to be added. */
  async claim(user: AuthUser, chatId: number, deviceIds: string[]) {
    await this.devices.require(user);
    const mine = await this.membership.require(user.id, chatId);
    await this.membership.assertCanPost(mine);
    const { missing } = await this.roster(this.prisma, chatId);
    const claimed: { deviceId: string; userId: number; keyPackage: string }[] =
      [];
    for (const id of deviceIds) {
      const target = missing.find((m) => m.deviceId === id);
      // someone else may have added it meanwhile; only missing devices get one
      if (!target) continue;
      const keyPackage = await this.devices.takeKeyPackage(id);
      // a device that has not published prekeys yet is added later
      if (keyPackage) claimed.push({ ...target, keyPackage });
    }
    return claimed;
  }

  async commit(user: AuthUser, chatId: number, dto: CommitDto) {
    const device = await this.devices.require(user);
    const mine = await this.membership.require(user.id, chatId);
    await this.membership.assertCanPost(mine);
    if (dto.added.length && !dto.welcome) {
      throw new BadRequestException('New devices need a welcome');
    }
    const epoch = await this.prisma.$transaction((tx) =>
      this.apply(tx, device, chatId, dto),
    );
    this.notify(await this.membership.memberIds(chatId), chatId);
    return { epoch };
  }

  private async apply(
    tx: Prisma.TransactionClient,
    device: Device,
    chatId: number,
    dto: CommitDto,
  ) {
    const before = await tx.conversation.findUniqueOrThrow({
      where: { id: chatId },
    });
    const roster = await this.roster(tx, chatId);
    const usable = roster.members.some(
      (m) => !roster.stale.some((s) => s.deviceId === m.deviceId),
    );
    const fresh = dto.epoch === 0 && !usable;
    if (!fresh && dto.epoch !== before.mlsEpoch) {
      throw new ConflictException('The group has moved on');
    }
    const next = fresh ? 1 : dto.epoch + 1;
    // the version check makes concurrent committers lose cleanly
    const { count } = await tx.conversation.updateMany({
      where: { id: chatId, mlsEpoch: before.mlsEpoch },
      data: { mlsEpoch: next },
    });
    if (!count) throw new ConflictException('The group has moved on');

    if (fresh) {
      await tx.groupDevice.deleteMany({ where: { conversationId: chatId } });
      await tx.delivery.deleteMany({ where: { conversationId: chatId } });
      await tx.groupDevice.create({
        data: { conversationId: chatId, deviceId: device.id },
      });
    } else if (
      !roster.members.some((m) => m.deviceId === device.id && !m.resync)
    ) {
      throw new ForbiddenException('This device is not in the group');
    }

    for (const id of fresh ? [] : dto.removed) {
      const target = roster.members.find((m) => m.deviceId === id);
      const allowed =
        target &&
        (roster.stale.some((s) => s.deviceId === id) ||
          target.userId === device.userId);
      // members leave through the chat; a single member cannot evict another
      if (!allowed || id === device.id) {
        throw new ForbiddenException('That device cannot be removed');
      }
    }
    const missing = fresh
      ? (await this.roster(tx, chatId)).missing
      : roster.missing;
    for (const id of dto.added) {
      const back = dto.removed.includes(id);
      const stale = roster.members.find((m) => m.deviceId === id);
      if (!missing.some((m) => m.deviceId === id) || (stale && !back)) {
        throw new BadRequestException('That device cannot be added');
      }
    }

    const base = {
      conversationId: chatId,
      epoch: dto.epoch,
      senderDeviceId: device.id,
    };
    const commit = fresh
      ? undefined
      : await tx.delivery.create({
          data: { ...base, kind: 'COMMIT', data: dto.commit },
        });
    await tx.groupDevice.deleteMany({
      where: { conversationId: chatId, deviceId: { in: dto.removed } },
    });
    for (const id of dto.added) {
      await tx.groupDevice.create({
        // newcomers start after the commit that added them
        data: { conversationId: chatId, deviceId: id, cursor: commit?.id ?? 0 },
      });
      await tx.delivery.create({
        data: {
          ...base,
          epoch: next,
          kind: 'WELCOME',
          data: dto.welcome!,
          recipientId: id,
        },
      });
    }
    return next;
  }

  /** Queues an application message for every other device in the group. */
  async send(user: AuthUser, chatId: number, dto: MlsMessageDto) {
    const device = await this.devices.require(user);
    const mine = await this.membership.require(user.id, chatId);
    await this.membership.assertCanPost(mine);
    await Promise.all(
      (dto.mediaIds ?? []).map((id) => this.media.requireAccess(user.id, id)),
    );
    const lifetime = Math.min(
      RETENTION_MS,
      (dto.mediaSeconds ?? Infinity) * 1000,
    );
    const { delivery, participants } = await this.prisma.$transaction(
      async (tx) => {
        // locks the chat, and refuses messages encrypted for an older epoch
        const { count } = await tx.conversation.updateMany({
          where: { id: chatId, mlsEpoch: dto.epoch },
          data: { mlsEpoch: dto.epoch },
        });
        if (!count) throw new ConflictException('The group has moved on');
        const roster = await this.roster(tx, chatId);
        if (
          !roster.members.some((m) => m.deviceId === device.id && !m.resync)
        ) {
          throw new ForbiddenException('This device is not in the group');
        }
        // someone who left or a removed device may still hold this epoch's keys
        if (roster.stale.some((s) => !roster.missing.some(sameDevice(s)))) {
          throw new ConflictException('The group has to be updated first');
        }
        const expiresAt = new Date(Date.now() + lifetime);
        for (const mediaId of dto.mediaIds ?? []) {
          await tx.mediaGrant.upsert({
            where: {
              mediaId_conversationId: { mediaId, conversationId: chatId },
            },
            create: { mediaId, conversationId: chatId, expiresAt },
            update: { expiresAt },
          });
        }
        const created = await tx.delivery.create({
          data: {
            conversationId: chatId,
            kind: 'MESSAGE',
            epoch: dto.epoch,
            data: dto.data,
            senderDeviceId: device.id,
          },
        });
        return { delivery: created, participants: roster.participants };
      },
    );
    // only something to fetch: the group itself is as it was
    this.realtime.emitToUsers(
      participants.map((p) => p.userId),
      'mls:update',
      { chatId, kind: 'message' },
    );
    if (dto.notify) {
      const type =
        mine.conversation.type === 'GROUP' ? 'GROUP_MESSAGE' : 'MESSAGE';
      // the sender is not kept waiting while others are told
      void Promise.all(
        participants
          .filter((p) => p.userId !== user.id && !p.muted)
          .map((p) =>
            this.notifications.notify(p.userId, type, {
              chatId,
              userId: user.id,
            }),
          ),
      ).catch((err) => this.logger.warn(`Notifying failed: ${String(err)}`));
    }
    return { id: delivery.id, sentAt: delivery.createdAt };
  }

  /** The uploader withdraws a file, for a message deleted for everyone. */
  async releaseMedia(user: AuthUser, chatId: number, mediaId: string) {
    await this.membership.require(user.id, chatId);
    await this.prisma.mediaGrant.deleteMany({
      where: {
        mediaId,
        conversationId: chatId,
        media: { uploaderId: user.id },
      },
    });
    return { released: true };
  }

  /** A device that lost its group state asks to be added again. */
  async resync(user: AuthUser, chatId: number) {
    const device = await this.devices.require(user);
    await this.membership.require(user.id, chatId);
    await this.prisma.groupDevice.updateMany({
      where: { conversationId: chatId, deviceId: device.id },
      data: { resync: true },
    });
    this.notify(await this.membership.memberIds(chatId), chatId);
    return { requested: true };
  }

  private notify(userIds: number[], chatId: number) {
    this.realtime.emitToUsers(userIds, 'mls:update', { chatId });
  }

  /** Everything waiting for this device, oldest first. */
  async sync(user: AuthUser) {
    const device = await this.devices.require(user);
    // "last active" is shown to the minute, so most syncs need not write it
    if (Date.now() - device.lastSeenAt.getTime() > 60_000) {
      await this.prisma.device.update({
        where: { id: device.id },
        data: { lastSeenAt: new Date() },
      });
    }
    const groups = await this.prisma.groupDevice.findMany({
      where: {
        deviceId: device.id,
        conversation: { participants: { some: { userId: user.id } } },
      },
    });
    if (!groups.length) return { deliveries: [], more: false };
    const rows = await this.prisma.delivery.findMany({
      where: {
        OR: groups.map((g) => ({
          conversationId: g.conversationId,
          id: { gt: g.cursor },
          OR: [
            { recipientId: device.id },
            { recipientId: null, senderDeviceId: { not: device.id } },
          ],
        })),
      },
      orderBy: { id: 'asc' },
      take: PAGE + 1,
    });
    return {
      deliveries: rows.slice(0, PAGE).map((d) => ({
        id: d.id,
        chatId: d.conversationId,
        kind: d.kind,
        epoch: d.epoch,
        data: d.data,
        senderDeviceId: d.senderDeviceId,
        createdAt: d.createdAt,
      })),
      more: rows.length > PAGE,
    };
  }

  /** Confirms processing, after which ciphertext everyone has is deleted. */
  async ack(user: AuthUser, dto: AckDto) {
    const device = await this.devices.require(user);
    for (const { chatId, upTo } of dto.chats) {
      await this.prisma.groupDevice.updateMany({
        where: {
          conversationId: chatId,
          deviceId: device.id,
          cursor: { lt: upTo },
        },
        data: { cursor: upTo },
      });
      await this.prisma.delivery.deleteMany({
        where: {
          conversationId: chatId,
          recipientId: device.id,
          id: { lte: upTo },
        },
      });
      await this.purge(chatId);
    }
    return { acknowledged: true };
  }

  private purge(chatId: number) {
    return this.prisma.$executeRaw`
      DELETE FROM "Delivery" d
      WHERE d."conversationId" = ${chatId} AND d."recipientId" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "GroupDevice" g
          JOIN "Device" v ON v."id" = g."deviceId"
          WHERE g."conversationId" = d."conversationId"
            AND g."deviceId" <> d."senderDeviceId"
            AND v."revokedAt" IS NULL
            AND g."cursor" < d."id")`;
  }

  /** Devices away for longer than this have to be added again. */
  async expire(now = Date.now()) {
    await this.prisma.delivery.deleteMany({
      where: { createdAt: { lt: new Date(now - RETENTION_MS) } },
    });
    await this.prisma.deviceLink.deleteMany({
      where: { expiresAt: { lte: new Date(now) } },
    });
  }
}
