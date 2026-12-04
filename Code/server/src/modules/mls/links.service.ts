import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { DevicesService } from './devices.service';
import { LinkRequestDto } from './dto';

const LIFETIME_MS = 10 * 60 * 1000;

/**
 * A mailbox between a new device and one the user already trusts. Both sides
 * authenticate each other with a secret shown on the new device's screen, which
 * never reaches the server; everything stored here is opaque to it.
 */
@Injectable()
export class LinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly devices: DevicesService,
  ) {}

  /** A session has one outstanding request: asking again replaces it. */
  async request(user: AuthUser, dto: LinkRequestDto) {
    await this.prisma.deviceLink.deleteMany({ where: { sessionId: user.sid } });
    const { id, expiresAt } = await this.prisma.deviceLink.create({
      data: {
        ...dto,
        userId: user.id,
        sessionId: user.sid,
        expiresAt: new Date(Date.now() + LIFETIME_MS),
      },
    });
    return { id, expiresAt };
  }

  /** Unanswered requests, for a registered device to approve. */
  async pending(user: AuthUser) {
    await this.devices.require(user);
    return this.prisma.deviceLink.findMany({
      where: { userId: user.id, bundle: null, expiresAt: { gt: new Date() } },
      select: { id: true, publicKey: true, proof: true },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
  }

  async answer(user: AuthUser, id: string, bundle: string) {
    await this.devices.require(user);
    const { count } = await this.prisma.deviceLink.updateMany({
      where: {
        id,
        userId: user.id,
        bundle: null,
        expiresAt: { gt: new Date() },
      },
      data: { bundle },
    });
    if (!count) throw new NotFoundException('That request has expired');
    return { answered: true };
  }

  /** Only the session that asked gets the answer, and only once. */
  async collect(user: AuthUser, id: string) {
    const link = await this.prisma.deviceLink.findFirst({
      where: { id, sessionId: user.sid, expiresAt: { gt: new Date() } },
    });
    if (!link) throw new NotFoundException('That request has expired');
    if (link.bundle) {
      await this.prisma.deviceLink.deleteMany({ where: { id } });
    }
    return { bundle: link.bundle };
  }

  async cancel(user: AuthUser, id: string) {
    await this.prisma.deviceLink.deleteMany({
      where: { id, sessionId: user.sid },
    });
    return { cancelled: true };
  }
}
