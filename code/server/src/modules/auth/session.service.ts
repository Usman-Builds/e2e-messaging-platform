import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';

/** The client erases what it stores when it is refused with this. */
export const DEVICE_REMOVED = 'DEVICE_REMOVED';

/** Each access token is tied to a revocable session row. */
@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly realtime: RealtimeService,
  ) {}

  async issue(user: { id: number; email: string }, userAgent?: string) {
    const sid = randomUUID();
    const token = this.jwt.sign({ sub: user.id, email: user.email, sid });
    const { exp } = this.jwt.decode<{ exp: number }>(token);
    await this.prisma.session.create({
      data: {
        id: sid,
        userId: user.id,
        userAgent: userAgent?.slice(0, 200),
        expiresAt: new Date(exp * 1000),
      },
    });
    return token;
  }

  async validate(payload: {
    sub?: number;
    email?: string;
    sid?: string;
  }): Promise<AuthUser | null> {
    if (!payload.sid || !payload.sub) return null;
    const session = await this.prisma.session.findUnique({
      where: { id: payload.sid },
      include: { device: true },
    });
    if (!session || session.userId !== payload.sub) return null;
    if (session.revokedAt) {
      if (session.device?.erase) {
        throw new UnauthorizedException(DEVICE_REMOVED);
      }
      return null;
    }
    return {
      id: payload.sub,
      email: payload.email!,
      sid: payload.sid,
      device: session.device ?? undefined,
    };
  }

  /** For sockets, which live on after the device row has changed. */
  async fromToken(token: string): Promise<AuthUser | null> {
    try {
      const user = await this.validate(this.jwt.verify(token));
      return user && { id: user.id, email: user.email, sid: user.sid };
    } catch {
      return null;
    }
  }

  async revoke(sid: string) {
    await this.prisma.session.updateMany({
      where: { id: sid, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    this.realtime.disconnectSession(sid);
  }

  async revokeOthers(userId: number, keepSid: string) {
    const others = await this.prisma.session.findMany({
      where: { userId, revokedAt: null, id: { not: keepSid } },
      select: { id: true },
    });
    for (const { id } of others) await this.revoke(id);
  }
}
