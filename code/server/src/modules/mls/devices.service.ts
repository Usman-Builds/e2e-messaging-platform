import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { SessionService } from '../auth/session.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';
import { KeyLogService } from './key-log.service';
import { IdentityDto, KeyPackagesDto, RegisterDeviceDto } from './dto';

const MAX_DEVICES = 10;
const MAX_KEY_PACKAGES = 100;

/** Account identities, devices and their one-time prekeys. */
@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly realtime: RealtimeService,
    private readonly notifications: NotificationsService,
    private readonly keyLog: KeyLogService,
  ) {}

  identity(userId: number) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { identityKey: true, identityBackup: true },
    });
  }

  /**
   * Publishes the account key. Replacing it is a reset: every earlier device is
   * revoked, and contacts will be warned that the key changed.
   */
  async saveIdentity(user: AuthUser, dto: IdentityDto) {
    const current = await this.identity(user.id);
    const replaced =
      !!current.identityKey && current.identityKey !== dto.identityKey;
    if (replaced) {
      const devices = await this.prisma.device.findMany({
        where: { userId: user.id, revokedAt: null },
        select: { id: true },
      });
      for (const { id } of devices) await this.drop(id, user.sid);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          identityKey: dto.identityKey,
          identityBackup: dto.backup,
          storyKey: dto.storyKey,
          storyKeySignature: dto.storyKeySignature,
        },
      });
      // a key is published before anyone can be offered it
      if (current.identityKey !== dto.identityKey) {
        await this.keyLog.append(tx, user.id, dto.identityKey);
      }
    });
    // status keys sent to the old account key can no longer be opened
    if (replaced) {
      await this.prisma.statusKey.deleteMany({ where: { userId: user.id } });
    }
    if (replaced) await this.announce(user.id);
    return { identityKey: dto.identityKey, replaced };
  }

  /** Registers a device and ties the current session to it. */
  async register(user: AuthUser, dto: RegisterDeviceDto) {
    const { identityKey } = await this.identity(user.id);
    if (!identityKey) {
      throw new BadRequestException('Publish your account key first');
    }
    const existing = await this.prisma.device.findUnique({
      where: { id: dto.id },
    });
    if (existing) {
      if (
        existing.userId !== user.id ||
        existing.signatureKey !== dto.signatureKey
      ) {
        throw new ConflictException('That device id is taken');
      }
      if (existing.revokedAt) {
        throw new ForbiddenException('This device was removed');
      }
    } else {
      const count = await this.prisma.device.count({
        where: { userId: user.id, revokedAt: null },
      });
      if (count >= MAX_DEVICES) {
        throw new BadRequestException(
          `Remove a device first: ${MAX_DEVICES} is the limit`,
        );
      }
      await this.prisma.device.create({
        data: { ...dto, userId: user.id },
      });
    }
    await this.prisma.session.update({
      where: { id: user.sid },
      data: { deviceId: dto.id },
    });
    if (!existing) {
      // every device of the account hears of a new one, except the first
      const others = await this.prisma.device.count({
        where: { userId: user.id, revokedAt: null, id: { not: dto.id } },
      });
      if (others) {
        await this.notifications.notify(user.id, 'DEVICE', { name: dto.name });
      }
      await this.announce(user.id);
    }
    return { id: dto.id };
  }

  /** The device behind this request. Revoked devices have none. */
  async require(user: AuthUser) {
    const device =
      user.device ??
      (
        await this.prisma.session.findUnique({
          where: { id: user.sid },
          include: { device: true },
        })
      )?.device;
    if (!device || device.revokedAt || device.userId !== user.id) {
      throw new ForbiddenException('Register this device first');
    }
    return device;
  }

  async list(user: AuthUser) {
    const [session, devices] = await Promise.all([
      this.prisma.session.findUnique({ where: { id: user.sid } }),
      this.prisma.device.findMany({
        where: { userId: user.id, revokedAt: null },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    return devices.map((d) => ({
      id: d.id,
      name: d.name,
      createdAt: d.createdAt,
      lastSeenAt: d.lastSeenAt,
      current: d.id === session?.deviceId,
    }));
  }

  /** Signs a device out and has the other members rotate it out of every chat. */
  async revoke(user: AuthUser, deviceId: string) {
    const device = await this.prisma.device.findUnique({
      where: { id: deviceId },
    });
    if (!device || device.userId !== user.id || device.revokedAt) {
      throw new NotFoundException('Device not found');
    }
    // asks the device, if it is connected, to erase itself before it is cut off
    this.realtime.emitToUser(user.id, 'device:revoked', { deviceId });
    // and again whenever it next calls, in case it was not connected
    await this.prisma.device.update({
      where: { id: deviceId },
      data: { erase: true },
    });
    await this.drop(deviceId);
    await this.announce(user.id);
    return { revoked: true };
  }

  private async drop(deviceId: string, keepSession?: string) {
    const sessions = await this.prisma.session.findMany({
      where: { deviceId, revokedAt: null, id: { not: keepSession } },
      select: { id: true },
    });
    await this.prisma.$transaction([
      this.prisma.device.update({
        where: { id: deviceId },
        data: { revokedAt: new Date() },
      }),
      this.prisma.keyPackage.deleteMany({ where: { deviceId } }),
      this.prisma.delivery.deleteMany({ where: { recipientId: deviceId } }),
    ]);
    for (const { id } of sessions) await this.sessions.revoke(id);
  }

  /** Tells everyone sharing a chat with this user that its devices changed. */
  private async announce(userId: number) {
    const chats = await this.prisma.participant.findMany({
      where: { userId },
      select: {
        conversationId: true,
        conversation: { select: { participants: true } },
      },
    });
    for (const chat of chats) {
      this.realtime.emitToUsers(
        chat.conversation.participants.map((p) => p.userId),
        'mls:update',
        { chatId: chat.conversationId },
      );
    }
  }

  async publishKeyPackages(user: AuthUser, dto: KeyPackagesDto) {
    const device = await this.require(user);
    const stored = await this.prisma.keyPackage.count({
      where: { deviceId: device.id, lastResort: false },
    });
    if (stored + dto.packages.length > MAX_KEY_PACKAGES) {
      throw new BadRequestException('Too many key packages');
    }
    // until its first prekeys a device could not be added to anything
    const first =
      !stored &&
      !(await this.prisma.keyPackage.count({ where: { deviceId: device.id } }));
    await this.prisma.$transaction([
      ...(dto.lastResort
        ? [
            this.prisma.keyPackage.deleteMany({
              where: { deviceId: device.id, lastResort: true },
            }),
            this.prisma.keyPackage.create({
              data: {
                deviceId: device.id,
                data: dto.lastResort,
                lastResort: true,
              },
            }),
          ]
        : []),
      this.prisma.keyPackage.createMany({
        data: dto.packages.map((data) => ({ deviceId: device.id, data })),
      }),
    ]);
    if (first) await this.announce(user.id);
    return this.countKeyPackages(user);
  }

  async countKeyPackages(user: AuthUser) {
    const device = await this.require(user);
    const rows = await this.prisma.keyPackage.findMany({
      where: { deviceId: device.id },
      select: { lastResort: true },
    });
    return {
      available: rows.filter((r) => !r.lastResort).length,
      lastResort: rows.some((r) => r.lastResort),
    };
  }

  /** Hands out one prekey; each one-time prekey goes to a single caller. */
  async takeKeyPackage(deviceId: string): Promise<string | undefined> {
    for (;;) {
      const next = await this.prisma.keyPackage.findFirst({
        where: { deviceId },
        orderBy: [{ lastResort: 'asc' }, { id: 'asc' }],
      });
      if (!next) return undefined;
      if (next.lastResort) return next.data;
      const { count } = await this.prisma.keyPackage.deleteMany({
        where: { id: next.id },
      });
      if (count) return next.data;
    }
  }
}
