import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AccessService } from '../access/access.service';
import { ChatsService } from './chats.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class SearchController {
  constructor(
    private readonly chats: ChatsService,
    private readonly access: AccessService,
  ) {}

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
