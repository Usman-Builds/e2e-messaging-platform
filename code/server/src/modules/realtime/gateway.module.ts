import { Module } from '@nestjs/common';
import { CallsModule } from '../calls/calls.module';
import { ChatsModule } from '../chats/chats.module';
import { RealtimeGateway } from './realtime.gateway';

@Module({
  imports: [ChatsModule, CallsModule],
  providers: [RealtimeGateway],
})
export class GatewayModule {}
