import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResendVerificationDto, VerifyEmailDto } from './dto/verify-email.dto';
import { CodeDto, VerifyTwoFactorDto } from './dto/two-factor.dto';
import { GoogleAuthGuard } from './guards/google.guard';
import { SessionService } from './session.service';
import { TwoFactorService } from './two-factor.service';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly twoFactor: TwoFactorService,
    private readonly config: ConfigService,
  ) {}

  @Post('register')
  @UseGuards(RateLimitGuard)
  register(@Body() dto: RegisterDto, @Headers('user-agent') ua: string) {
    return this.auth.register(dto, ua);
  }

  @Post('verify-email')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.auth.verifyEmail(dto.token);
  }

  @Post('verify-email/resend')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @RateLimit(5)
  resend(@Body() dto: ResendVerificationDto) {
    return this.auth.resendVerification(dto.email);
  }

  @Post('login')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  login(@Body() dto: LoginDto, @Headers('user-agent') ua: string) {
    return this.auth.login(dto.email, dto.password, ua);
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async logout(@CurrentUser() user: AuthUser) {
    await this.sessions.revoke(user.sid);
    return { message: 'Logged out' };
  }

  @Post('2fa/verify')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  verify(@Body() dto: VerifyTwoFactorDto, @Headers('user-agent') ua: string) {
    return this.auth.verifySecondFactor(dto.challengeToken, dto.code, ua);
  }

  @Post('2fa/setup')
  @UseGuards(JwtAuthGuard)
  setup(@CurrentUser() user: AuthUser) {
    return this.twoFactor.setup(user.id);
  }

  @Post('2fa/enable')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  enable(@CurrentUser() user: AuthUser, @Body() dto: CodeDto) {
    return this.twoFactor.enable(user.id, dto.code);
  }

  @Post('2fa/disable')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  disable(@CurrentUser() user: AuthUser, @Body() dto: CodeDto) {
    return this.twoFactor.disable(user.id, dto.code);
  }

  @Get('google')
  @UseGuards(GoogleAuthGuard)
  googleAuth() {
    // the guard redirects to Google
  }

  @Get('google/callback')
  @UseGuards(GoogleAuthGuard)
  async googleCallback(@Req() req, @Res() res) {
    const result = await this.auth.googleLogin(
      req.user,
      req.headers['user-agent'],
    );
    const frontendUrl = this.config.getOrThrow<string>('FRONTEND_URL');
    // A URL fragment keeps the token out of server and proxy logs.
    const fragment =
      'accessToken' in result
        ? `token=${result.accessToken}`
        : `challenge=${result.challengeToken}`;
    res.redirect(`${frontendUrl}/auth-success#${fragment}`);
  }
}
