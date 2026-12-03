import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsInt } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ChatsModule } from '../chats/chats.module';
import { CallsService } from './calls.service';

class StartCallDto {
  @IsInt() conversationId: number;
}

const Id = () => Param('id', ParseIntPipe);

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
  iceServers() {
    const stun =
      this.config.get<string>('STUN_URL') || 'stun:stun.l.google.com:19302';
    const turn = this.config.get<string>('TURN_URL');
    return {
      iceServers: [
        { urls: stun },
        ...(turn
          ? [
              {
                urls: turn,
                username: this.config.get<string>('TURN_USERNAME'),
                credential: this.config.get<string>('TURN_CREDENTIAL'),
              },
            ]
          : []),
      ],
    };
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
  controllers: [CallsController],
  providers: [CallsService],
  exports: [CallsService],
})
export class CallsModule {}
