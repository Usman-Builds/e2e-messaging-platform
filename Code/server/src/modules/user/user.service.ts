import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { SessionService } from '../auth/session.service';
import { GroupsService } from '../chats/groups.service';
import { MediaStorage } from '../media/media.storage';
import { RealtimeService } from '../realtime/realtime.service';
import { ChangePasswordDto } from './dto/update-user.dto';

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
    return present(
      await this.prisma.user.update({
        where: { id: userId },
        data: { ...rest, ...(status !== undefined ? { bio: status } : {}) },
        select: selfSelect,
      }),
    );
  }

  async changePassword(user: AuthUser, dto: ChangePasswordDto) {
    const row = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    if (
      row.password &&
      !(await bcrypt.compare(dto.currentPassword ?? '', row.password))
    ) {
      throw new BadRequestException('Current password is incorrect');
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: { password: await bcrypt.hash(dto.newPassword, 10) },
    });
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

  async remove(userId: number) {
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
