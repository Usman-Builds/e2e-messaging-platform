import { ConfigService } from '@nestjs/config';
import {
  cloudinarySignature,
  deliverySignature,
  MediaStorage,
} from './media.storage';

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

  it('signs delivery URLs the way Cloudinary documents', () => {
    // the worked example in Cloudinary's delivery URL signature docs
    expect(
      deliverySignature(
        'c_fill,w_300,h_250/e_grayscale/sample-authenticated.png',
        'abcd',
      ),
    ).toBe('s--iDy_JeBq--');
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
    // Cloudinary refuses raw files with some extensions, ".bin" among them
    expect(form!.get('public_id')).toBe('privy/id1-bin');
    // stored so that only a URL signed by the server returns it
    expect(form!.get('type')).toBe('authenticated');
    expect(form!.get('signature')).toMatch(/^[0-9a-f]{40}$/);
    expect(JSON.stringify([...form!.keys()])).not.toContain('secret');

    const chunks: Buffer[] = [];
    for await (const chunk of await storage.read('id1')) {
      chunks.push(chunk as Buffer);
    }
    expect(Buffer.concat(chunks).toString()).toBe('cipher');
    expect(calls[1][0]).toBe(
      `https://res.cloudinary.com/demo/raw/authenticated/${deliverySignature('privy/id1-bin', 'secret')}/privy/id1-bin`,
    );
  });

  it('reads files stored before they were private', async () => {
    const urls: string[] = [];
    global.fetch = jest.fn((url: string) => {
      urls.push(url);
      return Promise.resolve(
        url.includes('/authenticated/')
          ? new Response('', { status: 404 })
          : new Response('old'),
      );
    }) as typeof fetch;
    const chunks: Buffer[] = [];
    for await (const chunk of await new MediaStorage(cloud).read('id2')) {
      chunks.push(chunk as Buffer);
    }
    expect(Buffer.concat(chunks).toString()).toBe('old');
    expect(urls[1]).toBe(
      'https://res.cloudinary.com/demo/raw/upload/privy/id2-bin',
    );
  });

  it('deletes both the private and the old public copy', async () => {
    const forms: FormData[] = [];
    global.fetch = jest.fn((_url: string, init?: RequestInit) => {
      forms.push(init!.body as FormData);
      return Promise.resolve(new Response('{}'));
    }) as typeof fetch;
    await new MediaStorage(cloud).remove('id3');
    expect(forms.map((f) => f.get('type')).sort()).toEqual([
      'authenticated',
      'authenticated',
      'upload',
      'upload',
    ]);
  });

  it('signs one profile picture per person, and nothing else', () => {
    const storage = new MediaStorage(cloud);
    const { url, fields } = storage.pictureUpload(1);
    expect(url).toBe('https://api.cloudinary.com/v1_1/demo/image/upload');
    const { signature, api_key, ...signed } = fields;
    expect(api_key).toBe('key');
    expect(signature).toBe(cloudinarySignature(signed, 'secret'));
    expect(signed.public_id).toMatch(/^privy-pictures\/[0-9a-f]{32}$/);
    expect(signed.overwrite).toBe('true');
    expect(storage.pictureUpload(1).fields.public_id).toBe(signed.public_id);
    expect(storage.pictureUpload(2).fields.public_id).not.toBe(
      signed.public_id,
    );
    expect(Object.values(fields)).not.toContain('secret');
    expect(() =>
      new MediaStorage(new ConfigService({})).pictureUpload(1),
    ).toThrow('not set up');
  });

  it('limits files to what the storage accepts', () => {
    expect(new MediaStorage(cloud).maxBytes).toBe(10 * 1024 * 1024);
    expect(new MediaStorage(new ConfigService({})).maxBytes).toBe(
      25 * 1024 * 1024,
    );
  });
});
