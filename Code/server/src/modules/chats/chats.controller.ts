import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ChatsService } from './chats.service';
import {
  ArchiveDto,
  EphemeralDto,
  ForwardDto,
  MuteDto,
  OpenChatDto,
  PinDto,
  ReactionDto,
  ScheduleMessageDto,
  SendMessageDto,
} from './dto';
import { MessagesService } from './messages.service';

const Id = (name: string) => Param(name, ParseIntPipe);

@UseGuards(JwtAuthGuard)
@Controller('chats')
export class ChatsController {
  constructor(
    private readonly chats: ChatsService,
    private readonly messages: MessagesService,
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

  @Get(':id/messages')
  history(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Query('before') before?: string,
    @Query('take') take?: string,
  ) {
    return this.messages.list(
      user.id,
      id,
      Number(before) || undefined,
      Number(take) || undefined,
    );
  }

  @Post(':id/messages')
  send(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Body() dto: SendMessageDto,
  ) {
    return this.messages.send(user.id, id, dto);
  }

  @Delete(':chatId/messages/:msgId')
  remove(
    @CurrentUser() user: AuthUser,
    @Id('chatId') chatId: number,
    @Id('msgId') msgId: number,
    @Query('scope') scope = 'me',
  ) {
    return this.messages.remove(user.id, chatId, msgId, scope);
  }

  @Post(':chatId/messages/:msgId/reaction')
  react(
    @CurrentUser() user: AuthUser,
    @Id('chatId') chatId: number,
    @Id('msgId') msgId: number,
    @Body() dto: ReactionDto,
  ) {
    return this.messages.react(user.id, chatId, msgId, dto.emoji, true);
  }

  @Delete(':chatId/messages/:msgId/reaction')
  unreact(
    @CurrentUser() user: AuthUser,
    @Id('chatId') chatId: number,
    @Id('msgId') msgId: number,
    @Body() dto: ReactionDto,
  ) {
    return this.messages.react(user.id, chatId, msgId, dto.emoji, false);
  }

  @Post(':chatId/messages/:msgId/forward')
  forward(
    @CurrentUser() user: AuthUser,
    @Id('chatId') chatId: number,
    @Id('msgId') msgId: number,
    @Body() dto: ForwardDto,
  ) {
    return this.messages.forward(user.id, chatId, msgId, dto);
  }

  @Post(':chatId/messages/:msgId/reply')
  reply(
    @CurrentUser() user: AuthUser,
    @Id('chatId') chatId: number,
    @Id('msgId') msgId: number,
    @Body() dto: SendMessageDto,
  ) {
    return this.messages.send(user.id, chatId, { ...dto, replyToId: msgId });
  }

  @Post(':id/read')
  @HttpCode(200)
  read(@CurrentUser() user: AuthUser, @Id('id') id: number) {
    return this.messages.markRead(user.id, id);
  }

  @Get(':id/pins')
  pins(@CurrentUser() user: AuthUser, @Id('id') id: number) {
    return this.messages.pins(user.id, id);
  }

  @Post(':id/schedule')
  schedule(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Body() { scheduledFor, ...dto }: ScheduleMessageDto,
  ) {
    return this.messages.send(user.id, id, dto, { scheduledFor });
  }

  @Get(':id/schedule')
  scheduled(@CurrentUser() user: AuthUser, @Id('id') id: number) {
    return this.messages.scheduled(user.id, id);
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
