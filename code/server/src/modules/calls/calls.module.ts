import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsIn,
  IsInt,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ChatsModule } from '../chats/chats.module';
import { CallsService } from './calls.service';
import { GroupCallsService } from './group-calls.service';
import { iceServers } from './ice';
import { Sfu } from './sfu';

class StartCallDto {
  @IsInt() conversationId: number;
}

class GroupCallDto extends StartCallDto {
  @IsIn(['VOICE', 'VIDEO']) type: 'VOICE' | 'VIDEO';
}

class SdpDto {
  @IsString() @MaxLength(200_000) sdp: string;
}

class TrackDto {
  @IsString() @Matches(/^[\w-]{1,32}$/) mid: string;
  @IsIn(['audio', 'video']) kind: 'audio' | 'video';
}

class PublishDto extends SdpDto {
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @ValidateNested({ each: true })
  @Type(() => TrackDto)
  tracks: TrackDto[];
}

const Id = () => Param('id', ParseIntPipe);

/** Declared ahead of `CallsController`, whose `:id` routes would match here. */
@UseGuards(JwtAuthGuard)
@Controller('calls/group')
class GroupCallsController {
  constructor(private readonly calls: GroupCallsService) {}

  @Get('settings')
  settings() {
    return this.calls.settings();
  }

  @Get()
  active(@CurrentUser() user: AuthUser) {
    return this.calls.active(user.id);
  }

  @Post()
  start(@CurrentUser() user: AuthUser, @Body() dto: GroupCallDto) {
    return this.calls.start(user.id, dto.conversationId, dto.type);
  }

  @Post(':id/join')
  @HttpCode(200)
  join(@CurrentUser() user: AuthUser, @Id() id: number) {
    return this.calls.join(user, id);
  }

  @Post(':id/publish')
  @HttpCode(200)
  publish(
    @CurrentUser() user: AuthUser,
    @Id() id: number,
    @Body() dto: PublishDto,
  ) {
    return this.calls.publish(user, id, dto.sdp, dto.tracks);
  }

  @Post(':id/ready')
  @HttpCode(204)
  async ready(@CurrentUser() user: AuthUser, @Id() id: number) {
    await this.calls.ready(user, id);
  }

  @Post(':id/subscribe')
  @HttpCode(200)
  subscribe(@CurrentUser() user: AuthUser, @Id() id: number) {
    return this.calls.subscribe(user, id);
  }

  @Put(':id/answer')
  @HttpCode(204)
  async answer(
    @CurrentUser() user: AuthUser,
    @Id() id: number,
    @Body() dto: SdpDto,
  ) {
    await this.calls.answer(user, id, dto.sdp);
  }

  @Post(':id/leave')
  @HttpCode(204)
  async leave(@CurrentUser() user: AuthUser, @Id() id: number) {
    await this.calls.leave(user, id);
  }

  @Post(':id/decline')
  @HttpCode(204)
  async decline(@CurrentUser() user: AuthUser, @Id() id: number) {
    await this.calls.decline(user.id, id);
  }
}

@UseGuards(JwtAuthGuard)
@Controller('calls')
class CallsController {
  constructor(
    private readonly calls: CallsService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  history(@CurrentUser() user: AuthUser) {
    return this.calls.history(user.id);
  }

  @Get('ice-servers')
  async iceServers() {
    return { iceServers: await iceServers(this.config) };
  }

  @Post('voice')
  voice(@CurrentUser() user: AuthUser, @Body() dto: StartCallDto) {
    return this.calls.start(user.id, dto.conversationId, 'VOICE');
  }

  @Post('video')
  video(@CurrentUser() user: AuthUser, @Body() dto: StartCallDto) {
    return this.calls.start(user.id, dto.conversationId, 'VIDEO');
  }

  @Post(':id/answer')
  @HttpCode(200)
  answer(@CurrentUser() user: AuthUser, @Id() id: number) {
    return this.calls.answer(user.id, id);
  }

  @Post(':id/reject')
  @HttpCode(200)
  reject(@CurrentUser() user: AuthUser, @Id() id: number) {
    return this.calls.reject(user.id, id);
  }

  @Post(':id/end')
  @HttpCode(200)
  end(@CurrentUser() user: AuthUser, @Id() id: number) {
    return this.calls.end(user.id, id);
  }
}

@Module({
  imports: [ChatsModule],
  controllers: [GroupCallsController, CallsController],
  providers: [CallsService, GroupCallsService, Sfu],
  exports: [CallsService, GroupCallsService],
})
export class CallsModule {}
