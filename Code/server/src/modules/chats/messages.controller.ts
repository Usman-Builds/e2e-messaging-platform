import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AccessService } from '../access/access.service';
import { ChatsService } from './chats.service';
import { DeliveredDto, PinDto, StarDto } from './dto';
import { MessagesService } from './messages.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class MessagesController {
  constructor(
    private readonly messages: MessagesService,
    private readonly chats: ChatsService,
    private readonly access: AccessService,
  ) {}

  @Get('messages/starred')
  starred(@CurrentUser() user: AuthUser) {
    return this.messages.starred(user.id);
  }

  @Post('messages/delivered')
  @HttpCode(200)
  async delivered(@CurrentUser() user: AuthUser, @Body() dto: DeliveredDto) {
    await this.messages.markDelivered(user.id, dto.messageIds);
    return { ok: true };
  }

  @Post('messages/:id/pin')
  @HttpCode(200)
  pin(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: PinDto,
  ) {
    return this.messages.pin(user.id, id, dto.pinned ?? true);
  }

  @Post('messages/:id/star')
  @HttpCode(200)
  star(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: StarDto,
  ) {
    return this.messages.star(user.id, id, dto.starred ?? true);
  }

  /**
   * Message text is end-to-end encrypted, so the server can only match chat and
   * contact names. Clients search message text locally after decrypting.
   */
  @Get('search')
  async search(@CurrentUser() user: AuthUser, @Query('q') q: string) {
    const needle = String(q ?? '')
      .trim()
      .toLowerCase();
    if (!needle) return { chats: [], contacts: [] };
    const [chats, contacts] = await Promise.all([
      this.chats.list(user.id),
      this.access
        .contactIds(user.id)
        .then((ids) => this.access.listViews(user.id, ids)),
    ]);
    const match = (s?: string | null) => !!s?.toLowerCase().includes(needle);
    return {
      chats: chats.filter(
        (c) =>
          match(c.name) ||
          c.participants.some(
            (p) => p.user.id !== user.id && match(p.user.name),
          ),
      ),
      contacts: contacts.filter((c) => match(c.name) || match(c.username)),
    };
  }
}
