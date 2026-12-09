import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  StreamableFile,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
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
    // ciphertext carries a 16 byte tag on top of the file itself
    if (file.length > this.storage.maxBytes + 16) {
      throw new PayloadTooLargeException(
        `Files can be up to ${this.storage.maxBytes / 1024 / 1024} MB`,
      );
    }
    // what a person has stored is capped: uploads cost space nobody else can free
    const { _sum } = await this.prisma.media.aggregate({
      where: { uploaderId: userId },
      _sum: { size: true },
    });
    const limit = Number(process.env.MAX_STORAGE_MB || 500) * 1024 * 1024;
    if ((_sum.size ?? 0) + file.length > limit) {
      throw new ForbiddenException(
        'Storage limit reached. Files are removed once they expire.',
      );
    }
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

  /** Readable by the uploader, members of a granted chat, or story recipients. */
  async requireAccess(userId: number, id: string) {
    const media = await this.prisma.media.findFirst({
      where: {
        id,
        OR: [
          { uploaderId: userId },
          {
            grants: {
              some: {
                expiresAt: { gt: new Date() },
                conversation: { participants: { some: { userId } } },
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
    return new StreamableFile(await this.storage.read(id, variant), {
      type: 'application/octet-stream',
    });
  }

  /** Deletes uploads that no conversation or story can reach any more. */
  async removeOrphans(olderThanMs = 60 * 60 * 1000) {
    await this.prisma.mediaGrant.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    });
    const rows = await this.prisma.media.findMany({
      where: {
        createdAt: { lt: new Date(Date.now() - olderThanMs) },
        grants: { none: {} },
        statuses: { none: {} },
      },
      select: { id: true },
      take: 100,
    });
    for (const { id } of rows) {
      // blobs first: if storage is unreachable the row stays and is retried
      await this.storage.remove(id);
      await this.prisma.media.deleteMany({ where: { id } });
    }
  }
}
