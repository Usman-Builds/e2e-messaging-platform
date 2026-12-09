import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import {
  assertAcceptable,
  BCRYPT_COST,
  spendTime,
} from '../../common/utils/password';
import { PrismaService } from '../../prisma/prisma.service';
import { AttemptsService } from './attempts.service';
import { MailService } from './mail.service';
import { RegisterDto } from './dto/register.dto';
import { SessionService } from './session.service';
import { TwoFactorService } from './two-factor.service';

export interface GoogleProfile {
  email: string;
  name: string;
  avatar?: string;
  googleId: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly sessions: SessionService,
    private readonly twoFactor: TwoFactorService,
    private readonly attempts: AttemptsService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Whether a new account must prove it can read its email first. It follows
   * the mail setup: without SMTP there is nothing to send the link with.
   */
  private get verifying() {
    return this.mail.enabled && this.config.get('EMAIL_VERIFICATION') !== 'off';
  }

  private async sendVerification(user: { id: number; email: string }) {
    const token = this.jwt.sign(
      { sub: user.id, email: user.email, purpose: 'verify-email' },
      { expiresIn: '24h' },
    );
    const site = this.config.getOrThrow<string>('FRONTEND_URL');
    await this.mail.send(
      user.email,
      'Confirm your email for Privy',
      `Open this link to confirm your email address. It works for 24 hours.\n\n${site}/verify-email#token=${token}\n\nIf you did not sign up, ignore this message.`,
    );
  }

  /**
   * Removes accounts that asked for confirmation and never completed it, so an
   * address cannot be held by someone who does not own it. Accounts made while
   * mail was off are not touched.
   */
  async purgeUnconfirmed(olderThanMs = 24 * 60 * 60 * 1000) {
    if (!this.verifying) return;
    await this.prisma.user.deleteMany({
      where: {
        emailVerifiedAt: null,
        verificationSentAt: { lt: new Date(Date.now() - olderThanMs) },
        provider: 'LOCAL',
      },
    });
  }

