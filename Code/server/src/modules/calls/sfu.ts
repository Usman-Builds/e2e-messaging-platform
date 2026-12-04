import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const BASE = 'https://rtc.live.cloudflare.com/v1';
const TIMEOUT_MS = 10_000;

export interface LocalTrack {
  mid: string;
  trackName: string;
}

export interface RemoteTrack {
  sessionId: string;
  trackName: string;
}

interface TrackResult {
  mid?: string;
  trackName?: string;
  sessionId?: string;
  errorCode?: string;
  errorDescription?: string;
}

interface Response {
  sessionId?: string;
  sessionDescription?: { type: string; sdp: string };
  requiresImmediateRenegotiation?: boolean;
  tracks?: TrackResult[];
  errorCode?: string;
  errorDescription?: string;
}

/**
 * The Cloudflare Realtime SFU, which forwards each participant's media to the
 * others. The app secret stays here, and the media it carries is encrypted by
 * the browsers with keys neither it nor this server has.
 */
@Injectable()
export class Sfu {
  private readonly logger = new Logger(Sfu.name);
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(private readonly config: ConfigService) {}

  private credentials() {
    const appId = this.config.get<string>('CLOUDFLARE_SFU_APP_ID');
    const secret = this.config.get<string>('CLOUDFLARE_SFU_APP_SECRET');
    return appId && secret ? { appId, secret } : undefined;
  }

  get configured() {
    return !!this.credentials();
  }

  private async request(method: string, path: string, body?: object) {
    const credentials = this.credentials();
    if (!credentials) {
      throw new ServiceUnavailableException('Group calls are not set up');
    }
    let result: Response;
    try {
      const res = await fetch(`${BASE}/apps/${credentials.appId}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${credentials.secret}`,
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      result = (await res.json()) as Response;
      if (result.errorCode) {
        throw new Error(`${result.errorCode}: ${result.errorDescription}`);
      }
    } catch (err) {
      this.logger.warn(`${method} ${path}: ${(err as Error).message}`);
      throw new ServiceUnavailableException('The call service did not respond');
    }
    return result;
  }

  /** The SFU takes one change to a session at a time, in the order asked. */
  private inTurn<T>(sessionId: string, work: () => Promise<T>): Promise<T> {
    const result = (this.queues.get(sessionId) ?? Promise.resolve()).then(work);
    const settled = result.catch(() => undefined);
    this.queues.set(sessionId, settled);
    void settled.then(() => {
      if (this.queues.get(sessionId) === settled) this.queues.delete(sessionId);
    });
    return result;
  }

  private change(
    sessionId: string,
    method: string,
    action: string,
    body: object,
  ) {
    return this.inTurn(sessionId, () =>
      this.request(method, `/sessions/${sessionId}/${action}`, body),
    );
  }

  async createSession() {
    const { sessionId } = await this.request('POST', '/sessions/new');
    if (!sessionId) {
      throw new ServiceUnavailableException('The call service did not respond');
    }
    return sessionId;
  }

  /** Starts sending the tracks the browser offers, and returns the answer. */
  async publish(sessionId: string, offer: string, tracks: LocalTrack[]) {
    const result = await this.change(sessionId, 'POST', 'tracks/new', {
      sessionDescription: { type: 'offer', sdp: offer },
      tracks: tracks.map((t) => ({ location: 'local', ...t })),
    });
    const answer = result.sessionDescription?.sdp;
    if (!answer || result.tracks?.some((t) => t.errorCode)) {
      throw new ServiceUnavailableException('Your audio or video was refused');
    }
    return answer;
  }

  /**
   * Asks for other sessions' tracks. Those that could not be had are left out,
   * and an offer to answer comes with any that could.
   */
  async pull(sessionId: string, wanted: RemoteTrack[]) {
    const result = await this.change(sessionId, 'POST', 'tracks/new', {
      tracks: wanted.map((t) => ({ location: 'remote', ...t })),
    });
    const tracks = (result.tracks ?? []).flatMap((t) =>
      !t.errorCode && t.mid && t.sessionId && t.trackName
        ? [{ mid: t.mid, sessionId: t.sessionId, trackName: t.trackName }]
        : [],
    );
    return {
      offer: result.requiresImmediateRenegotiation
        ? result.sessionDescription?.sdp
        : undefined,
      tracks,
    };
  }

  async answer(sessionId: string, sdp: string) {
    await this.change(sessionId, 'PUT', 'renegotiate', {
      sessionDescription: { type: 'answer', sdp },
    });
  }

  /** Stops media flowing at once, whatever the browser at that end does. */
  async close(sessionId: string, mids: string[]) {
    if (!mids.length) return;
    await this.change(sessionId, 'PUT', 'tracks/close', {
      tracks: mids.map((mid) => ({ mid })),
      force: true,
    }).catch(() => undefined);
  }
}
