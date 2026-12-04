import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { NotificationsService } from '../notifications/notifications.service';
import { ChatsService } from './chats.service';
import { ArchiveDto, EphemeralDto, MuteDto, OpenChatDto, PinDto } from './dto';
import { MembershipService } from './membership.service';

const Id = (name: string) => Param(name, ParseIntPipe);

@UseGuards(JwtAuthGuard)
@Controller('chats')
export class ChatsController {
  constructor(
    private readonly chats: ChatsService,
    private readonly membership: MembershipService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.chats.list(user.id);
  }

  @Post()
  open(@CurrentUser() user: AuthUser, @Body() dto: OpenChatDto) {
    return this.chats.openDirect(user.id, dto.userId);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Id('id') id: number) {
    return this.chats.get(user.id, id);
  }

  /** Clears this chat's notifications. Read state itself stays on devices. */
  @Post(':id/read')
  @HttpCode(200)
  async read(@CurrentUser() user: AuthUser, @Id('id') id: number) {
    await this.membership.require(user.id, id);
    await this.notifications.markChatRead(user.id, id);
    return { read: true };
  }

  @Post(':id/archive')
  @HttpCode(200)
  archive(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Body() dto: ArchiveDto,
  ) {
    return this.chats.setFlags(user.id, id, { archived: dto.archived ?? true });
  }

  @Put(':id/pin')
  pin(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Body() dto: PinDto,
  ) {
    return this.chats.setFlags(user.id, id, { pinned: dto.pinned ?? true });
  }

  @Put(':id/mute')
  mute(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Body() dto: MuteDto,
  ) {
    return this.chats.setFlags(user.id, id, { muted: dto.muted ?? true });
  }

  @Post(':id/ephemeral')
  @HttpCode(200)
  ephemeral(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Body() dto: EphemeralDto,
  ) {
    return this.chats.setDisappearing(user.id, id, dto.seconds);
  }
}
