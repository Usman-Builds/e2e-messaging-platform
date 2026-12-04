import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { currentStep, totpCode } from '../src/modules/auth/totp';
import {
  ABANDON_TIMEOUT_MS,
  CallsService,
} from '../src/modules/calls/calls.service';
import { SchedulerService } from '../src/modules/scheduler/scheduler.module';
import { PrismaService } from '../src/prisma/prisma.service';

interface User {
  id: number;
  token: string;
  email: string;
  username: string;
}

const b64 = (s: string) => Buffer.from(s).toString('base64');
const payload = (text: string, keyVersion = 1) => ({
  ciphertext: b64(text),
  iv: b64('123456789012'),
  keyVersion,
});
const identity = (name: string) => ({
  publicKey: `{"kty":"EC","x":"${name}"}`,
  encryptedPrivateKey: b64('private'),
  privateKeyIv: b64('123456789012'),
  privateKeySalt: b64('salt'),
});
const wrapped = (...users: User[]) =>
  users.map((u) => ({ userId: u.id, wrappedKey: b64('key'), iv: b64('iv') }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Privy API', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let scheduler: SchedulerService;
  let url: string;
  let ann: User;
  let bob: User;
  let cat: User;
  const sockets: Socket[] = [];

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
      .post('/auth/register', { name, email, password: 'password123' })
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
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      logger: ['error'],
    });
    setupApp(app);
    await app.listen(0);
    url = (await app.getUrl()).replace('[::1]', 'localhost');
    prisma = app.get(PrismaService);
    scheduler = app.get(SchedulerService);
    await prisma.conversation.deleteMany();
    await prisma.user.deleteMany();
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
        .post('/auth/login', { email: user.email, password: 'password123' })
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

    it('revokes sessions on logout and password change', async () => {
      const user = await createUser('lou');
      const second = await api()
        .post('/auth/login', { email: user.email, password: 'password123' })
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
          currentPassword: 'password123',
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

    it('allows re-sending after a rejection', async () => {
      await api(bob).post('/contacts', { username: 'cat' }).expect(201);
      const [req] = (await api(cat).get('/friends/requests')).body;
      await api(cat).post('/friends/respond', {
        requestId: req.id,
        accept: false,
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
    let messageId: number;

    it('opens a chat and exchanges keys', async () => {
      const chat = await api(ann).post('/chats', { userId: bob.id });
      expect(chat.status).toBe(201);
      chatId = chat.body.id;
      await api(ann).put('/keys/me', identity('ann')).expect(200);
      const early = { conversationId: chatId, version: 1, keys: wrapped(ann) };
      await api(ann).post('/key-exchange/initiate', early).expect(400);
      await api(bob).put('/keys/me', identity('bob')).expect(200);
      await api(ann)
        .post('/key-exchange/initiate', { ...early, keys: wrapped(ann, bob) })
        .expect(201);
      await api(bob)
        .post('/key-exchange/confirm', { conversationId: chatId, version: 1 })
        .expect(200);
      const keys = await api(bob).get(`/key-exchange/${chatId}`).expect(200);
      expect(keys.body.keys).toHaveLength(1);
      await api(bob).get(`/keys/users/${ann.id}`).expect(200);
      await api(cat).get(`/key-exchange/${chatId}`).expect(404);
    });

    it('sends over REST and sockets with presence and typing', async () => {
      const bobSocket = await connect(bob);
      const online = next(bobSocket, 'user:online');
      const annSocket = await connect(ann);
      expect((await online).userId).toBe(ann.id);
      const list = await api(bob).get('/users/online').expect(200);
      expect(list.body.map((u: any) => u.id)).toContain(ann.id);

      const typing = next(bobSocket, 'message:typing');
      annSocket.emit('message:typing', { chatId, typing: true });
      expect((await typing).userId).toBe(ann.id);

      const received = next(bobSocket, 'message:receive');
      const notified = next(bobSocket, 'notification:new');
      const ack = await annSocket.emitWithAck('message:send', {
        chatId,
        ...payload('hi bob'),
      });
      expect(ack.ok).toBe(true);
      messageId = ack.data.id;
      expect((await received).ciphertext).toBe(b64('hi bob'));
      await notified;

      const delivered = next(annSocket, 'message:delivered');
      bobSocket.emit('message:delivered', { messageIds: [messageId] });
      await delivered;
      const read = next(annSocket, 'message:read');
      bobSocket.emit('message:read', { chatId });
      expect((await read).messageIds).toContain(messageId);

      const bad = await annSocket.emitWithAck('message:send', { chatId });
      expect(bad.ok).toBe(false);
      const offline = next(bobSocket, 'user:offline');
      annSocket.disconnect();
      await offline;
      bobSocket.disconnect();
    });

    it('rejects sockets without a session', async () => {
      await expect(connect({ ...ann, token: 'nope' })).rejects.toThrow();
    });

    it('replies, reacts, pins, stars and forwards', async () => {
      const reply = await api(bob)
        .post(`/chats/${chatId}/messages/${messageId}/reply`, payload('yo'))
        .expect(201);
      expect(reply.body.replyTo.id).toBe(messageId);
      const base = `/chats/${chatId}/messages/${messageId}`;
      const reacted = await api(bob)
        .post(`${base}/reaction`, { emoji: '👍' })
        .expect(201);
      expect(reacted.body.reactions).toHaveLength(1);
      await api(bob).delete(`${base}/reaction`, { emoji: '👍' }).expect(200);
      await api(bob).post(`/messages/${messageId}/pin`).expect(200);
      await api(bob).post(`/messages/${messageId}/star`).expect(200);
      expect((await api(bob).get(`/chats/${chatId}/pins`)).body).toHaveLength(
        1,
      );
      expect((await api(bob).get('/messages/starred')).body).toHaveLength(1);
      expect((await api(ann).get('/messages/starred')).body).toHaveLength(0);
      const forwarded = await api(ann)
        .post(`${base}/forward`, { targets: [{ chatId, ...payload('fwd') }] })
        .expect(201);
      expect(forwarded.body[0].forwarded).toBe(true);
      await api(cat).post(`/messages/${messageId}/star`).expect(404);
    });

    it('lists chats and history, and sets per-user flags', async () => {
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
      const page = await api(bob).get(`/chats/${chatId}/messages?take=2`);
      expect(page.body).toHaveLength(2);
      const older = await api(bob).get(
        `/chats/${chatId}/messages?before=${page.body[0].id}`,
      );
      expect(older.body).toHaveLength(1);
      await api(ann).get(`/search?q=bob`).expect(200);
    });

    it('deletes for me or for everyone', async () => {
      const path = `/chats/${chatId}/messages/${messageId}`;
      await api(bob).delete(`${path}?scope=everyone`).expect(403);
      await api(bob).delete(path).expect(200);
      const bobs = await api(bob).get(`/chats/${chatId}/messages`);
      expect(bobs.body.map((m: any) => m.id)).not.toContain(messageId);
      await api(ann).delete(`${path}?scope=everyone`).expect(200);
      const anns = await api(ann).get(`/chats/${chatId}/messages`);
      const gone = anns.body.find((m: any) => m.id === messageId);
      expect(gone).toMatchObject({ deleted: true, ciphertext: null });
    });

    it('releases scheduled messages and expires disappearing ones', async () => {
      const later = new Date(Date.now() + 1000).toISOString();
      const res = await api(ann)
        .post(`/chats/${chatId}/schedule`, {
          ...payload('later'),
          scheduledFor: later,
        })
        .expect(201);
      expect(res.body.sentAt).toBeNull();
      expect(
        (await api(ann).get(`/chats/${chatId}/schedule`)).body,
      ).toHaveLength(1);
      const hidden = await api(bob).get(`/chats/${chatId}/messages`);
      expect(hidden.body.map((m: any) => m.id)).not.toContain(res.body.id);

      await api(ann)
        .post(`/chats/${chatId}/ephemeral`, { seconds: 1 })
        .expect(200);
      await sleep(1200);
      await scheduler.tick();
      const shown = await api(bob).get(`/chats/${chatId}/messages`);
      expect(shown.body.map((m: any) => m.id)).toContain(res.body.id);
      await sleep(1200);
      await scheduler.tick();
      expect(
        await prisma.message.findUnique({ where: { id: res.body.id } }),
      ).toBeNull();
      await api(ann).post(`/chats/${chatId}/ephemeral`, { seconds: null });
    });

    it('shares encrypted media only with chat members', async () => {
      const up = await api(ann)
        .post('/media/upload')
        .attach('file', Buffer.from('cipher-bytes'), 'blob')
        .attach('preview', Buffer.from('thumb'), 'preview')
        .expect(201);
      const id = up.body.id;
      await api(bob).get(`/media/${id}/download`).expect(404);
      await api(ann)
        .post(`/chats/${chatId}/messages`, {
          ...payload('photo'),
          type: 'IMAGE',
          mediaIds: [id],
        })
        .expect(201);
      const file = await api(bob).get(`/media/${id}/download`).expect(200);
      expect(Buffer.from(file.body).toString()).toBe('cipher-bytes');
      await api(bob).get(`/media/${id}/preview`).expect(200);
      await api(cat).get(`/media/${id}/download`).expect(404);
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

    it('stops messages after a block', async () => {
      await api(bob).post(`/contacts/block/${ann.id}`).expect(200);
      await api(ann)
        .post(`/chats/${chatId}/messages`, payload('hello?'))
        .expect(403);
      await api(bob).post(`/contacts/unblock/${ann.id}`);
      await api(ann).post('/contacts', { username: 'bob' });
      await api(bob).post('/contacts', { username: 'ann' });
    });
  });

  describe('groups', () => {
    let groupId: number;

    it('creates a group and initiates its key', async () => {
      await api(ann)
        .post('/groups', { name: 'x', memberIds: [999999] })
        .expect(400);
      const res = await api(ann)
        .post('/groups', { name: 'Team', memberIds: [bob.id] })
        .expect(201);
      groupId = res.body.id;
      await api(ann)
        .post('/key-exchange/initiate', {
          conversationId: groupId,
          version: 1,
          keys: wrapped(ann, bob),
        })
        .expect(201);
      await api(bob)
        .post(`/chats/${groupId}/messages`, payload('hi all'))
        .expect(201);
    });

    it('forces a new key when membership changes', async () => {
      await api(cat).put('/keys/me', identity('cat')).expect(200);
      await api(bob)
        .post(`/groups/${groupId}/participants`, { userId: cat.id })
        .expect(403);
      await api(ann)
        .post(`/groups/${groupId}/participants`, { userId: cat.id })
        .expect(201);
      await api(ann)
        .post(`/chats/${groupId}/messages`, payload('stale'))
        .expect(409);
      const rotation = {
        conversationId: groupId,
        version: 2,
        keys: wrapped(ann, bob, cat),
      };
      await api(ann).post('/key-exchange/rotate', rotation).expect(201);
      await api(ann).post('/key-exchange/rotate', rotation).expect(409);
      await api(ann)
        .post(`/chats/${groupId}/messages`, payload('welcome', 2))
        .expect(201);
      // newcomers see nothing from before they joined
      const history = await api(cat).get(`/chats/${groupId}/messages`);
      expect(history.body).toHaveLength(1);
    });

    it('manages roles, muting, removal and deletion', async () => {
      const g = `/groups/${groupId}`;
      await api(ann).put(g, { description: 'About' }).expect(200);
      await api(ann).post(`${g}/admins/${bob.id}`).expect(200);
      await api(ann).delete(`${g}/admins/${bob.id}`).expect(200);
      await api(bob).post(`${g}/mute/${bob.id}`).expect(200);
      await api(bob).post(`${g}/unmute/${bob.id}`).expect(200);
      await api(bob).post(`${g}/mute/${cat.id}`).expect(403);
      await api(bob).delete(`${g}/participants/${cat.id}`).expect(403);
      await api(ann).delete(`${g}/participants/${cat.id}`).expect(200);
      await api(cat).get(`/chats/${groupId}`).expect(404);
      // the owner leaving hands the group to someone else
      await api(ann).delete(`${g}/participants/${ann.id}`).expect(200);
      const chat = await api(bob).get(`/chats/${groupId}`);
      expect(chat.body.me.role).toBe('OWNER');
      await api(bob).delete(g).expect(200);
    });
  });

  describe('stories and notifications', () => {
    it('shares a story with chosen contacts', async () => {
      const body = { ciphertext: b64('story'), iv: b64('iv') };
      const res = await api(ann)
        .post('/status', { ...body, keys: wrapped(ann, bob) })
        .expect(201);
      const seen = await api(bob).get('/status').expect(200);
      expect(seen.body).toHaveLength(1);
      expect((await api(cat).get('/status')).body).toHaveLength(0);
      await api(bob).post(`/status/${res.body.id}/view`).expect(200);
      const mine = await api(ann).get('/status');
      expect(mine.body[0].views).toHaveLength(1);
      await api(bob).delete(`/status/${res.body.id}`).expect(404);
      await api(ann).delete(`/status/${res.body.id}`).expect(200);
    });

    it('lists notifications and marks them read', async () => {
      const list = await api(bob).get('/notifications').expect(200);
      expect(list.body.unread).toBeGreaterThan(0);
      await api(bob).post('/notifications/read', {}).expect(200);
      expect((await api(bob).get('/notifications')).body.unread).toBe(0);
      const sub = {
        endpoint: 'https://push.example.com/abc',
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

    it('rekeys chats when someone resets their identity', async () => {
      const res = await api(bob).put('/keys/me', identity('bob2')).expect(200);
      expect(res.body.replaced).toBe(true);
      const chats = await api(ann).get('/chats');
      expect(chats.body.some((c: any) => c.needsRekey)).toBe(true);
    });

    it('deletes an account', async () => {
      await api(cat).delete('/users').expect(200);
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
      await api(user)
        .put('/mls/identity', { identityKey: b64(identityKey), backup: 'x' })
        .expect(200);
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
        .post('/groups', { name: 'mls', memberIds: [ned.id] })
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
      await api(oz).put('/mls/identity', {
        identityKey: b64('oz'),
        backup: 'x',
      });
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
        .post('/auth/login', { email: mia.email, password: 'password123' })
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
      await api(miaPhone).get('/mls/sync').expect(401);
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

    it('revokes every device when the account key is replaced', async () => {
      const res = await api(mia)
        .put('/mls/identity', { identityKey: b64('mia-2'), backup: 'y' })
        .expect(200);
      expect(res.body.replaced).toBe(true);
      await api(mia).get('/mls/sync').expect(403);
      await enrol(mia, 'fresh', 'mia-2');
      expect(await state(mia)).toMatchObject({ exists: false });
      await commit(mia, 0).expect(200);
      await send(mia, 1, 'again').expect(201);
    });
  });
});
