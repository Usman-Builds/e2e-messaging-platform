import {
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard';
import { MediaService } from './media.service';
import { MediaStorage } from './media.storage';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

@UseGuards(JwtAuthGuard)
@Controller('media')
class MediaController {
  constructor(
    private readonly media: MediaService,
    private readonly storage: MediaStorage,
  ) {}

  @Post('picture-signature')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  pictureSignature(@CurrentUser() user: AuthUser) {
    return this.storage.pictureUpload(user.id);
  }

  @Post('upload')
  @UseGuards(RateLimitGuard)
  @RateLimit(30)
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'file', maxCount: 1 },
        { name: 'preview', maxCount: 1 },
      ],
      { limits: { fileSize: MAX_UPLOAD_BYTES, files: 2, fields: 0 } },
    ),
  )
  upload(
    @CurrentUser() user: AuthUser,
    @UploadedFiles()
    files: { file?: Express.Multer.File[]; preview?: Express.Multer.File[] },
  ) {
    return this.media.upload(
      user.id,
      files?.file?.[0]?.buffer,
      files?.preview?.[0]?.buffer,
    );
  }

  @Get(':id/download')
  download(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.media.stream(user.id, id, 'bin');
  }

  @Get(':id/preview')
  preview(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.media.stream(user.id, id, 'preview');
  }
}

@Module({
  controllers: [MediaController],
  providers: [MediaService, MediaStorage],
  exports: [MediaService, MediaStorage],
})
export class MediaModule {}
