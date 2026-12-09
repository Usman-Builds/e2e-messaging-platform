import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RespondFriendRequestDto } from './dto/respond-friend-request.dto';
import { SendFriendRequestDto } from './dto/send-friend-request.dto';
import { FriendService } from './friend.service';

@UseGuards(JwtAuthGuard)
@Controller('friends')
export class FriendController {
  constructor(private readonly friends: FriendService) {}

  @Post('request')
  @UseGuards(RateLimitGuard)
  send(@CurrentUser() user: AuthUser, @Body() dto: SendFriendRequestDto) {
    return this.friends.sendRequest(user.id, dto.receiverUsername);
  }

  @Post('respond')
  @HttpCode(200)
  respond(@CurrentUser() user: AuthUser, @Body() dto: RespondFriendRequestDto) {
    return this.friends.respondToRequest(user.id, dto.requestId, dto.accept);
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.friends.getFriends(user.id);
  }

  @Get('requests')
  requests(@CurrentUser() user: AuthUser) {
    return this.friends.getIncomingRequests(user.id);
  }

  @Delete(':friendId')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('friendId', ParseIntPipe) friendId: number,
  ) {
    return this.friends.removeFriend(user.id, friendId);
  }
}
