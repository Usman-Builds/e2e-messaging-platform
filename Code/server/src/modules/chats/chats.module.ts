import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { ChatsController } from './chats.controller';
import { ChatsService } from './chats.service';
import { GroupsController } from './groups.controller';
import { GroupsService } from './groups.service';
import { MembershipService } from './membership.service';
import { MessagesController } from './messages.controller';
import { MessagesService } from './messages.service';

@Module({
  imports: [MediaModule],
  controllers: [ChatsController, GroupsController, MessagesController],
  providers: [ChatsService, GroupsService, MessagesService, MembershipService],
  exports: [ChatsService, GroupsService, MessagesService, MembershipService],
})
export class ChatsModule {}
