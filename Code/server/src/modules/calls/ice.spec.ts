import { ConfigService } from '@nestjs/config';
import { iceServers } from './ice';

const cloudflare = new ConfigService({
  CLOUDFLARE_TURN_KEY_ID: 'kid',
  CLOUDFLARE_TURN_API_TOKEN: 'long-term-token',
});

describe('iceServers', () => {
  const real = global.fetch;
  afterEach(() => (global.fetch = real));

  it('returns STUN alone when nothing else is configured', async () => {
    expect(await iceServers(new ConfigService({}))).toEqual([
      { urls: 'stun:stun.l.google.com:19302' },
    ]);
  });

  it('exchanges the Cloudflare token for short-lived credentials', async () => {
    const fetched = jest.fn(() =>
      Promise.resolve(
        Response.json({
          iceServers: [
            {
              urls: [
                'turn:turn.example:53?transport=udp',
                'turn:turn.example:3478?transport=udp',
              ],
              username: 'u',
              credential: 'c',
            },
          ],
        }),
      ),
    );
    global.fetch = fetched;
    const servers = await iceServers(cloudflare);
    expect(servers).toEqual([
      {
        urls: ['turn:turn.example:3478?transport=udp'],
        username: 'u',
        credential: 'c',
      },
    ]);
    expect(JSON.stringify(servers)).not.toContain('long-term-token');
  });

  it('falls back to STUN when the provider fails', async () => {
    global.fetch = jest.fn(() =>
      Promise.resolve(new Response('no', { status: 500 })),
    );
    expect(await iceServers(cloudflare)).toHaveLength(1);
  });
});