  async verifyEmail(token: string) {
    let payload: { sub?: number; email?: string; purpose?: string };
    try {
      payload = this.jwt.verify(token);
    } catch {
      throw new BadRequestException(
        'This link has expired. Ask for a new one.',
      );
    }
    if (payload.purpose !== 'verify-email' || !payload.sub) {
      throw new BadRequestException('This link is not valid');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    // a link for an address the account no longer has proves nothing
    if (!user || user.email !== payload.email) {
      throw new BadRequestException('This link is not valid');
    }
    if (!user.emailVerifiedAt) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: new Date() },
      });
    }
    return { verified: true };
  }

  /** Answers the same whether or not the address has an account. */
  async resendVerification(email: string) {
    if (this.verifying) {
      const user = await this.findByEmail(email);
      // not waited for: the time taken would show whether the address exists
      if (user && !user.emailVerifiedAt) void this.sendVerification(user);
    }
    return { sent: true };
  }

  private findByEmail(email: string) {
    return this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
  }

  async register(dto: RegisterDto, userAgent?: string) {
    const email = dto.email.toLowerCase();
    assertAcceptable(dto.password, { email, name: dto.name });
    if (!this.verifying && (await this.findByEmail(email))) {
      throw new BadRequestException('Email already registered');
    }
    // hashed whether or not the address is taken, so the time says nothing
    const password = await bcrypt.hash(dto.password, BCRYPT_COST);
    if (this.verifying) {
      // the answer is the same for a new address and one that has an account
      const existing = await this.findByEmail(email);
      if (existing) {
        void this.mail.send(
          existing.email,
          'Someone tried to sign up with your email',
          'Someone used this address to sign up for Privy, which already has an account for it. If it was you, sign in instead. If not, ignore this message.',
        );
      } else {
        const created = await this.prisma.user.create({
          data: {
            email,
            name: dto.name,
            provider: 'LOCAL',
            password,
            verificationSentAt: new Date(),
          },
        });
        void this.sendVerification(created);
      }
      return { verificationRequired: true as const };
    }
    const user = await this.prisma.user.create({
      data: { email, name: dto.name, provider: 'LOCAL', password },
    });
    return this.signIn(user, userAgent);
  }

  async login(email: string, password: string, userAgent?: string) {
    const user = await this.findByEmail(email);
    if (user) await this.attempts.assertOpen(user.id);
    if (!user?.password) {
      // an unknown email takes as long as a wrong password
      await spendTime(password);
      throw new UnauthorizedException('Invalid credentials');
    }
    if (!(await bcrypt.compare(password, user.password))) {
      await this.attempts.failed(user.id);
      throw new UnauthorizedException('Invalid credentials');
    }
    if (this.verifying && !user.emailVerifiedAt) {
      throw new ForbiddenException(
        'Confirm your email address first. Use the link we sent you.',
      );
    }
    if (bcrypt.getRounds(user.password) < BCRYPT_COST) {
      // hashes made at a lower cost are upgraded now that the password is known
      await this.prisma.user.update({
        where: { id: user.id },
        data: { password: await bcrypt.hash(password, BCRYPT_COST) },
      });
    }
    return this.completeFirstFactor(user, userAgent);
  }

  async googleLogin(profile: GoogleProfile, userAgent?: string) {
    const email = profile.email.toLowerCase();
    let user =
      (await this.prisma.user.findUnique({
        where: { googleId: profile.googleId },
      })) ?? (await this.findByEmail(email));
    if (!user) {
      user = await this.prisma.user.create({
        data: {
          email,
          name: profile.name,
          avatar: profile.avatar,
          googleId: profile.googleId,
          provider: 'GOOGLE',
          // Google has checked the address
          emailVerifiedAt: new Date(),
        },
      });
    } else if (!user.googleId) {
      // Registration does not verify email ownership but Google does, so any
      // password set before this first Google sign-in is discarded.
      // Registration does not prove who owns an email, so a device registered
      // before this point may belong to someone else: none is kept.
      const [updated] = await this.prisma.$transaction([
        this.prisma.user.update({
          where: { id: user.id },
          data: {
            googleId: profile.googleId,
            password: null,
            emailVerifiedAt: new Date(),
          },
        }),
        this.prisma.keyPackage.deleteMany({
          where: { device: { userId: user.id } },
        }),
        this.prisma.delivery.deleteMany({
          where: { recipient: { userId: user.id } },
        }),
        this.prisma.device.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);
      user = updated;
      await this.sessions.revokeOthers(user.id, '');
    }
    return this.completeFirstFactor(user, userAgent);
  }

  async verifySecondFactor(
    challengeToken: string,
    code: string,
    userAgent?: string,
  ) {
    let payload: { uid?: number; purpose?: string };
    try {
      payload = this.jwt.verify(challengeToken);
    } catch {
      throw new UnauthorizedException('Sign-in expired, start again');
    }
    if (payload.purpose !== '2fa' || !payload.uid) {
      throw new UnauthorizedException('Invalid challenge');
    }
    await this.twoFactor.assertCode(payload.uid, code);
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: payload.uid },
    });
    await this.attempts.succeeded(user.id);
    return this.signIn(user, userAgent);
  }

  private async completeFirstFactor(user: User, userAgent?: string) {
    if (!user.twoFactorEnabled) {
      await this.attempts.succeeded(user.id);
      return this.signIn(user, userAgent);
    }
    return {
      twoFactorRequired: true as const,
      challengeToken: this.jwt.sign(
        { uid: user.id, purpose: '2fa' },
        { expiresIn: 300 },
      ),
    };
  }

  private async signIn(user: User, userAgent?: string) {
    return {
      accessToken: await this.sessions.issue(user, userAgent),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatar: user.avatar,
        provider: user.provider,
        isUsername: user.isUsername,
      },
    };
  }
}
