import { Body, Controller, Get, Module, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  NotificationSettingsDto,
  PrivacyDto,
  ProfileDto,
  ThemeDto,
} from '../user/dto/update-user.dto';
import { UserModule } from '../user/user.module';
import { UserService } from '../user/user.service';

@UseGuards(JwtAuthGuard)
@Controller('settings')
class SettingsController {
  constructor(private readonly users: UserService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.users.getMe(user.id);
  }

  @Put('profile')
  profile(@CurrentUser() user: AuthUser, @Body() dto: ProfileDto) {
    return this.users.update(user.id, { ...dto });
  }

  @Put('theme')
  theme(@CurrentUser() user: AuthUser, @Body() dto: ThemeDto) {
    return this.users.update(user.id, { ...dto });
  }

  @Put('notifications')
  notifications(
    @CurrentUser() user: AuthUser,
    @Body() dto: NotificationSettingsDto,
  ) {
    return this.users.update(user.id, { ...dto });
  }

  @Put('privacy')
  privacy(@CurrentUser() user: AuthUser, @Body() dto: PrivacyDto) {
    return this.users.update(user.id, { ...dto });
  }
}

@Module({ imports: [UserModule], controllers: [SettingsController] })
export class SettingsModule {}
