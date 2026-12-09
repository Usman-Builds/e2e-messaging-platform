import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { AttemptsService } from './attempts.service';
import { AuthService } from './auth.service';
import { MailService } from './mail.service';
import { SessionService } from './session.service';
import { GoogleStrategy } from './strategies/google.strategy';
import { JwtStrategy } from './strategies/jwt.strategy';
import { TwoFactorService } from './two-factor.service';

@Global()
@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        // a bare number means seconds; otherwise a span such as "7d"
        const raw = String(config.get('JWT_EXPIRES_IN') || '1d');
        const expiresIn = /^\d+$/.test(raw) ? Number(raw) : raw;
        return {
          secret: config.getOrThrow<string>('JWT_SECRET'),
          signOptions: { expiresIn: expiresIn as JwtSignOptions['expiresIn'] },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    AttemptsService,
    MailService,
    SessionService,
    TwoFactorService,
    JwtStrategy,
    {
      provide: GoogleStrategy,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        config.get('GOOGLE_CLIENT_ID') ? new GoogleStrategy(config) : null,
    },
  ],
  exports: [AuthService, SessionService, AttemptsService, TwoFactorService],
})
export class AuthModule {}
