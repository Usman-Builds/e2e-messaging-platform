import { Module } from '@nestjs/common';
import { ChatsModule } from '../chats/chats.module';
import { MediaModule } from '../media/media.module';
import { UserController } from './user.controller';
import { UserService } from './user.service';

@Module({
  imports: [ChatsModule, MediaModule],
  controllers: [UserController],
  providers: [UserService],
  exports: [UserService],
})
export class UserModule {}
