import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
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
import { FriendModule } from '../friend/friend.module';
import { FriendService } from '../friend/friend.service';
import { ContactsService } from './contacts.service';
import { AddContactDto, ContactPreferenceDto } from './dto';

@UseGuards(JwtAuthGuard)
@Controller('contacts')
class ContactsController {
  constructor(
    private readonly contacts: ContactsService,
    private readonly friends: FriendService,
  ) {}

  @Post()
  add(@CurrentUser() user: AuthUser, @Body() dto: AddContactDto) {
    return this.contacts.add(user.id, dto.username);
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.contacts.list(user.id);
  }

  @Get('search')
  search(@CurrentUser() user: AuthUser, @Query('q') q: string) {
    return this.contacts.search(user.id, q);
  }

  @Get('blocked')
  blocked(@CurrentUser() user: AuthUser) {
    return this.contacts.blocked(user.id);
  }

  @Post('block/:id')
  @HttpCode(200)
  block(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.contacts.block(user.id, id);
  }

  @Post('unblock/:id')
  @HttpCode(200)
  unblock(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.contacts.unblock(user.id, id);
  }

  @Put(':id/pin')
  pin(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ContactPreferenceDto,
  ) {
    return this.contacts.setPreference(user.id, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.friends.removeFriend(user.id, id);
  }
}

@Module({
  imports: [FriendModule],
  controllers: [ContactsController],
  providers: [ContactsService],
  exports: [ContactsService],
})
export class ContactsModule {}
