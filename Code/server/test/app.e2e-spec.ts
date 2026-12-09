import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { leafHash, treeRoot } from '../src/modules/mls/key-log.service';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/modules/auth/auth.service';
import { MailService } from '../src/modules/auth/mail.service';
import { setupApp } from '../src/app.setup';
import { currentStep, totpCode } from '../src/modules/auth/totp';
import {
  ABANDON_TIMEOUT_MS,
  CallsService,
} from '../src/modules/calls/calls.service';
import { GroupCallsService } from '../src/modules/calls/group-calls.service';
import { Sfu } from '../src/modules/calls/sfu';
import { GroupCallsService } from '../src/modules/calls/group-calls.service';
import { Sfu } from '../src/modules/calls/sfu';
import { PrismaService } from '../src/prisma/prisma.service';

interface User {
  id: number;
  token: string;
  email: string;
  username: string;
}

const PASSWORD = 'river-lamp-42-cobalt';
const b64 = (s: string) => Buffer.from(s).toString('base64');
const account = (name: string) => ({
  identityKey: b64(name),
  backup: 'x',
  storyKey: b64(`${name}-story`),
  storyKeySignature: b64('signature'),
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Stands in for the Cloudflare SFU, remembering what is flowing where. */
class FakeSfu {
  configured = true;
  private sessions = 0;
  private places = 0;
  /** open mids per session */
  open = new Map<string, Set<string>>();
  answers: string[] = [];
  /** closing never gets an answer, as with a connection already gone */
  silent = false;

  createSession() {
    const id = `session-${++this.sessions}`;
    this.open.set(id, new Set());
    return Promise.resolve(id);
  }

  publish(id: string, _offer: string, tracks: { mid: string }[]) {
    tracks.forEach((t) => this.open.get(id)!.add(t.mid));
    return Promise.resolve('sfu-answer');
  }

  pull(id: string, wanted: { sessionId: string; trackName: string }[]) {
    const tracks = wanted.map((w) => {
      const mid = `r${++this.places}`;
      this.open.get(id)!.add(mid);
      return { ...w, mid };
    });
    return Promise.resolve({ offer: 'sfu-offer', tracks });
  }

  answer(_id: string, sdp: string) {
    this.answers.push(sdp);
    return Promise.resolve();
  }

  close(id: string, mids: string[]) {
    mids.forEach((m) => this.open.get(id)?.delete(m));
    return this.silent ? new Promise<void>(() => {}) : Promise.resolve();
  }
}

describe('Privy API', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  /** records mail instead of sending it; off unless a test turns it on */
  const mail = {
    enabled: false,
    sent: [] as { to: string; subject: string; text: string }[],
    send(to: string, subject: string, text: string) {
      this.sent.push({ to, subject, text });
      return Promise.resolve();
    },
  };
  let url: string;
  let ann: User;
  let bob: User;
  let cat: User;
  const sockets: Socket[] = [];
  const sfu = new FakeSfu();

  const api = (user?: User) => {
    const send =
      (method: 'get' | 'post' | 'put' | 'patch' | 'delete') =>
      (path: string, body?: object) => {
        const req = request(app.getHttpServer())[method](path);
        if (user) req.set('Authorization', `Bearer ${user.token}`);
        return body ? req.send(body) : req;
      };
    return {
      get: send('get'),
      post: send('post'),
      put: send('put'),
      patch: send('patch'),
      delete: send('delete'),
    };
  };

  async function createUser(name: string): Promise<User> {
    const email = `${name}@example.com`;
    const res = await api()
      .post('/auth/register', { name, email, password: PASSWORD })
      .expect(201);
    const user = {
      id: res.body.user.id,
      token: res.body.accessToken,
      email,
      username: name,
    };
    await api(user).post('/users/username', { username: name }).expect(200);
    return user;
  }

  function connect(user: User): Promise<Socket> {
    const socket = io(url, {
      auth: { token: user.token },
      transports: ['websocket'],
      reconnection: false,
    });
    sockets.push(socket);
    return new Promise((resolve, reject) => {
      socket.once('ready', () => resolve(socket));
      socket.once('connect_error', reject);
    });
  }

  const next = <T = any>(socket: Socket, event: string) =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`No ${event} event`)),
        5000,
      );
      socket.once(event, (data: T) => {
        clearTimeout(timer);
        resolve(data);
      });
    });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(Sfu)
      .useValue(sfu)
      .overrideProvider(MailService)
      .useValue(mail)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      logger: ['error'],
    });
    setupApp(app);
    await app.listen(0);
    url = (await app.getUrl()).replace('[::1]', 'localhost');
    prisma = app.get(PrismaService);
    await prisma.conversation.deleteMany();
    await prisma.user.deleteMany();
    await prisma.keyLogEntry.deleteMany();
    ann = await createUser('ann');
    bob = await createUser('bob');
    cat = await createUser('cat');
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await sleep(200);
    await app.close();
  });

  describe('account', () => {
    it('never returns secrets', async () => {
      const me = await api(ann).get('/users/me').expect(200);
      expect(me.body.hasPassword).toBe(true);
      expect(me.body).not.toHaveProperty('password');
      expect(me.body).not.toHaveProperty('twoFactorSecret');
      const put = await api(ann)
        .put('/users/me', { status: 'hello' })
        .expect(200);
      expect(put.body.status).toBe('hello');
      expect(put.body).not.toHaveProperty('password');
    });

    it('rejects unknown fields and bad tokens', async () => {
      await api(ann).patch('/users', { password: 'x' }).expect(400);
      await api().get('/users/me').expect(401);
    });

    it('serves the settings endpoints', async () => {
      await api(ann).put('/settings/theme', { darkMode: true }).expect(200);
      await api(ann)
        .put('/settings/notifications', { notifyEmail: false })
        .expect(200);
      await api(ann)
        .put('/settings/privacy', { lastSeenVisibility: 'NOBODY' })
        .expect(200);
      await api(ann).put('/settings/profile', { name: 'Ann' }).expect(200);
      await api(ann).put('/users/me/settings', { groupAdd: true }).expect(200);
      const res = await api(ann).get('/settings').expect(200);
      expect(res.body).toMatchObject({ name: 'Ann', darkMode: true });
    });

    it('supports two-factor sign-in', async () => {
      const user = await createUser('tia');
      const setup = await api(user).post('/auth/2fa/setup').expect(201);
      const code = () => totpCode(setup.body.secret, currentStep());
      const enabled = await api(user)
        .post('/auth/2fa/enable', { code: code() })
        .expect(200);
      const login = await api()
        .post('/auth/login', { email: user.email, password: PASSWORD })
        .expect(200);
      expect(login.body.twoFactorRequired).toBe(true);
      expect(login.body.accessToken).toBeUndefined();
      const { challengeToken } = login.body;
      // a challenge is not a session
      await api({ ...user, token: challengeToken })
        .get('/users/me')
        .expect(401);
      const backup = enabled.body.backupCodes[0];
      const done = await api()
        .post('/auth/2fa/verify', { challengeToken, code: backup })
        .expect(200);
      expect(done.body.accessToken).toBeDefined();
      await api()
        .post('/auth/2fa/verify', { challengeToken, code: backup })
        .expect(401);
      await api(user)
        .post('/auth/2fa/disable', { code: enabled.body.backupCodes[1] })
        .expect(200);
    });

    describe('email verification, when mail is set up', () => {
      beforeEach(() => {
        mail.enabled = true;
        mail.sent = [];
      });
      afterEach(() => {
        mail.enabled = false;
      });

      const link = (to: string) =>
        mail.sent
          .find((m) => m.to === to && /verify-email#token=/.test(m.text))!
          .text.split('#token=')[1]
          .split(/\s/)[0];

      it('holds a new account until its email is confirmed', async () => {
        const email = 'verify1@example.com';
        const res = await api()
          .post('/auth/register', { name: 'V', email, password: PASSWORD })
          .expect(201);
        expect(res.body).toEqual({ verificationRequired: true });
        await api()
          .post('/auth/login', { email, password: PASSWORD })
          .expect(403);
        const token = link(email);
        // a sign-in token is not a confirmation link
        await api()
          .post('/auth/verify-email', { token: ann.token })
          .expect(400);
        await api().post('/auth/verify-email', { token }).expect(200);
        await api()
          .post('/auth/login', { email, password: PASSWORD })
          .expect(200);
      });

      it('answers a taken address exactly as a new one', async () => {
        const fresh = await api()
          .post('/auth/register', {
            name: 'V',
            email: 'verify2@example.com',
            password: PASSWORD,
          })
          .expect(201);
        const taken = await api()
          .post('/auth/register', {
            name: 'V',
            email: 'ann@example.com',
            password: PASSWORD,
          })
          .expect(201);
        expect(taken.body).toEqual(fresh.body);
        // the owner is told, and no second account exists
        expect(
          mail.sent.some(
            (m) =>
              m.to === 'ann@example.com' && /tried to sign up/i.test(m.subject),
          ),
        ).toBe(true);
        expect(
          await prisma.user.count({ where: { email: 'ann@example.com' } }),
        ).toBe(1);
      });

      it('clears accounts that never confirmed, and only those', async () => {
        const email = 'verify3@example.com';
        await api()
          .post('/auth/register', { name: 'V', email, password: PASSWORD })
          .expect(201);
        // an account made while mail was off, never asked to confirm
        await prisma.user.update({
          where: { email: 'cat@example.com' },
          data: { emailVerifiedAt: null },
        });
        const auth = app.get(AuthService);
        await auth.purgeUnconfirmed(60_000);
        expect(await prisma.user.count({ where: { email } })).toBe(1);
        await auth.purgeUnconfirmed(0);
        expect(await prisma.user.count({ where: { email } })).toBe(0);
        expect(
          await prisma.user.count({ where: { email: 'cat@example.com' } }),
        ).toBe(1);
        await prisma.user.update({
          where: { email: 'cat@example.com' },
          data: { emailVerifiedAt: new Date() },
        });
      });

      it('resends a link without saying whether the address exists', async () => {
        const unknown = await api()
          .post('/auth/verify-email/resend', { email: 'nobody@example.com' })
          .expect(200);
        const known = await api()
          .post('/auth/verify-email/resend', { email: 'verify1@example.com' })
          .expect(200);
        expect(unknown.body).toEqual(known.body);
        expect(mail.sent.some((m) => m.to === 'nobody@example.com')).toBe(
          false,
        );
      });
    });

    it('refuses weak passwords', async () => {
      await api()
        .post('/auth/register', {
          name: 'Weak',
          email: `weak${Date.now()}@example.test`,
          password: 'Password123',
        })
        .expect(400);
    });

    it('locks an account after repeated wrong passwords, by account and not by address', async () => {
      const user = await createUser('lock');
      for (let i = 0; i < 10; i++) {
        await api()
          .post('/auth/login', { email: user.email, password: 'not-it-' + i })
          .expect(401);
      }
      // even the right password waits, and a different address would not help
      await api()
        .post('/auth/login', { email: user.email, password: PASSWORD })
        .expect(429);
      await prisma.user.update({
        where: { id: user.id },
        data: { lockedUntil: null },
      });
      await api()
        .post('/auth/login', { email: user.email, password: PASSWORD })
        .expect(200);
    });

    it('limits guesses at the second factor for the whole account', async () => {
      const user = await createUser('guess');
      const setup = await api(user).post('/auth/2fa/setup').expect(201);
      await api(user)
        .post('/auth/2fa/enable', {
          code: totpCode(setup.body.secret, currentStep()),
        })
        .expect(200);
      const login = await api()
        .post('/auth/login', { email: user.email, password: PASSWORD })
        .expect(200);
      const { challengeToken } = login.body;
      for (let i = 0; i < 10; i++) {
        await api()
          .post('/auth/2fa/verify', { challengeToken, code: '00000' + i })
          .expect(401);
      }
      // a correct code is refused too, and so is a fresh challenge
      await api()
        .post('/auth/2fa/verify', {
          challengeToken,
          code: totpCode(setup.body.secret, currentStep() + 1),
        })
        .expect(429);
    });

    it('asks for the second factor to change a password', async () => {
      const user = await createUser('twice');
      const setup = await api(user).post('/auth/2fa/setup').expect(201);
      await api(user)
        .post('/auth/2fa/enable', {
          code: totpCode(setup.body.secret, currentStep()),
        })
        .expect(200);
      await api(user)
        .put('/users/me/password', {
          currentPassword: PASSWORD,
          newPassword: 'another-good-one-9',
        })
        .expect(400);
    });

    it('stores the two-factor secret sealed', async () => {
      const user = await createUser('sealed');
      const setup = await api(user).post('/auth/2fa/setup').expect(201);
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
      });
      expect(row.twoFactorSecret).toMatch(/^enc:v1:/);
      expect(row.twoFactorSecret).not.toContain(setup.body.secret);
    });

    it('accepts only pictures from our own storage or Google', async () => {
      const user = await createUser('pic');
      await api(user)
        .patch('/users', { avatar: 'https://evil.example/a.png' })
        .expect(400);
      await api(user)
        .patch('/users', { avatar: 'https://lh3.googleusercontent.com/a/x' })
        .expect(200);
    });

    it('refuses a push address that is not a push service', async () => {
      const user = await createUser('push');
      await api(user)
        .post('/notifications/push-subscription', {
          endpoint: 'https://169.254.169.254/latest',
          p256dh: 'a',
          auth: 'b',
        })
        .expect(400);
    });

    it('revokes sessions on logout and password change', async () => {
      const user = await createUser('lou');
      const second = await api()
        .post('/auth/login', { email: user.email, password: PASSWORD })
        .expect(200);
      const other = { ...user, token: second.body.accessToken };
      await api(user)
        .put('/users/me/password', {
          currentPassword: 'wrong-one',
          newPassword: 'new-password1',
        })
        .expect(400);
      await api(user)
        .put('/users/me/password', {
          currentPassword: PASSWORD,
          newPassword: 'new-password1',
        })
        .expect(200);
      await api(other).get('/users/me').expect(401);
      await api(user).post('/auth/logout').expect(200);
      await api(user).get('/users/me').expect(401);
    });
  });

  describe('contacts', () => {
    it('adds, accepts, searches and pins contacts', async () => {
      await api(ann).post('/contacts', { username: 'bob' }).expect(201);
      const incoming = await api(bob).get('/friends/requests').expect(200);
      expect(incoming.body[0].sender.username).toBe('ann');
      // adding back accepts the waiting request
      await api(bob).post('/contacts', { username: 'ann' }).expect(201);
      await api(ann).post('/friends/request', { receiverUsername: 'cat' });
      const [req] = (await api(cat).get('/friends/requests')).body;
      await api(cat)
        .post('/friends/respond', { requestId: req.id, accept: true })
        .expect(200);
      await api(ann)
        .put(`/contacts/${cat.id}/pin`, { pinned: true })
        .expect(200);
      const list = await api(ann).get('/contacts').expect(200);
      expect(list.body.map((c: any) => c.username)).toEqual(['cat', 'bob']);
      expect(list.body[0]).not.toHaveProperty('email');
      expect(list.body[0]).not.toHaveProperty('password');
      const friends = await api(ann).get('/friends').expect(200);
      expect(friends.body[0]).not.toHaveProperty('password');
      const found = await api(ann).get('/contacts/search?q=bo').expect(200);
      expect(found.body.contacts).toHaveLength(1);
    });

    it('allows re-sending after a rejection, but not at once', async () => {
      await api(bob).post('/contacts', { username: 'cat' }).expect(201);
      const [req] = (await api(cat).get('/friends/requests')).body;
      await api(cat).post('/friends/respond', {
        requestId: req.id,
        accept: false,
      });
      // asking again straight away is refused
      await api(bob).post('/contacts', { username: 'cat' }).expect(400);
      await prisma.friendRequest.updateMany({
        where: { id: req.id },
        data: { updatedAt: new Date(Date.now() - 25 * 3600_000) },
      });
      await api(bob).post('/contacts', { username: 'cat' }).expect(201);
    });

    it('blocks, unblocks and removes', async () => {
      const dan = await createUser('dan');
      await api(ann).post(`/contacts/block/${dan.id}`).expect(200);
      await api(dan).post('/contacts', { username: 'ann' }).expect(400);
      expect((await api(ann).get('/contacts/blocked')).body).toHaveLength(1);
      await api(ann).post(`/contacts/unblock/${dan.id}`).expect(200);
      await api(dan).post('/contacts', { username: 'ann' }).expect(201);
      await api(ann).post('/contacts', { username: 'dan' }).expect(201);
      await api(ann).delete(`/contacts/${dan.id}`).expect(200);
    });
  });

  describe('chats', () => {
    let chatId: number;

    it('opens a chat, with presence and typing', async () => {
      const chat = await api(ann).post('/chats', { userId: bob.id });
      expect(chat.status).toBe(201);
      chatId = chat.body.id;
      const bobSocket = await connect(bob);
      const online = next(bobSocket, 'user:online');
      const annSocket = await connect(ann);
      expect((await online).userId).toBe(ann.id);
      const list = await api(bob).get('/users/online').expect(200);
      expect(list.body.map((u: any) => u.id)).toContain(ann.id);

      const typing = next(bobSocket, 'message:typing');
      annSocket.emit('message:typing', { chatId, typing: true });
      expect((await typing).userId).toBe(ann.id);
      const offline = next(bobSocket, 'user:offline');
      annSocket.disconnect();
      await offline;
      bobSocket.disconnect();
    });

    it('rejects sockets without a session', async () => {
      await expect(connect({ ...ann, token: 'nope' })).rejects.toThrow();
    });

    it('lists chats and sets per-user flags', async () => {
      await api(ann).put(`/chats/${chatId}/pin`).expect(200);
      await api(ann).put(`/chats/${chatId}/mute`).expect(200);
      await api(ann).post(`/chats/${chatId}/archive`).expect(200);
      const [chat] = (await api(ann).get('/chats').expect(200)).body;
      expect(chat.me).toMatchObject({
        pinned: true,
        muted: true,
        archived: true,
      });
      await api(bob).post(`/chats/${chatId}/read`).expect(200);
      await api(cat).post(`/chats/${chatId}/read`).expect(404);
      await api(ann)
        .post(`/chats/${chatId}/ephemeral`, { seconds: 60 })
        .expect(200);
      await api(ann).get(`/search?q=bob`).expect(200);
    });

    it('starts, answers and ends calls', async () => {
      const call = await api(ann)
        .post('/calls/video', { conversationId: chatId })
        .expect(201);
      await api(bob)
        .post('/calls/voice', { conversationId: chatId })
        .expect(400);
      await api(ann).post(`/calls/${call.body.id}/answer`).expect(403);
      await api(bob).post(`/calls/${call.body.id}/answer`).expect(200);
      const bobSocket = await connect(bob);
      const annSocket = await connect(ann);
      const signal = next(bobSocket, 'call:signal');
      annSocket.emit('call:signal', { callId: call.body.id, data: 'offer' });
      expect((await signal).data).toBe('offer');
      annSocket.disconnect();
      bobSocket.disconnect();
      await api(ann).post(`/calls/${call.body.id}/end`).expect(200);
      const second = await api(ann).post('/calls/voice', {
        conversationId: chatId,
      });
      await api(bob).post(`/calls/${second.body.id}/reject`).expect(200);
      expect((await api(bob).get('/calls')).body).toHaveLength(2);
      await api(bob).get('/calls/ice-servers').expect(200);
    });

    it('ends a call both sides have abandoned', async () => {
      const call = await api(ann)
        .post('/calls/voice', { conversationId: chatId })
        .expect(201);
      await api(bob).post(`/calls/${call.body.id}/answer`).expect(200);
      const calls = app.get(CallsService);
      await calls.expireAbandoned();
      await api(ann)
        .post('/calls/voice', { conversationId: chatId })
        .expect(400);
      const bobSocket = await connect(bob);
      const ended = next(bobSocket, 'call:update');
      await calls.expireAbandoned(Date.now() + ABANDON_TIMEOUT_MS + 1);
      expect(await ended).toMatchObject({ id: call.body.id, status: 'ENDED' });
      bobSocket.disconnect();
    });
  });

  describe('groups', () => {
    it('manages members, roles, muting, removal and deletion', async () => {
      await api(ann)
        .post('/groups', { memberIds: [999999] })
        .expect(400);
      const res = await api(ann)
        .post('/groups', { memberIds: [bob.id] })
        .expect(201);
      const g = `/groups/${res.body.id}`;
      await api(bob).post(`${g}/participants`, { userId: cat.id }).expect(403);
      await api(ann).post(`${g}/participants`, { userId: cat.id }).expect(201);
      // names and pictures are encrypted between members: the server takes none
      await api(ann)
        .post('/groups', { name: 'Team', memberIds: [bob.id] })
        .expect(400);
      expect(res.body.name).toBeUndefined();
      await api(ann).post(`${g}/admins/${bob.id}`).expect(200);
      await api(ann).delete(`${g}/admins/${bob.id}`).expect(200);
      await api(bob).post(`${g}/mute/${bob.id}`).expect(200);
      await api(bob).post(`${g}/unmute/${bob.id}`).expect(200);
      await api(bob).post(`${g}/mute/${cat.id}`).expect(403);
      await api(bob).delete(`${g}/participants/${cat.id}`).expect(403);
      await api(ann).delete(`${g}/participants/${cat.id}`).expect(200);
      await api(cat).get(`/chats/${res.body.id}`).expect(404);
      // the owner leaving hands the group to someone else
      await api(ann).delete(`${g}/participants/${ann.id}`).expect(200);
      const chat = await api(bob).get(`/chats/${res.body.id}`);
      expect(chat.body.me.role).toBe('OWNER');
      await api(bob).delete(g).expect(200);
    });
  });

  describe('stories and notifications', () => {
    it('shares a story with chosen contacts', async () => {
      const body = {
        ciphertext: b64('story'),
        iv: b64('iv'),
        signature: b64('signature'),
        keys: [ann, bob].map((u) => ({ userId: u.id, wrappedKey: 'sealed' })),
      };
      await api(ann).post('/status', body).expect(400);
      await api(ann).put('/mls/identity', account('ann')).expect(200);
      const res = await api(ann).post('/status', body).expect(201);
      const seen = await api(bob).get('/status').expect(200);
      expect(seen.body).toHaveLength(1);
      expect(seen.body[0]).toMatchObject({ key: { wrappedKey: 'sealed' } });
      expect(seen.body[0].user.identityKey).toBe(b64('ann'));
      expect((await api(cat).get('/status')).body).toHaveLength(0);
      await api(bob).post(`/status/${res.body.id}/view`).expect(200);
      const mine = await api(ann).get('/status');
      expect(mine.body[0].views).toHaveLength(1);
      expect(mine.body[0].views[0]).toMatchObject({
        userId: bob.id,
        likedAt: null,
        user: { id: bob.id },
      });

      const like = (who: typeof bob, liked: boolean) =>
        api(who).put(`/status/${res.body.id}/like`, { liked });
      await like(bob, true).expect(200);
      expect((await api(bob).get('/status')).body[0]).toMatchObject({
        liked: true,
        views: [],
      });
      expect(
        (await api(ann).get('/status')).body[0].views[0].likedAt,
      ).toBeTruthy();
      await like(bob, false).expect(200);
      expect((await api(bob).get('/status')).body[0].liked).toBe(false);
      await like(ann, true).expect(400);
      await like(cat, true).expect(404);
      await api(bob).delete(`/status/${res.body.id}`).expect(404);
      await api(ann).delete(`/status/${res.body.id}`).expect(200);
    });

    it('lists notifications and marks them read', async () => {
      const list = await api(bob).get('/notifications').expect(200);
      expect(list.body.unread).toBeGreaterThan(0);
      await api(bob).post('/notifications/read', {}).expect(200);
      expect((await api(bob).get('/notifications')).body.unread).toBe(0);
      const sub = {
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
        p256dh: 'a',
        auth: 'b',
      };
      await api(bob).post('/notifications/push-subscription', sub).expect(201);
      await api(bob)
        .delete('/notifications/push-subscription', {
          endpoint: sub.endpoint,
        })
        .expect(200);
      await api(bob).get('/notifications/vapid-public-key').expect(200);
    });

    it('deletes an account', async () => {
      // it takes the password, not just a session
      await api(cat).delete('/users').expect(400);
      await api(cat).delete('/users', { password: 'wrong' }).expect(400);
      await api(cat).delete('/users', { password: PASSWORD }).expect(200);
      await api(cat).get('/users/me').expect(401);
    });
  });

  describe('mls delivery', () => {
    let mia: User;
    let ned: User;
    let oz: User;
    let miaPhone: User;
    let groupId: number;
    const device = (name: string) => `${name}-device-0000000000`;

    /** Registers a device for the session behind `user`. */
    async function enrol(user: User, name: string, identityKey = name) {
      await api(user).put('/mls/identity', account(identityKey)).expect(200);
      await api(user)
        .post('/mls/devices', {
          id: device(name),
          name,
          signatureKey: b64(name),
        })
        .expect(201);
      await api(user)
        .post('/mls/key-packages', {
          packages: [b64(`${name}-1`)],
          lastResort: b64(`${name}-last`),
        })
        .expect(201);
    }

    const commit = (
      user: User,
      epoch: number,
      added: string[] = [],
      removed: string[] = [],
    ) =>
      api(user).post(`/mls/chats/${groupId}/commit`, {
        epoch,
        commit: b64(`commit ${epoch}`),
        welcome: added.length ? b64(`welcome ${epoch}`) : undefined,
        added: added.map(device),
        removed: removed.map(device),
      });
    const send = (user: User, epoch: number, text: string) =>
      api(user).post(`/mls/chats/${groupId}/messages`, {
        epoch,
        data: b64(text),
      });
    const state = async (user: User) =>
      (await api(user).get(`/mls/chats/${groupId}`).expect(200)).body;
    const inbox = async (user: User) =>
      (await api(user).get('/mls/sync').expect(200)).body.deliveries;
    const ack = async (user: User) => {
      const rows = await inbox(user);
      if (!rows.length) return;
      await api(user)
        .post('/mls/ack', {
          chats: [{ chatId: groupId, upTo: rows.at(-1).id }],
        })
        .expect(200);
    };
    const queued = () =>
      prisma.delivery.count({ where: { conversationId: groupId } });

    beforeAll(async () => {
      mia = await createUser('mia');
      ned = await createUser('ned');
      oz = await createUser('ozzy');
      for (const other of [ned, oz]) {
        await api(mia).post('/contacts', { username: other.username });
        await api(other).post('/contacts', { username: 'mia' });
      }
      const group = await api(mia)
        .post('/groups', { memberIds: [ned.id] })
        .expect(201);
      groupId = group.body.id;
    });

    it('registers devices against a published account key', async () => {
      await api(mia).get('/mls/sync').expect(403);
      await api(mia)
        .post('/mls/devices', {
          id: device('mia'),
          name: 'mia',
          signatureKey: b64('mia'),
        })
        .expect(400);
      await enrol(mia, 'mia');
      await enrol(ned, 'ned');
      // device ids cannot be claimed by someone else
      await api(oz).put('/mls/identity', account('oz'));
      await api(oz)
        .post('/mls/devices', {
          id: device('mia'),
          name: 'x',
          signatureKey: b64('mia'),
        })
        .expect(409);
      const list = await api(mia).get('/mls/devices').expect(200);
      expect(list.body).toMatchObject([{ id: device('mia'), current: true }]);
    });

    it('starts a group and welcomes the added device', async () => {
      expect(await state(mia)).toMatchObject({ epoch: 0, exists: false });
      const claimed = await api(mia)
        .post(`/mls/chats/${groupId}/claim`, { deviceIds: [device('ned')] })
        .expect(200);
      expect(claimed.body[0].keyPackage).toBe(b64('ned-1'));
      // prekeys are handed out only for devices that actually need adding
      const refused = await api(mia)
        .post(`/mls/chats/${groupId}/claim`, { deviceIds: [device('nobody')] })
        .expect(200);
      expect(refused.body).toEqual([]);
      const res = await commit(mia, 0, ['ned']).expect(200);
      expect(res.body.epoch).toBe(1);
      expect(await inbox(mia)).toEqual([]);
      expect(await inbox(ned)).toMatchObject([{ kind: 'WELCOME', epoch: 1 }]);
      await ack(ned);
      expect(await queued()).toBe(0);
      // the one-time prekey is gone; the last resort one is reused
      const left = await api(ned).get('/mls/key-packages').expect(200);
      expect(left.body).toEqual({ available: 0, lastResort: true });
    });

    it('relays messages and deletes them once delivered', async () => {
      const bell = await connect(ned);
      const update = next(bell, 'mls:update');
      await send(mia, 1, 'hello').expect(201);
      expect((await update).chatId).toBe(groupId);
      bell.disconnect();
      await send(mia, 0, 'old').expect(400);
      expect(await inbox(mia)).toEqual([]);
      expect(await inbox(ned)).toMatchObject([
        { kind: 'MESSAGE', data: b64('hello') },
      ]);
      expect(await queued()).toBe(1);
      await ack(ned);
      expect(await queued()).toBe(0);
      await send(oz, 1, 'outsider').expect(403);
    });

    it('shares uploads only with the conversations they were sent to', async () => {
      const up = await api(mia)
        .post('/media/upload')
        .attach('file', Buffer.from('cipher-bytes'), 'blob')
        .attach('preview', Buffer.from('thumb'), 'preview')
        .expect(201);
      const id = up.body.id;
      await api(ned).get(`/media/${id}/download`).expect(404);
      await api(ned)
        .post(`/mls/chats/${groupId}/messages`, {
          epoch: 1,
          data: b64('steal'),
          mediaIds: [id],
        })
        .expect(404);
      await api(mia)
        .post(`/mls/chats/${groupId}/messages`, {
          epoch: 1,
          data: b64('photo'),
          notify: true,
          mediaIds: [id],
        })
        .expect(201);
      const file = await api(ned).get(`/media/${id}/download`).expect(200);
      expect(Buffer.from(file.body).toString()).toBe('cipher-bytes');
      await api(ned).get(`/media/${id}/preview`).expect(200);
      await api(oz).get(`/media/${id}/download`).expect(404);
      await api(ned).delete(`/mls/chats/${groupId}/media/${id}`).expect(200);
      await api(ned).get(`/media/${id}/download`).expect(200);
      await api(mia).delete(`/mls/chats/${groupId}/media/${id}`).expect(200);
      await api(ned).get(`/media/${id}/download`).expect(404);
      await ack(ned);
    });

    it('stops messages between people who blocked each other', async () => {
      const direct = await api(mia).post('/chats', { userId: ned.id });
      const path = `/mls/chats/${direct.body.id}/commit`;
      const body = { epoch: 0, commit: b64('c'), added: [], removed: [] };
      await api(ned).post(`/contacts/block/${mia.id}`).expect(200);
      await api(mia).post(path, body).expect(403);
      await api(ned).post(`/contacts/unblock/${mia.id}`);
      await api(mia).post('/contacts', { username: 'ned' });
      await api(ned).post('/contacts', { username: 'mia' });
      await api(mia).post(path, body).expect(200);
    });

    it('accepts one commit per epoch', async () => {
      const results = await Promise.all([commit(mia, 1), commit(ned, 1)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      await send(mia, 1, 'stale').expect(409);
      await ack(mia);
      await ack(ned);
      expect((await state(mia)).epoch).toBe(2);
    });

    it('lists a second device as missing until someone adds it', async () => {
      const login = await api()
        .post('/auth/login', { email: mia.email, password: PASSWORD })
        .expect(200);
      miaPhone = { ...mia, token: login.body.accessToken };
      await enrol(miaPhone, 'phone', 'mia');
      expect((await state(ned)).missing).toEqual([
        { deviceId: device('phone'), userId: mia.id },
      ]);
      expect((await state(miaPhone)).joined).toBe(false);
      await commit(ned, 2, ['phone']).expect(200);
      await ack(mia);
      expect(await inbox(miaPhone)).toMatchObject([{ kind: 'WELCOME' }]);
      await ack(miaPhone);
    });

    it('lets nobody evict a member who is still in the chat', async () => {
      await commit(ned, 3, [], ['phone']).expect(403);
    });

    it('revokes a device and requires the group to rotate it out', async () => {
      await api(mia)
        .delete(`/mls/devices/${device('phone')}`)
        .expect(200);
      // refused in a way that tells it to erase itself, however late it calls
      const refused = await api(miaPhone).get('/mls/sync').expect(401);
      expect(refused.body.message).toBe('DEVICE_REMOVED');
      expect((await state(ned)).stale).toEqual([
        { deviceId: device('phone'), userId: mia.id },
      ]);
      await send(ned, 3, 'too early').expect(409);
      await commit(ned, 3, [], ['phone']).expect(200);
      await send(ned, 4, 'now fine').expect(201);
      await ack(mia);
    });

    it('re-adds a device that lost its state', async () => {
      await api(ned).post(`/mls/chats/${groupId}/resync`).expect(200);
      expect((await state(ned)).joined).toBe(false);
      await commit(ned, 4).expect(403);
      await commit(mia, 4, ['ned'], ['ned']).expect(200);
      expect((await inbox(ned)).at(-1)).toMatchObject({ kind: 'WELCOME' });
      expect((await state(ned)).joined).toBe(true);
      await ack(ned);
      await ack(mia);
    });

    it('requires an update after someone leaves the chat', async () => {
      await api(ned)
        .delete(`/groups/${groupId}/participants/${ned.id}`)
        .expect(200);
      await send(mia, 5, 'still keyed to ned').expect(409);
      expect(await inbox(ned)).toEqual([]);
      await commit(mia, 5, [], ['ned']).expect(200);
      await send(mia, 6, 'alone').expect(201);
    });

    it('publishes every account key in an append-only log', async () => {
      const read = async (from: number) =>
        (await api(ned).get(`/mls/log?from=${from}`).expect(200)).body;
      const before = await read(0);
      expect(before.entries).toHaveLength(before.size);
      expect(before.entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ userId: ned.id, key: b64('ned') }),
        ]),
      );
      const root = (entries: any[]) =>
        treeRoot(entries.map(leafHash)).toString('base64');
      expect(root(before.entries)).toBe(before.root);
      // saving the same key again adds nothing; a new one is appended
      await api(ned).put('/mls/identity', account('ned')).expect(200);
      expect((await read(0)).size).toBe(before.size);
      const cat = await createUser('kit');
      await api(cat).put('/mls/identity', account('kit')).expect(200);
      const after = await read(before.size);
      expect(after.entries).toEqual([
        { index: before.size, userId: cat.id, key: b64('kit') },
      ]);
      expect(root([...before.entries, ...after.entries])).toBe(after.root);
    });

    it('relays a linking request only within one account', async () => {
      const login = await api()
        .post('/auth/login', { email: mia.email, password: PASSWORD })
        .expect(200);
      const fresh = { ...mia, token: login.body.accessToken as string };
      const made = await api(fresh)
        .post('/mls/links', { publicKey: b64('new'), proof: b64('proof') })
        .expect(201);
      const id = made.body.id as string;
      // an unregistered session can ask, but cannot approve
      await api(fresh).get('/mls/links').expect(403);
      expect((await api(ned).get('/mls/links').expect(200)).body).toEqual([]);
      await api(ned)
        .post(`/mls/links/${id}/bundle`, { bundle: 'x' })
        .expect(404);
      expect((await api(mia).get('/mls/links').expect(200)).body).toEqual([
        { id, publicKey: b64('new'), proof: b64('proof') },
      ]);
      expect((await api(fresh).get(`/mls/links/${id}`)).body).toEqual({
        bundle: null,
      });
      await api(mia)
        .post(`/mls/links/${id}/bundle`, { bundle: 'sealed' })
        .expect(200);
      // only whoever asked can collect it, and only once
      await api(mia).get(`/mls/links/${id}`).expect(404);
      expect((await api(fresh).get(`/mls/links/${id}`)).body).toEqual({
        bundle: 'sealed',
      });
      await api(fresh).get(`/mls/links/${id}`).expect(404);
    });

    it('tells the account when another device is added', async () => {
      await enrol(oz, 'oz2', 'oz');
      const login = await api()
        .post('/auth/login', { email: oz.email, password: PASSWORD })
        .expect(200);
      await api({ ...oz, token: login.body.accessToken })
        .post('/mls/devices', {
          id: device('oz-tablet'),
          name: 'tablet',
          signatureKey: b64('oz-tablet'),
        })
        .expect(201);
      const { body } = await api(oz).get('/notifications').expect(200);
      expect(body.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: 'DEVICE', data: { name: 'tablet' } }),
        ]),
      );
    });

    it('revokes every device when the account key is replaced', async () => {
      const res = await api(mia)
        .put('/mls/identity', account('mia-2'))
        .expect(200);
      expect(res.body.replaced).toBe(true);
      await api(mia).get('/mls/sync').expect(403);
      await enrol(mia, 'fresh', 'mia-2');
      expect(await state(mia)).toMatchObject({ exists: false });
      await commit(mia, 0).expect(200);
      await send(mia, 1, 'again').expect(201);
    });
  });

  describe('profile pictures', () => {
    it('signs uploads only for signed-in people, once storage is set up', async () => {
      await request(app.getHttpServer())
        .post('/media/picture-signature')
        .expect(401);
      await api(ann).post('/media/picture-signature').expect(503);
    });
  });

  describe('group calls', () => {
    let people: User[];
    let gus: User;
    let hal: User;
    let ivy: User;
    let chatId: number;
    let direct: number;
    const device = (user: User) => `call-device-${user.username}-0000000000`;
    const call = (user: User, id: number, action: string, body?: object) =>
      api(user).post(`/calls/group/${id}/${action}`, body);
    const offer = (kinds = ['audio', 'video']) => ({
      sdp: 'offer',
      tracks: kinds.map((kind, i) => ({ mid: String(i), kind })),
    });
    const start = async (user: User, type = 'VIDEO') =>
      (
        await api(user)
          .post('/calls/group', { conversationId: chatId, type })
          .expect(201)
      ).body;
    /** Joins, sends and reports the connection up. */
    const take = async (user: User, id: number) => {
      await call(user, id, 'join').expect(200);
      await call(user, id, 'publish', offer()).expect(200);
      await call(user, id, 'ready').expect(204);
    };
    const flowing = () =>
      [...sfu.open.values()].reduce((n, m) => n + m.size, 0);
    const active = async (user: User) =>
      (await api(user).get('/calls/group').expect(200)).body;
    const calls = () => app.get(GroupCallsService);

    beforeAll(async () => {
      people = [];
      for (const name of ['gus', 'hal', 'ivy']) {
        const user = await createUser(name);
        await api(user).put('/mls/identity', account(name)).expect(200);
        await api(user)
          .post('/mls/devices', {
            id: device(user),
            name,
            signatureKey: b64(name),
          })
          .expect(201);
        people.push(user);
      }
      [gus, hal, ivy] = people;
      for (const other of [hal, ivy]) {
        await api(gus).post('/contacts', { username: other.username });
        await api(other).post('/contacts', { username: 'gus' });
      }
      chatId = (
        await api(gus)
          .post('/groups', { memberIds: [hal.id, ivy.id] })
          .expect(201)
      ).body.id;
      direct = (await api(gus).post('/chats', { userId: hal.id }).expect(201))
        .body.id;
    });

    it('rings a group once and lets only members take part', async () => {
      await api(gus)
        .post('/calls/group', { conversationId: direct, type: 'VOICE' })
        .expect(400);
      const halSocket = await connect(hal);
      const ring = next(halSocket, 'call:group');
      const first = await start(gus);
      expect(await ring).toMatchObject({ id: first.id, status: 'RINGING' });
      halSocket.disconnect();
      expect((await start(hal)).id).toBe(first.id);
      await call(ann, first.id, 'join').expect(404);
      // the one-to-one routes do not reach group calls
      await api(gus).post(`/calls/${first.id}/end`).expect(404);
      await call(gus, first.id, 'publish', offer()).expect(400);
      await call(gus, first.id, 'join').expect(200);
      await call(gus, first.id, 'leave').expect(204);
      const [record] = (await api(hal).get('/calls').expect(200)).body;
      expect(record).toMatchObject({ id: first.id, status: 'MISSED' });
      expect(record.peer).toBeUndefined();
      const second = await start(gus);
      await calls().sweep(Date.now() + 61_000);
      expect(second.id).not.toBe(first.id);
      expect(await active(gus)).toEqual([]);
    });

    it('connects participants to each other and cuts off leavers', async () => {
      const { id } = await start(gus);
      await take(gus, id);
      // nothing to receive yet
      expect((await call(gus, id, 'subscribe').expect(200)).body).toEqual({
        tracks: [],
      });
      await take(hal, id);
      expect((await active(gus))[0]).toMatchObject({ status: 'ONGOING' });
      // someone in a group call is busy for a one-to-one call
      await api(gus)
        .post('/calls/voice', { conversationId: direct })
        .expect(400);
      const got = (await call(gus, id, 'subscribe').expect(200)).body;
      expect(got.sdp).toBe('sfu-offer');
      expect(got.tracks).toMatchObject([
        { userId: hal.id, kind: 'audio', deviceId: device(hal) },
        { userId: hal.id, kind: 'video', deviceId: device(hal) },
      ]);
      expect(got.tracks[0]).not.toHaveProperty('sessionId');
      await api(gus)
        .put(`/calls/group/${id}/answer`, { sdp: 'browser-answer' })
        .expect(204);
      expect(sfu.answers).toContain('browser-answer');
      expect(
        (await call(gus, id, 'subscribe').expect(200)).body.tracks,
      ).toEqual([]);
      await call(hal, id, 'subscribe').expect(200);
      expect(flowing()).toBe(8);
      await call(hal, id, 'leave').expect(204);
      // neither hal's own tracks nor gus's copies of them are left
      expect(flowing()).toBe(2);
      await call(hal, id, 'subscribe').expect(400);
      await call(gus, id, 'leave').expect(204);
      expect(flowing()).toBe(0);
      expect(await active(gus)).toEqual([]);
    });

    it('checks what it is asked to send, and how many may join', async () => {
      const { id } = await start(gus, 'VOICE');
      await call(gus, id, 'join').expect(200);
      await call(gus, id, 'publish', offer()).expect(400);
      await call(gus, id, 'publish', {
        sdp: 'offer',
        tracks: [{ mid: '../x', kind: 'audio' }],
      }).expect(400);
      await call(gus, id, 'publish', offer(['audio'])).expect(200);
      const limits = jest
        .spyOn(calls(), 'limits', 'get')
        .mockReturnValue({ participants: 1, minutes: 120 });
      await call(hal, id, 'join').expect(409);
      limits.mockRestore();
      await call(hal, id, 'join').expect(200);
      await calls().sweep(Date.now() + 121 * 60_000);
      expect(flowing()).toBe(0);
      expect(await active(gus)).toEqual([]);
    });

    it('does not wait on the media server to let people hang up', async () => {
      const { id } = await start(gus);
      await take(gus, id);
      await take(hal, id);
      await call(gus, id, 'subscribe').expect(200);
      sfu.silent = true;
      await call(gus, id, 'leave').expect(204);
      await call(hal, id, 'leave').expect(204);
      sfu.silent = false;
      expect(await active(gus)).toEqual([]);
      const again = await start(gus, 'VOICE');
      expect(again).toMatchObject({ type: 'VOICE', participants: [] });
      expect(again.id).not.toBe(id);
      await calls().sweep(Date.now() + 61_000);
    });

    it('drops those removed from the group, and the vanished', async () => {
      const { id } = await start(gus);
      for (const user of people) await take(user, id);
      for (const user of people) await call(user, id, 'subscribe').expect(200);
      expect(flowing()).toBe(18);
      await api(gus)
        .delete(`/groups/${chatId}/participants/${ivy.id}`)
        .expect(200);
      await calls().sweep();
      expect(flowing()).toBe(8);
      await call(ivy, id, 'join').expect(404);
      await calls().sweep(Date.now() + ABANDON_TIMEOUT_MS + 1);
      expect(flowing()).toBe(0);
      expect(await active(gus)).toEqual([]);
    });
  });
});
