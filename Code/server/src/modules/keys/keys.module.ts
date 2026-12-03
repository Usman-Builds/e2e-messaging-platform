import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ChatsModule } from '../chats/chats.module';
import { ConfirmKeyDto, IdentityKeyDto, PublishKeyDto } from './dto';
import { KeysService } from './keys.service';

@UseGuards(JwtAuthGuard)
@Controller()
class KeysController {
  constructor(private readonly keys: KeysService) {}

  @Get('keys/me')
  mine(@CurrentUser() user: AuthUser) {
    return this.keys.mine(user.id);
  }

  @Put('keys/me')
  save(@CurrentUser() user: AuthUser, @Body() dto: IdentityKeyDto) {
    return this.keys.saveIdentity(user.id, dto);
  }

  @Get('keys/users/:id')
  publicKey(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.keys.publicKey(user.id, id);
  }

  @Get('key-exchange/:chatId')
  chatKeys(
    @CurrentUser() user: AuthUser,
    @Param('chatId', ParseIntPipe) chatId: number,
  ) {
    return this.keys.chatKeys(user.id, chatId);
  }

  @Post('key-exchange/initiate')
  initiate(@CurrentUser() user: AuthUser, @Body() dto: PublishKeyDto) {
    return this.keys.publish(user.id, dto, false);
  }

  @Post('key-exchange/rotate')
  rotate(@CurrentUser() user: AuthUser, @Body() dto: PublishKeyDto) {
    return this.keys.publish(user.id, dto, true);
  }

  @Post('key-exchange/confirm')
  @HttpCode(200)
  confirm(@CurrentUser() user: AuthUser, @Body() dto: ConfirmKeyDto) {
    return this.keys.confirm(user.id, dto);
  }
}

@Module({
  imports: [ChatsModule],
  controllers: [KeysController],
  providers: [KeysService],
})
export class KeysModule {}
