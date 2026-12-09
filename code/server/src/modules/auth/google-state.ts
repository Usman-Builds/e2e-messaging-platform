import { randomBytes, timingSafeEqual } from 'crypto';

const COOKIE = 'google_oauth_state';
const PATH = '/auth/google/callback';
const MINUTES = 10;

interface Req {
  headers: { cookie?: string };
  res?: {
    cookie(name: string, value: string, options: object): void;
    clearCookie(name: string, options: object): void;
  };
}

function read(req: Req) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === COOKIE) return rest.join('=');
  }
  return undefined;
}

/**
 * Ties a Google sign-in to the browser that began it. The API keeps no
 * sessions, so the random state also goes in a short-lived cookie that only the
 * callback route receives, and the two must match. Without this, someone could
 * finish their own sign-in in a victim's browser.
 */
export const cookieState = {
  store(req: Req, done: (err: Error | null, state?: string) => void) {
    if (!req.res) return done(new Error('No response to set the state on'));
    const state = randomBytes(24).toString('base64url');
    req.res.cookie(COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: PATH,
      maxAge: MINUTES * 60_000,
    });
    done(null, state);
  },

  verify(
    req: Req,
    provided: string,
    done: (err: Error | null, ok?: boolean, info?: { message: string }) => void,
  ) {
    const expected = read(req);
    req.res?.clearCookie(COOKIE, { path: PATH });
    const a = Buffer.from(expected ?? '');
    const b = Buffer.from(provided ?? '');
    if (!expected || a.length !== b.length || !timingSafeEqual(a, b)) {
      return done(null, false, { message: 'Sign-in could not be verified' });
    }
    done(null, true);
  },
};
