import {
  BadRequestException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { createReadStream, existsSync } from 'fs';
import { PrismaService } from '../../prisma/prisma.service';
import { MediaStorage, Variant } from './media.storage';

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorage,
  ) {}

  async upload(userId: number, file?: Buffer, preview?: Buffer) {
    if (!file?.length) throw new BadRequestException('A file is required');
    const id = randomUUID();
    await this.storage.save(id, file);
    if (preview?.length) await this.storage.save(id, preview, 'preview');
    const media = await this.prisma.media.create({
      data: {
        id,
        uploaderId: userId,
        size: file.length,
        hasPreview: !!preview?.length,
      },
    });
    return { id: media.id, size: media.size, hasPreview: media.hasPreview };
  }

  /** Readable by the uploader, chat members who got it, or story recipients. */
  async requireAccess(userId: number, id: string) {
    const media = await this.prisma.media.findFirst({
      where: {
        id,
        OR: [
          { uploaderId: userId },
          {
            messages: {
              some: {
                message: {
                  sentAt: { not: null },
                  deletedAt: null,
                  hiddenFor: { none: { userId } },
                  conversation: { participants: { some: { userId } } },
                },
              },
            },
          },
          {
            statuses: {
              some: {
                expiresAt: { gt: new Date() },
                keys: { some: { userId } },
              },
            },
          },
        ],
      },
    });
    if (!media) throw new NotFoundException('Media not found');
    return media;
  }

  async stream(userId: number, id: string, variant: Variant) {
    await this.requireAccess(userId, id);
    const path = this.storage.path(id, variant);
    if (!existsSync(path)) throw new NotFoundException('Media not found');
    return new StreamableFile(createReadStream(path), {
      type: 'application/octet-stream',
    });
  }

  /** Deletes uploads that no message or story refers to any more. */
  async removeOrphans(olderThanMs = 60 * 60 * 1000) {
    const rows = await this.prisma.media.findMany({
      where: {
        createdAt: { lt: new Date(Date.now() - olderThanMs) },
        messages: { none: {} },
        statuses: { none: {} },
      },
      select: { id: true },
      take: 100,
    });
    for (const { id } of rows) {
      await this.prisma.media.deleteMany({ where: { id } });
      await this.storage.remove(id);
    }
  }
}
