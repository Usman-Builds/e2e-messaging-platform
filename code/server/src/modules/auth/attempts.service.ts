import { HttpException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/** Failures allowed before the account stops accepting sign-in attempts. */
export const MAX_FAILURES = 10;
export const LOCK_MINUTES = 15;

/**
 * Counts failed passwords and second-factor codes per account, in the database,
 * so the limit holds across restarts and instances and for attackers who change
 * address. The cost is that someone who knows an email can lock its owner out
 * for a quarter of an hour at a time; that is the lesser harm.
 */
@Injectable()
export class AttemptsService {
  constructor(private readonly prisma: PrismaService) {}

  async assertOpen(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { lockedUntil: true },
    });
    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpException(
        'Too many failed attempts. Try again in a few minutes.',
        429,
      );
    }
  }

  async failed(userId: number) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { failedAttempts: { increment: 1 } },
      select: { failedAttempts: true },
    });
    if (user.failedAttempts >= MAX_FAILURES) {
      await this.prisma.user.update({
        where: { id: userId },
        data: {
          failedAttempts: 0,
          lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000),
        },
      });
    }
  }

  async succeeded(userId: number) {
    await this.prisma.user.updateMany({
      where: {
        id: userId,
        OR: [{ failedAttempts: { gt: 0 } }, { lockedUntil: { not: null } }],
      },
      data: { failedAttempts: 0, lockedUntil: null },
    });
  }
}
