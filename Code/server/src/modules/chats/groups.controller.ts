import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AddParticipantDto, CreateGroupDto, UpdateGroupDto } from './dto';
import { GroupsService } from './groups.service';

const Id = (name: string) => Param(name, ParseIntPipe);

@UseGuards(JwtAuthGuard)
@Controller('groups')
export class GroupsController {
  constructor(private readonly groups: GroupsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateGroupDto) {
    return this.groups.create(user.id, dto);
  }

  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Body() dto: UpdateGroupDto,
  ) {
    return this.groups.update(user.id, id, dto);
  }

  @Delete(':id')
  delete(@CurrentUser() user: AuthUser, @Id('id') id: number) {
    return this.groups.delete(user.id, id);
  }

  @Post(':id/participants')
  add(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Body() dto: AddParticipantDto,
  ) {
    return this.groups.addParticipant(user.id, id, dto.userId);
  }

  @Delete(':id/participants/:uid')
  remove(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Id('uid') uid: number,
  ) {
    return this.groups.removeParticipant(user.id, id, uid);
  }

  @Post(':id/admins/:uid')
  @HttpCode(200)
  promote(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Id('uid') uid: number,
  ) {
    return this.groups.setAdmin(user.id, id, uid, true);
  }

  @Delete(':id/admins/:uid')
  demote(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Id('uid') uid: number,
  ) {
    return this.groups.setAdmin(user.id, id, uid, false);
  }

  @Post(':id/mute/:uid')
  @HttpCode(200)
  mute(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Id('uid') uid: number,
  ) {
    return this.groups.setMuted(user.id, id, uid, true);
  }

  @Post(':id/unmute/:uid')
  @HttpCode(200)
  unmute(
    @CurrentUser() user: AuthUser,
    @Id('id') id: number,
    @Id('uid') uid: number,
  ) {
    return this.groups.setMuted(user.id, id, uid, false);
  }
}
