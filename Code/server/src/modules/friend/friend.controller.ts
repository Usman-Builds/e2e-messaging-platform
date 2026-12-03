import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { FriendService } from './friend.service';
import { SendFriendRequestDto } from './dto/send-friend-request.dto';
import { RespondFriendRequestDto } from './dto/respond-friend-request.dto';
import { RemoveFriendDto } from './dto/remove-friend.dto';

@UseGuards(JwtAuthGuard)
@Controller('friends')
export class FriendController {
  constructor(private readonly friendService: FriendService) {}

  // 📩 Send request
  @Post('request')
  sendRequest(@Req() req, @Body() dto: SendFriendRequestDto) {
    return this.friendService.sendRequest(req.user.id, dto.receiverUsername);
  }

  // ✅ Accept / Reject request
  @Post('respond')
  respond(@Req() req, @Body() dto: RespondFriendRequestDto) {
    return this.friendService.respondToRequest(
      req.user.id,
      dto.requestId,
      dto.accept,
    );
  }

  // 👥 Get friends
  @Get()
  getFriends(@Req() req) {
    return this.friendService.getFriends(req.user.id);
  }

  // 📥 Incoming requests
  @Get('requests')
  getRequests(@Req() req) {
    return this.friendService.getIncomingRequests(req.user.id);
  }

  // ❌ Remove friend
  @Delete(':friendId')
  removeFriend(@Req() req, @Param('friendId') friendId: string) {
    return this.friendService.removeFriend(req.user.id, +friendId);
  }
}