import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { assertAcceptable, BCRYPT_COST } from '../../common/utils/password';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { AttemptsService } from '../auth/attempts.service';
import { SessionService } from '../auth/session.service';
import { TwoFactorService } from '../auth/two-factor.service';
import { GroupsService } from '../chats/groups.service';
import { MediaStorage } from '../media/media.storage';
import { RealtimeService } from '../realtime/realtime.service';
import {
  ChangePasswordDto,
  type ReauthenticateDto,
} from './dto/update-user.dto';

/** How recent a sign-in must be for an account with no password or 2FA. */
const FRESH_MS = 10 * 60_000;

/** Profile pictures come from our own Cloudinary account or from Google. */
export function avatarAllowed(url: string, cloud?: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return false;
  }
  if (parsed.hostname === 'lh3.googleusercontent.com') return true;
  return (
    !!cloud &&
    parsed.hostname === 'res.cloudinary.com' &&
    parsed.pathname.startsWith(`/${cloud}/`)
  );
}

/** Everything a user may read about themselves. */
const selfSelect = {
  id: true,
  name: true,
  username: true,
  email: true,
  avatar: true,
  bio: true,
  darkMode: true,
  readReciepts: true,
  onlineStatus: true,
  groupAdd: true,
  lastSeenVisibility: true,
  avatarVisibility: true,
  notifyMessages: true,
  notifyGroups: true,
  notifyEmail: true,
  notifySms: true,
  phone: true,
  twoFactorEnabled: true,
  isUsername: true,
  provider: true,
  createdAt: true,
  password: true,
} satisfies Prisma.UserSelect;

/** Replaces the password hash with a flag before anything leaves the server. */
function present({
  password,
  ...user
}: Prisma.UserGetPayload<{ select: typeof selfSelect }>) {
  return { ...user, status: user.bio, hasPassword: !!password };
}

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly sessions: SessionService,
    private readonly groups: GroupsService,
    private readonly storage: MediaStorage,
    private readonly realtime: RealtimeService,
    private readonly attempts: AttemptsService,
    private readonly twoFactor: TwoFactorService,
    private readonly config: ConfigService,
  ) {}

  async getMe(userId: number) {
    return present(
      await this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: selfSelect,
      }),
    );
  }

  /** `data` must come from a validated DTO. */
  async update(
    userId: number,
    data: Prisma.UserUpdateInput & { status?: string },
  ) {
    const { status, ...rest } = data;
    if (
      typeof rest.avatar === 'string' &&
      !avatarAllowed(rest.avatar, this.config.get('CLOUDINARY_CLOUD_NAME'))
    ) {
      throw new BadRequestException('That picture address is not allowed');
    }
    return present(
      await this.prisma.user.update({
        where: { id: userId },
        data: { ...rest, ...(status !== undefined ? { bio: status } : {}) },
        select: selfSelect,
      }),
    );
  }

  /**
   * Proves the person at the keyboard, for actions a stolen session must not be
   * able to take: the password if there is one, the second-factor code if it is
   * on, and for an account with neither, a sign-in from the last few minutes.
   */
  private async reauthenticate(user: AuthUser, proof: ReauthenticateDto) {
    const row = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    await this.attempts.assertOpen(row.id);
    if (row.password) {
      if (
        !proof.password ||
        !(await bcrypt.compare(proof.password, row.password))
      ) {
        await this.attempts.failed(row.id);
        throw new BadRequestException('Current password is incorrect');
      }
    }
    if (row.twoFactorEnabled) {
      if (!proof.code) {
        throw new BadRequestException('Enter your two-factor code');
      }
      // a wrong code is a bad request here, not a sign-out
      await this.twoFactor.assertCode(row.id, proof.code).catch((err) => {
        throw new BadRequestException(
          err instanceof Error ? err.message : 'Invalid code',
        );
      });
    }
    if (!row.password && !row.twoFactorEnabled) {
      const session = await this.prisma.session.findUnique({
        where: { id: user.sid },
      });
      if (!session || Date.now() - session.createdAt.getTime() > FRESH_MS) {
        throw new ForbiddenException('Sign in again to do this');
      }
    }
    return row;
  }

  async changePassword(user: AuthUser, dto: ChangePasswordDto) {
    const row = await this.reauthenticate(user, {
      password: dto.currentPassword,
      code: dto.code,
    });
    assertAcceptable(dto.newPassword, { email: row.email, name: row.name });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { password: await bcrypt.hash(dto.newPassword, BCRYPT_COST) },
    });
    await this.attempts.succeeded(user.id);
    await this.sessions.revokeOthers(user.id, user.sid);
    return { message: 'Password updated' };
  }

  async onlineContacts(userId: number) {
    const ids = await this.access.contactIds(userId);
    const views = await this.access.listViews(userId, ids);
    return views.filter((v) => v.online);
  }

  async isUsernameAvailable(username: string) {
    const existing = await this.prisma.user.findUnique({
      where: {
        username: String(username ?? '')
          .trim()
          .toLowerCase(),
      },
      select: { id: true },
    });
    return { available: !existing };
  }

  async setUsername(userId: number, username: string) {
    const existing = await this.prisma.user.findUnique({
      where: { username },
      select: { id: true },
    });
    if (existing && existing.id !== userId) {
      throw new BadRequestException('Username already taken');
    }
    return this.update(userId, { username, isUsername: true });
  }

  async remove(user: AuthUser, proof: ReauthenticateDto) {
    await this.reauthenticate(user, proof);
    const userId = user.id;
    const media = await this.prisma.media.findMany({
      where: { uploaderId: userId },
      select: { id: true },
    });
    await this.groups.leaveAll(userId);
    await this.prisma.user.delete({ where: { id: userId } });
    // the account is gone either way; unreachable storage keeps only ciphertext
    await Promise.allSettled(media.map((m) => this.storage.remove(m.id)));
    this.realtime.disconnectUser(userId);
    return { message: 'Account deleted' };
  }
}
