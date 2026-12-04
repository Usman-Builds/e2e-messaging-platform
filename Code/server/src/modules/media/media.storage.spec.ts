import { ConfigService } from '@nestjs/config';
import { cloudinarySignature, MediaStorage } from './media.storage';

const cloud = new ConfigService({
  CLOUDINARY_CLOUD_NAME: 'demo',
  CLOUDINARY_API_KEY: 'key',
  CLOUDINARY_API_SECRET: 'secret',
});

describe('MediaStorage on Cloudinary', () => {
  const real = global.fetch;
  afterEach(() => (global.fetch = real));

  it('signs sorted parameters', () => {
    // sha1("public_id=a&timestamp=1secret")
    expect(
      cloudinarySignature({ timestamp: '1', public_id: 'a' }, 'secret'),
    ).toBe(cloudinarySignature({ public_id: 'a', timestamp: '1' }, 'secret'));
  });

  it('uploads raw files with a signature and reads them back', async () => {
    const calls: [string, FormData | undefined][] = [];
    global.fetch = jest.fn((url: string, init?: RequestInit) => {
      calls.push([url, init?.body as FormData | undefined]);
      return Promise.resolve(new Response('cipher'));
    }) as typeof fetch;
    const storage = new MediaStorage(cloud);
    await storage.save('id1', Buffer.from('cipher'));
    const [url, form] = calls[0];
    expect(url).toBe('https://api.cloudinary.com/v1_1/demo/raw/upload');
    expect(form!.get('public_id')).toBe('privy/id1.bin');
    expect(form!.get('signature')).toMatch(/^[0-9a-f]{40}$/);
    expect(JSON.stringify([...form!.keys()])).not.toContain('secret');

    const chunks: Buffer[] = [];
    for await (const chunk of await storage.read('id1')) {
      chunks.push(chunk as Buffer);
    }
    expect(Buffer.concat(chunks).toString()).toBe('cipher');
    expect(calls[1][0]).toBe(
      'https://res.cloudinary.com/demo/raw/upload/privy/id1.bin',
    );
  });

  it('limits files to what the storage accepts', () => {
    expect(new MediaStorage(cloud).maxBytes).toBe(10 * 1024 * 1024);
    expect(new MediaStorage(new ConfigService({})).maxBytes).toBe(
      25 * 1024 * 1024,
    );
  });
});
