import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { isSealed, open, seal } from '../../common/utils/secret-box';
import { PrismaService } from '../../prisma/prisma.service';
import { AttemptsService } from './attempts.service';
import { generateSecret, verifyTotp } from './totp';

const hash = (code: string) => createHash('sha256').update(code).digest('hex');

@Injectable()
export class TwoFactorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attempts: AttemptsService,
  ) {}

  private find(userId: number) {
    return this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
  }

  async setup(userId: number) {
    const user = await this.find(userId);
    if (user.twoFactorEnabled) {
      throw new BadRequestException('Two-factor authentication is already on');
    }
    const secret = generateSecret();
    await this.prisma.user.update({
      where: { id: userId },
      data: { twoFactorSecret: seal(secret) },
    });
    const label = encodeURIComponent(user.email);
    return {
      secret,
      otpauthUrl: `otpauth://totp/Privy:${label}?secret=${secret}&issuer=Privy`,
    };
  }

  async enable(userId: number, code: string) {
    const user = await this.find(userId);
    if (user.twoFactorEnabled || !user.twoFactorSecret) {
      throw new BadRequestException('Start two-factor setup first');
    }
    const step = verifyTotp(open(user.twoFactorSecret), code);
    if (step === null) throw new BadRequestException('Invalid code');
    const backupCodes = Array.from({ length: 8 }, () =>
      randomBytes(5).toString('hex'),
    );
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: true,
        twoFactorLastStep: step,
        twoFactorBackupCodes: backupCodes.map(hash),
      },
    });
    return { backupCodes };
  }

  async disable(userId: number, code: string) {
    await this.assertCode(userId, code);
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorBackupCodes: [],
        twoFactorLastStep: null,
      },
    });
    return { enabled: false };
  }

  /** Accepts a TOTP code (once per time step) or an unused backup code. */
  async assertCode(userId: number, code: string) {
    const user = await this.find(userId);
    if (!user.twoFactorEnabled || !user.twoFactorSecret) {
      throw new BadRequestException('Two-factor authentication is off');
    }
    await this.attempts.assertOpen(userId);
    const secret = open(user.twoFactorSecret);
    const step = verifyTotp(secret, code);
    if (step !== null) {
      const { count } = await this.prisma.user.updateMany({
        where: {
          id: userId,
          OR: [
            { twoFactorLastStep: null },
            { twoFactorLastStep: { lt: step } },
          ],
        },
        data: { twoFactorLastStep: step },
      });
      if (count) {
        // secrets stored before sealing existed are sealed on first use
        if (!isSealed(user.twoFactorSecret)) {
          await this.prisma.user.update({
            where: { id: userId },
            data: { twoFactorSecret: seal(secret) },
          });
        }
        return;
      }
    }
    const hashed = hash(code);
    if (user.twoFactorBackupCodes.includes(hashed)) {
      await this.prisma.user.update({
        where: { id: userId },
        data: {
          twoFactorBackupCodes: user.twoFactorBackupCodes.filter(
            (c) => c !== hashed,
          ),
        },
      });
      return;
    }
    await this.attempts.failed(userId);
    throw new UnauthorizedException('Invalid code');
  }
}
