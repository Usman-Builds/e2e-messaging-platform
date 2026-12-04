import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const logger = new Logger('ICE');
const TTL_SECONDS = 12 * 60 * 60;

function configured(config: ConfigService): IceServer[] {
  const stun = config.get<string>('STUN_URL') || 'stun:stun.l.google.com:19302';
  const turn = config.get<string>('TURN_URL');
  return [
    { urls: stun },
    ...(turn
      ? [
          {
            urls: turn.split(',').map((u) => u.trim()),
            username: config.get<string>('TURN_USERNAME'),
            credential: config.get<string>('TURN_CREDENTIAL'),
          },
        ]
      : []),
  ];
}

/** Browsers refuse port 53, and waiting for it delays connecting. */
function usable(server: IceServer): IceServer {
  const urls = [server.urls].flat().filter((u) => !/:53(\?|$)/.test(u));
  return { ...server, urls };
}

/**
 * STUN and TURN servers for a call. With a Cloudflare TURN key, each caller gets
 * short-lived credentials and the long-term token never leaves the server. TURN
 * only relays encrypted media.
 */
export async function iceServers(config: ConfigService): Promise<IceServer[]> {
  const keyId = config.get<string>('CLOUDFLARE_TURN_KEY_ID');
  const token = config.get<string>('CLOUDFLARE_TURN_API_TOKEN');
  if (!keyId || !token) return configured(config);
  try {
    const res = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: TTL_SECONDS }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!res.ok) throw new Error(`status ${res.status}`);
    const body = (await res.json()) as { iceServers: IceServer | IceServer[] };
    const servers = [body.iceServers].flat().map(usable);
    if (!servers.length) throw new Error('empty response');
    return servers;
  } catch (err) {
    // a call over STUN alone is better than no call
    logger.warn(`Could not get TURN credentials: ${(err as Error).message}`);
    return configured(config);
  }
}
