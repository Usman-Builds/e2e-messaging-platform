import { Module } from '@nestjs/common';
import { ChatsController } from './chats.controller';
import { ChatsService } from './chats.service';
import { GroupsController } from './groups.controller';
import { GroupsService } from './groups.service';
import { MembershipService } from './membership.service';
import { SearchController } from './search.controller';

@Module({
  controllers: [ChatsController, GroupsController, SearchController],
  providers: [ChatsService, GroupsService, MembershipService],
  exports: [ChatsService, GroupsService, MembershipService],
})
export class ChatsModule {}
