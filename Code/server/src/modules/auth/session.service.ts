import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';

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
    });
    if (!session || session.revokedAt || session.userId !== payload.sub) {
      return null;
    }
    return { id: payload.sub, email: payload.email!, sid: payload.sid };
  }

  async fromToken(token: string) {
    try {
      return await this.validate(this.jwt.verify(token));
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
