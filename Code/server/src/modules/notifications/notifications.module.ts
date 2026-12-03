import {
  Body,
  Controller,
  Delete,
  Get,
  Global,
  HttpCode,
  Module,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { DeliveryService } from './delivery.service';
import { MarkReadDto, PushSubscriptionDto, PushUnsubscribeDto } from './dto';
import { NotificationsService } from './notifications.service';

@UseGuards(JwtAuthGuard)
@Controller('notifications')
class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.notifications.list(user.id);
  }

  @Post('read')
  @HttpCode(200)
  read(@CurrentUser() user: AuthUser, @Body() dto: MarkReadDto) {
    return this.notifications.markRead(user.id, dto.ids);
  }

  @Get('vapid-public-key')
  publicKey() {
    return this.notifications.publicKey();
  }

  @Post('push-subscription')
  subscribe(@CurrentUser() user: AuthUser, @Body() dto: PushSubscriptionDto) {
    return this.notifications.subscribe(user.id, dto);
  }

  @Delete('push-subscription')
  unsubscribe(@CurrentUser() user: AuthUser, @Body() dto: PushUnsubscribeDto) {
    return this.notifications.unsubscribe(user.id, dto.endpoint);
  }
}

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, DeliveryService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
