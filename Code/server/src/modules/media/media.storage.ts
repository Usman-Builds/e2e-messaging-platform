import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, rm, writeFile } from 'fs/promises';
import { join, resolve } from 'path';

export type Variant = 'bin' | 'preview';

/** Encrypted blobs on local disk. Ids are server-generated UUIDs. */
@Injectable()
export class MediaStorage {
  private readonly dir: string;

  constructor(config: ConfigService) {
    this.dir = resolve(config.get<string>('UPLOAD_DIR') || 'uploads');
  }

  path(id: string, variant: Variant = 'bin') {
    return join(this.dir, `${id}.${variant}`);
  }

  async save(id: string, data: Buffer, variant: Variant = 'bin') {
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.path(id, variant), data);
  }

  async remove(id: string) {
    await Promise.all(
      (['bin', 'preview'] as const).map((v) =>
        rm(this.path(id, v), { force: true }),
      ),
    );
  }
}
