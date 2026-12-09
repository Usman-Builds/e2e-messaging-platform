import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac } from 'crypto';
import { createReadStream, existsSync } from 'fs';
import { mkdir, rm, writeFile } from 'fs/promises';
import { join, resolve } from 'path';
import { Readable } from 'stream';

export type Variant = 'bin' | 'preview';

const VARIANTS: Variant[] = ['bin', 'preview'];
const MB = 1024 * 1024;

interface Cloud {
  name: string;
  key: string;
  secret: string;
}

/** Cloudinary signs the sorted parameters followed by the API secret. */
export function cloudinarySignature(
  params: Record<string, string>,
  secret: string,
) {
  const joined = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return createHash('sha1')
    .update(joined + secret)
    .digest('hex');
}

/**
 * The part of a Cloudinary delivery URL that proves the server made it: the
 * first 8 characters of a URL-safe SHA-1 of the path and the API secret.
 */
export function deliverySignature(path: string, secret: string) {
  const digest = createHash('sha1')
    .update(path + secret)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `s--${digest.slice(0, 8)}--`;
}

/**
 * Encrypted blobs, on local disk or as Cloudinary raw files. Ids are
 * server-generated UUIDs and the contents are ciphertext. Reads always go
 * through the API, which checks access first. At Cloudinary, files are stored
 * as `authenticated`, so only a URL signed with the API secret returns them;
 * files stored before that are public and are still read from their old
 * address until they expire.
 */
@Injectable()
export class MediaStorage {
  private readonly dir: string;
  private readonly cloud?: Cloud;
  readonly maxBytes: number;

  constructor(config: ConfigService) {
    this.dir = resolve(config.get<string>('UPLOAD_DIR') || 'uploads');
    const name = config.get<string>('CLOUDINARY_CLOUD_NAME');
    const key = config.get<string>('CLOUDINARY_API_KEY');
    const secret = config.get<string>('CLOUDINARY_API_SECRET');
    if (name && key && secret) this.cloud = { name, key, secret };
    // Cloudinary's free plan refuses raw files above 10 MB
    this.maxBytes =
      Number(config.get<string>('MAX_UPLOAD_MB') || (this.cloud ? 10 : 25)) *
      MB;
  }

  /**
   * Lets one person's browser upload their profile picture, which is public and
   * not encrypted. The signature fixes where it goes, so each account has one
   * picture to overwrite, under a name nobody can guess from the user id.
   */
  pictureUpload(userId: number) {
    if (!this.cloud) {
      throw new ServiceUnavailableException('Profile pictures are not set up');
    }
    const { name, key, secret } = this.cloud;
    const owner = createHmac('sha256', secret)
      .update(`profile-picture:${userId}`)
      .digest('hex')
      .slice(0, 32);
    const params = {
      allowed_formats: 'jpg,jpeg,png,webp,gif',
      invalidate: 'true',
      overwrite: 'true',
      public_id: `privy-pictures/${owner}`,
      timestamp: String(Math.floor(Date.now() / 1000)),
      // re-encoding on arrival also drops location and camera metadata
      transformation: 'c_limit,h_640,w_640',
    };
    return {
      url: `https://api.cloudinary.com/v1_1/${name}/image/upload`,
      fields: {
        ...params,
        api_key: key,
        signature: cloudinarySignature(params, secret),
      },
    };
  }

  private path(id: string, variant: Variant) {
    return join(this.dir, `${id}.${variant}`);
  }

  private publicId(id: string, variant: Variant) {
    // not an extension: Cloudinary refuses raw files ending in ".bin"
    return `privy/${id}-${variant}`;
  }

  private async call(
    cloud: Cloud,
    action: 'upload' | 'destroy',
    publicId: string,
    type: 'authenticated' | 'upload',
    file?: Buffer,
  ) {
    const params = {
      public_id: publicId,
      timestamp: String(Math.floor(Date.now() / 1000)),
      type,
    };
    const form = new FormData();
    for (const [k, v] of Object.entries(params)) form.append(k, v);
    form.append('api_key', cloud.key);
    form.append('signature', cloudinarySignature(params, cloud.secret));
    if (file) form.append('file', new Blob([new Uint8Array(file)]), 'blob');
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${cloud.name}/raw/${action}`,
      { method: 'POST', body: form },
    );
    if (!res.ok) {
      // Cloudinary says why in a header, which carries no credentials
      const reason = res.headers.get('x-cld-error') ?? 'no reason given';
      throw new Error(
        `Cloudinary ${action} failed with status ${res.status}: ${reason}`,
      );
    }
  }

  async save(id: string, data: Buffer, variant: Variant = 'bin') {
    if (this.cloud) {
      return this.call(
        this.cloud,
        'upload',
        this.publicId(id, variant),
        'authenticated',
        data,
      );
    }
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.path(id, variant), data);
  }

  async read(id: string, variant: Variant = 'bin'): Promise<Readable> {
    if (this.cloud) {
      const { name, secret } = this.cloud;
      const publicId = this.publicId(id, variant);
      const base = `https://res.cloudinary.com/${name}/raw`;
      let res = await fetch(
        `${base}/authenticated/${deliverySignature(publicId, secret)}/${publicId}`,
      );
      // stored before files were made private
      if (!res.ok) res = await fetch(`${base}/upload/${publicId}`);
      if (!res.ok || !res.body) throw new NotFoundException('Media not found');
      return Readable.fromWeb(
        res.body as Parameters<typeof Readable.fromWeb>[0],
      );
    }
    const path = this.path(id, variant);
    if (!existsSync(path)) throw new NotFoundException('Media not found');
    return createReadStream(path);
  }

  async remove(id: string) {
    const { cloud } = this;
    await Promise.all(
      VARIANTS.map(async (v) => {
        if (!cloud) return rm(this.path(id, v), { force: true });
        // Cloudinary answers "not found" without an error for the type a file
        // is not stored as, so both are asked
        for (const type of ['authenticated', 'upload'] as const) {
          await this.call(cloud, 'destroy', this.publicId(id, v), type);
        }
      }),
    );
  }
}
