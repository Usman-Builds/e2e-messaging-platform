import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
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
  ) {}

  private findByEmail(email: string) {
    return this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
  }

  async register(dto: RegisterDto, userAgent?: string) {
    const email = dto.email.toLowerCase();
    if (await this.findByEmail(email)) {
      throw new BadRequestException('Email already registered');
    }
    const user = await this.prisma.user.create({
      data: {
        email,
        name: dto.name,
        provider: 'LOCAL',
        password: await bcrypt.hash(dto.password, 10),
      },
    });
    return this.signIn(user, userAgent);
  }

  async login(email: string, password: string, userAgent?: string) {
    const user = await this.findByEmail(email);
    if (!user?.password || !(await bcrypt.compare(password, user.password))) {
      throw new UnauthorizedException('Invalid credentials');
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
        },
      });
    } else if (!user.googleId) {
      // Registration does not verify email ownership but Google does, so any
      // password set before this first Google sign-in is discarded.
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { googleId: profile.googleId, password: null },
      });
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
    return this.signIn(user, userAgent);
  }

  private async completeFirstFactor(user: User, userAgent?: string) {
    if (!user.twoFactorEnabled) return this.signIn(user, userAgent);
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
