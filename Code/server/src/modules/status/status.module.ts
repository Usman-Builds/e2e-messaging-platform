import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBase64,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { MediaModule } from '../media/media.module';
import { MediaService } from '../media/media.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';

const LIFETIME_MS = 24 * 60 * 60 * 1000;

class StatusKeyDto {
  @IsInt() userId: number;
  @IsString() @MaxLength(4000) wrappedKey: string;
}

class CreateStatusDto {
  @IsBase64() @MaxLength(20_000) ciphertext: string;
  @IsBase64() @MaxLength(32) iv: string;
  @IsBase64() @MaxLength(128) signature: string;
  @IsOptional() @IsUUID() mediaId?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => StatusKeyDto)
  keys: StatusKeyDto[];
}

/** 24-hour stories, each encrypted with its own key wrapped per viewer. */
@Injectable()
class StatusService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly media: MediaService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
  ) {}

  async create(userId: number, dto: CreateStatusDto) {
    const contacts = new Set(await this.access.contactIds(userId));
    const recipients = dto.keys.map((k) => k.userId);
    if (
      new Set(recipients).size !== recipients.length ||
      !recipients.includes(userId) ||
      !recipients.every((id) => id === userId || contacts.has(id))
    ) {
      throw new BadRequestException(
        'Keys must be for yourself and your contacts',
      );
    }
    const me = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { identityKey: true },
    });
    if (!me.identityKey) {
      throw new BadRequestException('Set up your encryption keys first');
    }
    if (dto.mediaId) {
      const media = await this.media.requireAccess(userId, dto.mediaId);
      if (media.uploaderId !== userId) {
        throw new BadRequestException('Use your own upload');
      }
    }
    const status = await this.prisma.status.create({
      data: {
        userId,
        ciphertext: dto.ciphertext,
        iv: dto.iv,
        signature: dto.signature,
        mediaId: dto.mediaId,
        expiresAt: new Date(Date.now() + LIFETIME_MS),
        keys: {
          create: dto.keys.map((k) => ({
            userId: k.userId,
            wrappedKey: k.wrappedKey,
          })),
        },
      },
    });
    for (const id of recipients.filter((r) => r !== userId)) {
      this.realtime.emitToUser(id, 'status:new', { statusId: status.id });
      await this.notifications.notify(id, 'STATUS', { userId });
    }
    return { id: status.id, expiresAt: status.expiresAt };
  }

  async list(userId: number) {
    const visible = [userId, ...(await this.access.contactIds(userId))];
    const rows = await this.prisma.status.findMany({
      where: {
        userId: { in: visible },
        expiresAt: { gt: new Date() },
        keys: { some: { userId } },
      },
      orderBy: { createdAt: 'asc' },
      include: { keys: { where: { userId } }, views: true },
    });
    const views = await this.access.userViews(
      userId,
      rows.map((r) => r.userId),
    );
    return rows.map(({ keys, views: seen, ...status }) => ({
      ...status,
      user: views.get(status.userId),
      key: keys[0],
      viewed: seen.some((v) => v.userId === userId),
      views: status.userId === userId ? seen : [],
    }));
  }

  async view(userId: number, statusId: number) {
    const status = await this.prisma.status.findFirst({
      where: {
        id: statusId,
        expiresAt: { gt: new Date() },
        keys: { some: { userId } },
      },
    });
    if (!status) throw new NotFoundException('Status not found');
    const me = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { readReciepts: true },
    });
    if (status.userId !== userId && me.readReciepts) {
      await this.prisma.statusView.upsert({
        where: { statusId_userId: { statusId, userId } },
        create: { statusId, userId },
        update: {},
      });
    }
    return { viewed: true };
  }

  async remove(userId: number, statusId: number) {
    const { count } = await this.prisma.status.deleteMany({
      where: { id: statusId, userId },
    });
    if (!count) throw new NotFoundException('Status not found');
    return { deleted: true };
  }
}

@UseGuards(JwtAuthGuard)
@Controller('status')
class StatusController {
  constructor(private readonly status: StatusService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateStatusDto) {
    return this.status.create(user.id, dto);
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.status.list(user.id);
  }

  @Post(':id/view')
  @HttpCode(200)
  view(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.status.view(user.id, id);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.status.remove(user.id, id);
  }
}

@Module({
  imports: [MediaModule],
  controllers: [StatusController],
  providers: [StatusService],
})
export class StatusModule {}
