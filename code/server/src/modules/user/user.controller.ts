import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { SetUsernameDto } from './dto/set-username.dto';
import {
  ChangePasswordDto,
  ReauthenticateDto,
  SettingsDto,
  UpdateUserDto,
} from './dto/update-user.dto';
import { UserService } from './user.service';

@UseGuards(JwtAuthGuard)
@Controller('users')
export class UserController {
  constructor(private readonly users: UserService) {}

  @Get('me')
  getMe(@CurrentUser() user: AuthUser) {
    return this.users.getMe(user.id);
  }

  @Put('me')
  put(@CurrentUser() user: AuthUser, @Body() dto: UpdateUserDto) {
    return this.users.update(user.id, { ...dto });
  }

  @Patch()
  patch(@CurrentUser() user: AuthUser, @Body() dto: UpdateUserDto) {
    return this.users.update(user.id, { ...dto });
  }

  @Put('me/password')
  @UseGuards(RateLimitGuard)
  password(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto) {
    return this.users.changePassword(user, dto);
  }

  @Put('me/settings')
  settings(@CurrentUser() user: AuthUser, @Body() dto: SettingsDto) {
    return this.users.update(user.id, { ...dto });
  }

  @Get('online')
  online(@CurrentUser() user: AuthUser) {
    return this.users.onlineContacts(user.id);
  }

  @Get('check-username')
  checkUsername(@Query('username') username: string) {
    return this.users.isUsernameAvailable(username);
  }

  @Post('username')
  @HttpCode(200)
  setUsername(@CurrentUser() user: AuthUser, @Body() dto: SetUsernameDto) {
    return this.users.setUsername(user.id, dto.username);
  }

  @Delete()
  @UseGuards(RateLimitGuard)
  remove(@CurrentUser() user: AuthUser, @Body() dto: ReauthenticateDto) {
    return this.users.remove(user, dto);
  }
}
