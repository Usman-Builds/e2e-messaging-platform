import { cookieState } from './google-state';
import { GoogleStrategy } from './strategies/google.strategy';

function browser() {
  const jar: Record<string, string> = {};
  const res = {
    cookie: (name: string, value: string) => void (jar[name] = value),
    clearCookie: (name: string) => void delete jar[name],
  };
  const req = () => ({
    headers: {
      cookie: Object.entries(jar)
        .map(([k, v]) => `${k}=${v}`)
        .join('; '),
    },
    res,
  });
  return { jar, req };
}

const begin = (req: ReturnType<ReturnType<typeof browser>['req']>) =>
  new Promise<string>((resolve, reject) =>
    cookieState.store(req, (err, state) =>
      err ? reject(err) : resolve(state!),
    ),
  );

const check = (
  req: ReturnType<ReturnType<typeof browser>['req']>,
  state: string,
) =>
  new Promise<boolean>((resolve) =>
    cookieState.verify(req, state, (_err, ok) => resolve(!!ok)),
  );

describe('google sign-in state', () => {
  it('accepts the state the same browser was given, once', async () => {
    const b = browser();
    const state = await begin(b.req());
    expect(await check(b.req(), state)).toBe(true);
    expect(await check(b.req(), state)).toBe(false);
  });

  it('refuses a state from another browser', async () => {
    const victim = browser();
    await begin(victim.req());
    const attacker = browser();
    const theirs = await begin(attacker.req());
    expect(await check(victim.req(), theirs)).toBe(false);
  });

  it('refuses when there is no cookie or no state', async () => {
    const b = browser();
    expect(await check(b.req(), 'anything')).toBe(false);
    await begin(b.req());
    expect(await check(b.req(), '')).toBe(false);
  });
});

describe('google strategy', () => {
  it('sends the state to Google and sets the same one in the cookie', async () => {
    const config = {
      getOrThrow: (key: string) =>
        ({
          GOOGLE_CLIENT_ID: 'id',
          GOOGLE_CLIENT_SECRET: 'secret',
          GOOGLE_CALLBACK_URL: 'http://localhost:4000/auth/google/callback',
        })[key],
    };
    const strategy = new GoogleStrategy(config as never) as any;
    const jar: Record<string, string> = {};
    const redirected = await new Promise<string>((resolve) => {
      strategy.redirect = resolve;
      strategy.error = (err: Error) => resolve(`error: ${err.message}`);
      strategy.authenticate({
        headers: {},
        query: {},
        res: { cookie: (n: string, v: string) => void (jar[n] = v) },
      });
    });
    const state = new URL(redirected).searchParams.get('state');
    expect(state).toBeTruthy();
    expect(jar.google_oauth_state).toBe(state);
  });
});
