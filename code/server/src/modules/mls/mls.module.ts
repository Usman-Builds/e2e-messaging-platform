import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard';
import { ChatsModule } from '../chats/chats.module';
import { MediaModule } from '../media/media.module';
import { DeliveryService } from './delivery.service';
import { DevicesService } from './devices.service';
import { KeyLogService } from './key-log.service';
import { LinksService } from './links.service';
import {
  AckDto,
  ClaimDto,
  CommitDto,
  IdentityDto,
  KeyPackagesDto,
  LinkBundleDto,
  LinkRequestDto,
  MlsMessageDto,
  RegisterDeviceDto,
} from './dto';

const ChatId = () => Param('chatId', ParseIntPipe);

@UseGuards(JwtAuthGuard)
@Controller('mls')
class MlsController {
  constructor(
    private readonly devices: DevicesService,
    private readonly delivery: DeliveryService,
    private readonly links: LinksService,
    private readonly keyLog: KeyLogService,
  ) {}

  @Get('identity')
  identity(@CurrentUser() user: AuthUser) {
    return this.devices.identity(user.id);
  }

  @Put('identity')
  @UseGuards(RateLimitGuard)
  @RateLimit(20)
  saveIdentity(@CurrentUser() user: AuthUser, @Body() dto: IdentityDto) {
    return this.devices.saveIdentity(user, dto);
  }

  @Get('devices')
  list(@CurrentUser() user: AuthUser) {
    return this.devices.list(user);
  }

  @Post('devices')
  @UseGuards(RateLimitGuard)
  @RateLimit(20)
  register(@CurrentUser() user: AuthUser, @Body() dto: RegisterDeviceDto) {
    return this.devices.register(user, dto);
  }

  @Delete('devices/:id')
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.devices.revoke(user, id);
  }

  @Get('log')
  log(@Query('from', new DefaultValuePipe(0), ParseIntPipe) from: number) {
    return this.keyLog.read(from);
  }

  @Post('links')
  @UseGuards(RateLimitGuard)
  @RateLimit(10)
  requestLink(@CurrentUser() user: AuthUser, @Body() dto: LinkRequestDto) {
    return this.links.request(user, dto);
  }

  @Get('links')
  pendingLinks(@CurrentUser() user: AuthUser) {
    return this.links.pending(user);
  }

  @Post('links/:id/bundle')
  @HttpCode(200)
  answerLink(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: LinkBundleDto,
  ) {
    return this.links.answer(user, id, dto.bundle);
  }

  @Get('links/:id')
  collectLink(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.links.collect(user, id);
  }

  @Delete('links/:id')
  cancelLink(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.links.cancel(user, id);
  }

  @Get('key-packages')
  keyPackages(@CurrentUser() user: AuthUser) {
    return this.devices.countKeyPackages(user);
  }

  @Post('key-packages')
  @UseGuards(RateLimitGuard)
  @RateLimit(30)
  publish(@CurrentUser() user: AuthUser, @Body() dto: KeyPackagesDto) {
    return this.devices.publishKeyPackages(user, dto);
  }

  @Get('chats/:chatId')
  state(@CurrentUser() user: AuthUser, @ChatId() chatId: number) {
    return this.delivery.state(user, chatId);
  }

  @Post('chats/:chatId/claim')
  @UseGuards(RateLimitGuard)
  @RateLimit(30)
  @HttpCode(200)
  claim(
    @CurrentUser() user: AuthUser,
    @ChatId() chatId: number,
    @Body() dto: ClaimDto,
  ) {
    return this.delivery.claim(user, chatId, dto.deviceIds);
  }

  @Post('chats/:chatId/commit')
  @UseGuards(RateLimitGuard)
  @RateLimit(60)
  @HttpCode(200)
  commit(
    @CurrentUser() user: AuthUser,
    @ChatId() chatId: number,
    @Body() dto: CommitDto,
  ) {
    return this.delivery.commit(user, chatId, dto);
  }

  @Post('chats/:chatId/resync')
  @UseGuards(RateLimitGuard)
  @RateLimit(30)
  @HttpCode(200)
  resync(@CurrentUser() user: AuthUser, @ChatId() chatId: number) {
    return this.delivery.resync(user, chatId);
  }

  @Post('chats/:chatId/messages')
  @UseGuards(RateLimitGuard)
  @RateLimit(600)
  send(
    @CurrentUser() user: AuthUser,
    @ChatId() chatId: number,
    @Body() dto: MlsMessageDto,
  ) {
    return this.delivery.send(user, chatId, dto);
  }

  @Delete('chats/:chatId/media/:mediaId')
  releaseMedia(
    @CurrentUser() user: AuthUser,
    @ChatId() chatId: number,
    @Param('mediaId') mediaId: string,
  ) {
    return this.delivery.releaseMedia(user, chatId, mediaId);
  }

  @Get('sync')
  sync(@CurrentUser() user: AuthUser) {
    return this.delivery.sync(user);
  }

  @Post('ack')
  @HttpCode(200)
  ack(@CurrentUser() user: AuthUser, @Body() dto: AckDto) {
    return this.delivery.ack(user, dto);
  }
}

@Module({
  imports: [ChatsModule, MediaModule],
  controllers: [MlsController],
  providers: [DevicesService, DeliveryService, LinksService, KeyLogService],
  exports: [DevicesService, DeliveryService],
})
export class MlsModule {}
