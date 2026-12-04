import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HealthController } from './health.controller';
import configuration from './config/configuration';
import { validationSchema } from './config/validation';
import { AccessModule } from './modules/access/access.module';
import { AuthModule } from './modules/auth/auth.module';
import { CallsModule } from './modules/calls/calls.module';
import { ChatsModule } from './modules/chats/chats.module';
import { ContactsModule } from './modules/contacts/contacts.module';
import { FriendModule } from './modules/friend/friend.module';
import { KeysModule } from './modules/keys/keys.module';
import { MediaModule } from './modules/media/media.module';
import { MlsModule } from './modules/mls/mls.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { GatewayModule } from './modules/realtime/gateway.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { SchedulerModule } from './modules/scheduler/scheduler.module';
import { SettingsModule } from './modules/settings/settings.module';
import { StatusModule } from './modules/status/status.module';
import { UserModule } from './modules/user/user.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema,
      envFilePath: `.env.${process.env.NODE_ENV || 'development'}`,
    }),
    // global
    PrismaModule,
    RealtimeModule,
    AccessModule,
    NotificationsModule,
    AuthModule,
    // features
    UserModule,
    SettingsModule,
    FriendModule,
    ContactsModule,
    MediaModule,
    ChatsModule,
    KeysModule,
    MlsModule,
    CallsModule,
    StatusModule,
    GatewayModule,
    SchedulerModule,
  ],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
