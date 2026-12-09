/**
 * Drives the messaging engine against a running API. It creates accounts, so
 * point it at a throwaway database:
 *   PRIVY_TEST_API=http://localhost:4066 node --test test/messaging.integration.ts
 */
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { DeliveryApi } from "../src/lib/messaging/api.ts";
import { Messenger, type Options, WaitingError } from "../src/lib/messaging/engine.ts";
import { writeHistory } from "../src/lib/messaging/history.ts";
import { cleanDetails, supersedes } from "../src/lib/messaging/details.ts";
import { KeyLog } from "../src/lib/messaging/keylog.ts";
import { checkSafetyQr, safetyQr } from "../src/lib/messaging/trust.ts";
import { approveLink, formatCode, parseCode, requestLink, type Transfer } from "../src/lib/messaging/link.ts";
import { serverApi, type Request, type ServerApi } from "../src/lib/messaging/http.ts";
import { createIdentity, recoverIdentity, type Device } from "../src/lib/messaging/setup.ts";
import { importVaultKey, memoryStore, newVaultKey, Vault } from "../src/lib/messaging/vault.ts";
import { createKeyPackage, createDevice } from "../src/lib/mls/conversation.ts";
import { createAccountKey } from "../src/lib/mls/identity.ts";

const BASE = process.env.PRIVY_TEST_API ?? "http://localhost:4066";
const RUN = Date.now().toString(36).slice(-6);
const PASSPHRASE = "correct horse battery";
const CHEAP = { m: 1024, t: 1, p: 1 };

const http = (token?: string): Request =>
  async <T>(method: string, path: string, body?: unknown) => {
    const res = await fetch(BASE + path, {
      method: method.toUpperCase(),
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) {
      throw Object.assign(new Error(`${method} ${path}: ${data?.message}`), {
        status: res.status,
      });
    }
    return data as T;
  };

interface Person {
  id: number;
  email: string;
  username: string;
  token: string;
  request: Request;
}

async function account(name: string): Promise<Person> {
  const email = `${name}-${RUN}@example.com`;
  const username = `${name}_${RUN}`;
  const made = await http()<{ accessToken: string; user: { id: number } }>(
    "post",
    "/auth/register",
    { name, email, password: "river-lamp-42-cobalt" },
  );
  const request = http(made.accessToken);
  await request("post", "/users/username", { username });
  return { id: made.user.id, email, username, token: made.accessToken, request };
}

async function befriend(a: Person, b: Person) {
  await a.request("post", "/contacts", { username: b.username });
  await b.request("post", "/contacts", { username: a.username });
}

async function client(
  person: Person,
  make: (api: ServerApi) => Promise<Device>,
  wrap: (api: DeliveryApi) => DeliveryApi = (api) => api,
  request = person.request,
  options: Options = {},
) {
  const api = serverApi(request);
  const device = await make(api);
  const vault = new Vault(memoryStore(), await importVaultKey(newVaultKey()));
  const errors: unknown[] = [];
  const messenger = new Messenger(wrap(api.delivery), vault, device, {
    onError: (e) => errors.push(e),
    ...options,
  });
  await messenger.start("test device");
  return { person, api, device, vault, messenger, errors };
}

const fresh = (person: Person, wrap?: (api: DeliveryApi) => DeliveryApi) =>
  client(person, (api) => createIdentity(api, person.id, PASSPHRASE, CHEAP), wrap);

/** Another sign-in of the same person, recovering the account key. */
async function secondDevice(person: Person) {
  const session = await http()<{ accessToken: string }>("post", "/auth/login", {
    email: person.email,
    password: "river-lamp-42-cobalt",
  });
  return client(
    person,
    async (api) => recoverIdentity(await api.identity(), person.id, PASSPHRASE),
    undefined,
    http(session.accessToken),
  );
}

type Client = Awaited<ReturnType<typeof fresh>>;

const texts = async (c: Client, chat: number) =>
  (await c.messenger.messages(chat))
    .filter((m) => !m.notice && !m.deleted && m.status === "sent")
    .map((m) => m.content.text);
const say = (c: Client, chat: number, text: string) =>
  c.messenger.send(chat, { type: "TEXT", content: { text } });

let ann: Person, bob: Person, cat: Person, dan: Person, eve: Person;
let a: Client, b: Client, c: Client, d: Client;
let direct: number;
let group: number;

before(async () => {
  [ann, bob, cat, dan, eve] = await Promise.all(
    ["ann", "bob", "cat", "dan", "eve"].map(account),
  );
  for (const other of [bob, cat, dan, eve]) await befriend(ann, other);
  await befriend(bob, cat);
  [a, b, c, d] = await Promise.all([ann, bob, cat, dan].map((p) => fresh(p)));
  direct = (await ann.request<{ id: number }>("post", "/chats", { userId: bob.id })).id;
});

test("a first message creates the group and arrives", async () => {
  await say(a, direct, "hello bob");
  await b.messenger.sync();
  assert.deepEqual(await texts(b, direct), ["hello bob"]);
  const [received] = (await b.messenger.messages(direct)).filter((m) => !m.notice);
  assert.equal(received.senderId, ann.id);
  assert.equal((await b.messenger.summary(direct)).unread, 1);
  await b.messenger.markRead(direct, true);
  await a.messenger.sync();
  const [sent] = await a.messenger.messages(direct);
  assert.equal(sent.status, "sent");
  assert.ok(sent.receipts[0].deliveredAt && sent.receipts[0].readAt);
});

test("replies, reactions, pins and deletion travel inside the encryption", async () => {
  const [first] = await b.messenger.messages(direct).then((l) => l.filter((m) => !m.notice));
  await b.messenger.send(direct, { type: "TEXT", content: { text: "hi ann" }, replyTo: first.id });
  await b.messenger.react(direct, first.id, "👍", true);
  await b.messenger.pin(direct, first.id, true);
  await a.messenger.sync();
  let list = (await a.messenger.messages(direct)).filter((m) => !m.notice);
  assert.equal(list[1].replyTo?.content.text, "hello bob");
  assert.deepEqual(list[0].reactions, [{ userId: bob.id, emoji: "👍" }]);
  assert.equal(list[0].pinned, true);
  await a.messenger.deleteForEveryone(direct, first.id);
  await b.messenger.sync();
  list = (await b.messenger.messages(direct)).filter((m) => !m.notice);
  assert.equal(list[0].deleted, true);
  assert.deepEqual(list[1].replyTo?.content, {});
  assert.equal((await b.messenger.search([direct], "hello")).length, 0);
});

test("groups: newcomers see only what follows, leavers see nothing after", async () => {
  group = (await ann.request<{ id: number }>("post", "/groups", { memberIds: [bob.id, cat.id] })).id;
  await a.messenger.establish(group);
  await say(a, group, "founders only");
  await Promise.all([b, c].map((x) => x.messenger.sync()));
  assert.deepEqual(await texts(c, group), ["founders only"]);

  await ann.request("post", `/groups/${group}/participants`, { userId: dan.id });
  await a.messenger.establish(group, [dan.id]);
  await say(b, group, "welcome dan");
  await Promise.all([a, c, d].map((x) => x.messenger.sync()));
  assert.deepEqual(await texts(d, group), ["welcome dan"]);
  assert.deepEqual(await texts(c, group), ["founders only", "welcome dan"]);
  const added = (await c.messenger.messages(group)).find((m) => m.notice?.kind === "added");
  assert.deepEqual(added?.notice, { kind: "added", by: ann.id, users: [dan.id] });

  await ann.request("delete", `/groups/${group}/participants/${cat.id}`);
  await say(d, group, "cat is gone");
  await Promise.all([a, b, c].map((x) => x.messenger.sync()));
  assert.deepEqual(await texts(b, group), ["founders only", "welcome dan", "cat is gone"]);
  assert.deepEqual(await texts(c, group), ["founders only", "welcome dan"]);
  assert.deepEqual((await a.messenger.roster(group))?.users.sort(), [ann.id, bob.id, dan.id].sort());
});

test("people writing at once all get through", async () => {
  await Promise.all([say(a, group, "one"), say(b, group, "two"), say(d, group, "three")]);
  for (const x of [a, b, d]) await x.messenger.sync();
  for (const x of [a, b, d]) {
    assert.deepEqual((await texts(x, group)).slice(-3).sort(), ["one", "three", "two"]);
  }
  assert.deepEqual(await texts(a, group), await texts(b, group));
});

test("a second device is added and both receive", async () => {
  const phone = await secondDevice(ann);
  await b.messenger.reconcile(direct);
  await phone.messenger.sync();
  await say(b, direct, "to both of yours");
  await say(phone, direct, "from the phone");
  await a.messenger.sync();
  await b.messenger.sync();
  await phone.messenger.sync();
  assert.deepEqual(await texts(phone, direct), ["to both of yours", "from the phone"]);
  assert.deepEqual((await texts(a, direct)).slice(-2), ["to both of yours", "from the phone"]);
  const notice = (await b.messenger.messages(direct)).find((m) => m.notice?.kind === "added" || m.notice?.kind === "device-added");
  assert.ok(notice);

  await a.api.removeDevice(phone.messenger.device.deviceId);
  await say(b, direct, "phone is revoked");
  await a.messenger.sync();
  assert.equal((await texts(a, direct)).at(-1), "phone is revoked");
  assert.equal((await b.messenger.roster(direct))?.devices.length, 2);
});

test("a server cannot slip in a member or a device", async () => {
  const outsider = await fresh(eve);
  const forged = await createDevice(createAccountKey(), bob.id);
  const forgedPackage = (await createKeyPackage(forged)).publicPackage;
  const realPackage = (await createKeyPackage(outsider.messenger.device)).publicPackage;
  // a lying server: it announces eve's device as bob's, and one it made itself
  const lies = new Map([
    ["ghost-as-bob-000000000", realPackage],
    [forged.deviceId, forgedPackage],
  ]);
  const honest = a.api.delivery;
  const lying: DeliveryApi = {
    ...honest,
    state: async (id) => {
      const s = await honest.state(id);
      return { ...s, missing: [...s.missing, ...[...lies.keys()].map((deviceId) => ({ deviceId, userId: bob.id }))] };
    },
    claim: async (id, ids) => [
      ...(ids.some((i) => !lies.has(i)) ? await honest.claim(id, ids.filter((i) => !lies.has(i))) : []),
      ...ids.filter((i) => lies.has(i)).map((deviceId) => ({ deviceId, userId: bob.id, keyPackage: lies.get(deviceId)! })),
    ],
  };
  const errors: unknown[] = [];
  const victim = new Messenger(lying, a.vault, a.messenger.device, { onError: (e) => errors.push(e) });
  await victim.send(direct, { type: "TEXT", content: { text: "just us" } });
  const roster = await victim.roster(direct);
  assert.deepEqual(roster?.users.sort(), [ann.id, bob.id].sort());
  assert.equal(roster?.devices.length, 2);
  assert.ok(errors.length >= 2);
  await b.messenger.sync();
  assert.equal((await texts(b, direct)).at(-1), "just us");
});

test("call set-up is readable only by members, and both see the same code", async () => {
  await a.messenger.sync();
  await b.messenger.sync();
  const sealed = await a.messenger.sealSignal(direct, "call|1", { sdp: "offer" });
  assert.deepEqual(await b.messenger.openSignal(direct, "call|1", sealed), { sdp: "offer" });
  await assert.rejects(b.messenger.openSignal(direct, "call|2", sealed));
  const mine = await a.messenger.callCode(direct, 1, ["AA", "BB"]);
  assert.equal(await b.messenger.callCode(direct, 1, ["BB", "AA"]), mine);
  assert.notEqual(await b.messenger.callCode(direct, 1, ["BB", "XX"]), mine);
});

test("group call keys are shared by members and lost to those removed", async () => {
  const room = (await ann.request<{ id: number }>("post", "/groups", { memberIds: [bob.id, dan.id] })).id;
  await a.messenger.establish(room);
  await Promise.all([b, d].map((x) => x.messenger.sync()));
  const sender = (x: Client, joinKey: string) => ({
    userId: x.person.id,
    deviceId: x.messenger.device.deviceId,
    joinKey,
  });
  const senders = [sender(a, "j1"), sender(b, "j2"), sender(d, "j3")];
  const stranger = { userId: eve.id, deviceId: "made-up-device-000000", joinKey: "j4" };
  const hex = (keys: { id: string; key: Uint8Array }[]) =>
    keys.map((k) => [k.id, Buffer.from(k.key).toString("hex")]);

  const first = await a.messenger.mediaKeys(room, 7, [...senders, stranger]);
  // nobody outside the group is given a key, whatever the server lists
  assert.equal(first.keys.length, 3);
  assert.equal(new Set(first.keys.map((k) => Buffer.from(k.key).toString("hex"))).size, 3);
  for (const x of [b, d]) {
    const theirs = await x.messenger.mediaKeys(room, 7, senders);
    assert.deepEqual(hex(theirs.keys), hex(first.keys));
    assert.equal(theirs.code, first.code);
  }
  const rejoined = await a.messenger.mediaKeys(room, 7, [sender(a, "again")]);
  const other = await a.messenger.mediaKeys(room, 8, [senders[0]]);
  assert.notDeepEqual(hex(rejoined.keys)[0][1], hex(first.keys)[0][1]);
  assert.notDeepEqual(hex(other.keys)[0][1], hex(first.keys)[0][1]);

  await ann.request("delete", `/groups/${room}/participants/${dan.id}`);
  await a.messenger.reconcile(room);
  await Promise.all([b, d].map((x) => x.messenger.sync()));
  const after = await a.messenger.mediaKeys(room, 7, senders);
  assert.ok(after.epoch > first.epoch);
  assert.equal(after.keys.length, 2);
  assert.notDeepEqual(hex(after.keys)[0][1], hex(first.keys)[0][1]);
  assert.deepEqual(hex((await b.messenger.mediaKeys(room, 7, senders)).keys), hex(after.keys));
  // what the leaver can still work out belongs to the past
  const stale = await d.messenger.mediaKeys(room, 7, senders).catch(() => undefined);
  for (const [id, key] of hex(after.keys)) {
    assert.ok(!stale || !hex(stale.keys).some((k) => k[0] === id && k[1] === key));
  }
});

test("scheduled messages leave when due", async () => {
  await a.messenger.send(direct, {
    type: "TEXT",
    content: { text: "later" },
    scheduledFor: new Date(Date.now() + 300).toISOString(),
  });
  assert.equal((await a.messenger.scheduled(direct)).length, 1);
  await a.messenger.sendDue();
  assert.equal((await a.messenger.scheduled(direct)).length, 1);
  await new Promise((r) => setTimeout(r, 400));
  await a.messenger.sendDue();
  await b.messenger.sync();
  assert.equal((await texts(b, direct)).at(-1), "later");
});

test("a contact who resets their key triggers a warning", async () => {
  const reset = await fresh(bob);
  await say(a, direct, "after your reset");
  await reset.messenger.sync();
  assert.deepEqual(await texts(reset, direct), ["after your reset"]);
  const [warning] = await a.messenger.trust.warnings([bob.id]);
  assert.ok(warning.previous);
  await a.messenger.trust.accept(bob.id);
  assert.deepEqual(await a.messenger.trust.warnings([bob.id]), []);

  // once verified, a change is refused until approved
  await a.messenger.trust.verify(bob.id, true);
  const again = await fresh(bob);
  await assert.rejects(say(a, direct, "held back"));
  const [refused] = await a.messenger.trust.warnings([bob.id]);
  assert.ok(refused.refused);
  await a.messenger.trust.accept(bob.id);
  await say(a, direct, "approved");
  await again.messenger.sync();
  assert.deepEqual(await texts(again, direct), ["approved"]);
  b = again;
});

test("a device that lost its group is added again", async () => {
  await b.vault.delete("group", direct);
  await assert.rejects(say(b, direct, "lost"), WaitingError);
  await a.messenger.reconcile(direct);
  await say(b, direct, "back");
  await a.messenger.sync();
  assert.equal((await texts(a, direct)).at(-1), "back");
});

test("delivered ciphertext does not stay on the server", async () => {
  for (const x of [a, b]) await x.messenger.sync();
  for (const x of [a, b]) await x.messenger.sync();
  const { deliveries } = await a.api.delivery.sync();
  assert.deepEqual(deliveries.filter((m) => m.chatId === direct), []);
});

/** Stands in for encrypted uploads. */
function mailbox(): Transfer {
  const files: Uint8Array<ArrayBuffer>[] = [];
  return {
    store: async (data) => {
      const mediaId = String(files.push(data) - 1);
      return { mediaId, key: "", iv: "", name: "history", mime: "", size: data.length };
    },
    fetch: async (file) => files[Number(file.mediaId)],
  };
}

test("linking codes survive being typed back", () => {
  const secret = crypto.getRandomValues(new Uint8Array(16));
  const code = formatCode(secret);
  assert.deepEqual(parseCode(code), secret);
  assert.deepEqual(parseCode(`privylink:${code.toLowerCase().replaceAll("-", " ")}`), secret);
  assert.throws(() => parseCode(code.slice(1)));
});

test("a trusted device links a new one and hands over history", async () => {
  const session = await http()<{ accessToken: string }>("post", "/auth/login", {
    email: ann.email,
    password: "river-lamp-42-cobalt",
  });
  const api = serverApi(http(session.accessToken));
  const published = (await api.identity()).identityKey!;
  const pending = await requestLink(api, ann.id);
  assert.equal(await pending.poll(published), undefined);
  // an unregistered session cannot approve anything
  await assert.rejects(api.links.pending());

  const files = mailbox();
  const history = async () =>
    Promise.all(
      (await a.messenger.exportHistory(2000)).map((part) =>
        files.store(new TextEncoder().encode(part)),
      ),
    );
  const account = a.messenger.device.account;
  await assert.rejects(
    approveLink(a.api, ann.id, account, formatCode(new Uint8Array(16)), history),
  );
  // the server cannot slip in a key of its own
  const swapped: ServerApi = {
    ...a.api,
    links: {
      ...a.api.links,
      pending: async () =>
        (await a.api.links.pending()).map((r) => ({ ...r, publicKey: btoa("server key") })),
    },
  };
  await assert.rejects(approveLink(swapped, ann.id, account, pending.code, history));

  await approveLink(a.api, ann.id, account, pending.code, history);
  const grant = (await pending.poll(published))!;
  assert.deepEqual(grant.account.secretKey, account.secretKey);
  assert.ok(grant.history.length > 1, "history was split into parts");
  // the answer is handed over only once
  await assert.rejects(pending.poll(published));

  const linked = await client(
    ann,
    async () => createDevice(grant.account, ann.id),
    undefined,
    http(session.accessToken),
  );
  for (const file of grant.history) {
    await writeHistory(linked.vault, new TextDecoder().decode(await files.fetch(file)));
  }
  assert.deepEqual(await texts(linked, direct), await texts(a, direct));
  await a.messenger.reconcile(direct);
  await say(a, direct, "after linking");
  await linked.messenger.sync();
  assert.equal((await texts(linked, direct)).at(-1), "after linking");

  // removing it rotates it out
  await a.api.removeDevice(linked.messenger.device.deviceId);
  await a.messenger.reconcile(direct);
  const roster = (await a.messenger.roster(direct))!;
  assert.ok(!roster.devices.some((d) => d.deviceId === linked.messenger.device.deviceId));
  await assert.rejects(linked.messenger.sync());
});


test("the key log is verified, and what it hides is refused", async () => {
  const [fay, gus] = await Promise.all(["fay", "gus"].map(account));
  await befriend(fay, gus);
  const f = await fresh(fay);
  const g = await fresh(gus);
  await f.messenger.checkLog();
  assert.equal(await f.messenger.keyLog.fault(), undefined);
  assert.ok((await f.messenger.keyLog.head())!.size > 1);

  // a key the server never published is not accepted
  const forged = btoa("k".repeat(32));
  await assert.rejects(f.messenger.trust.see(gus.id + 100_000, forged));

  // a different history shown to a contact comes out when notes are compared
  const chat = (await fay.request<{ id: number }>("post", "/chats", { userId: gus.id })).id;
  await say(f, chat, "hello");
  await g.messenger.sync();
  assert.equal(await g.messenger.keyLog.fault(), undefined);
  const head = (await g.messenger.keyLog.head())!;
  await g.messenger.keyLog.compare({ size: head.size, root: btoa("r".repeat(32)) });
  assert.match((await g.messenger.keyLog.fault())!, /different record/);
});

test("a server that rewrites its key log is caught", async () => {
  const hal = await account("hal");
  let tamper = false;
  const h = await fresh(hal, (api) => ({
    ...api,
    log: async (from) => {
      const page = await api.log(from);
      return tamper ? { ...page, root: btoa("r".repeat(32)) } : page;
    },
  }));
  tamper = true;
  await assert.rejects(h.messenger.checkLog());
  assert.match((await h.messenger.keyLog.fault())!, /rewritten/);
});

test("a key published in our name without us is noticed", async () => {
  const ida = await account("ida");
  const first = await fresh(ida);
  // someone with the sign-in replaces the key behind this device's back
  await fresh(ida);
  // the old session was cut off, so read the log through a new one
  const session = await http()<{ accessToken: string }>("post", "/auth/login", {
    email: ida.email,
    password: "river-lamp-42-cobalt",
  });
  const api = serverApi(http(session.accessToken));
  const log = new KeyLog(first.vault, (from) => api.delivery.log(from));
  await log.monitor(ida.id, btoa(String.fromCharCode(...first.messenger.device.account.publicKey)));
  assert.match((await log.fault())!, /your account/);
});

test("safety codes only match the right contact", () => {
  const number = Array.from({ length: 12 }, () => "12345").join(" ");
  const shown = safetyQr(7, number);
  assert.equal(checkSafetyQr(shown, 7, number), "match");
  assert.equal(checkSafetyQr(shown, 8, number), "other");
  assert.equal(checkSafetyQr(shown, 7, number.replace("1", "2")), "mismatch");
});

test("group names and pictures reach members, newcomers too, and not the server", async () => {
  const [jo, kim, lee] = await Promise.all(["jo", "kim", "lee"].map(account));
  await befriend(jo, kim);
  await befriend(jo, lee);
  const [j, k, l] = await Promise.all([fresh(jo), fresh(kim), fresh(lee)]);
  const id = (await jo.request<{ id: number }>("post", "/groups", { memberIds: [kim.id] })).id;
  await j.messenger.establish(id);
  const avatar = "data:image/jpeg;base64,/9j/4AAQ";
  await j.messenger.setDetails(id, { name: "Climbers", description: "Sundays", avatar });
  await k.messenger.sync();
  assert.equal((await k.messenger.details(id))?.name, "Climbers");
  assert.equal((await k.messenger.details(id))?.avatar, avatar);

  // someone added later is told by whoever added them
  await jo.request("post", `/groups/${id}/participants`, { userId: lee.id });
  await j.messenger.establish(id, [lee.id]);
  await j.messenger.sync();
  await l.messenger.sync();
  assert.equal((await l.messenger.details(id))?.description, "Sundays");

  await assert.rejects(k.messenger.setDetails(id, { name: "Mine now" }), /admins/);
  assert.ok(!JSON.stringify(await jo.request("get", `/chats/${id}`)).includes("Climbers"));

  await j.messenger.setDetails(id, { name: "Boulderers" });
  await Promise.all([k, l].map((x) => x.messenger.sync()));
  assert.equal((await l.messenger.details(id))?.name, "Boulderers");
  assert.equal((await k.messenger.details(id))?.description, "Sundays");
});

test("changes to group details made close together all survive", async () => {
  const [lou, max] = await Promise.all(["lou", "max"].map(account));
  await befriend(lou, max);
  const [l, m] = await Promise.all([fresh(lou), fresh(max)]);
  const { id } = await lou.request<{ id: number }>("post", "/groups", {
    memberIds: [max.id],
  });
  await l.messenger.establish(id);
  await l.messenger.setDetails(id, { name: "First" });

  // the second begins while the first is still on its way out
  const renaming = l.messenger.setDetails(id, { name: "Second" });
  const describing = l.messenger.setDetails(id, { description: "Both kept" });
  await Promise.all([renaming, describing]);

  const mine = await l.messenger.details(id);
  assert.equal(mine?.name, "Second");
  assert.equal(mine?.description, "Both kept");
  await m.messenger.sync();
  const theirs = await m.messenger.details(id);
  assert.equal(theirs?.name, "Second");
  assert.equal(theirs?.description, "Both kept");
});

test("a group described before it is named gets a placeholder name", async () => {
  const [nia, oto] = await Promise.all(["nia", "oto"].map(account));
  await befriend(nia, oto);
  const n = await fresh(nia);
  await fresh(oto);
  const { id } = await nia.request<{ id: number }>("post", "/groups", {
    memberIds: [oto.id],
  });
  await n.messenger.establish(id);

  await n.messenger.setDetails(id, { description: "No name yet" });
  assert.equal((await n.messenger.details(id))?.name, "Group");
  await n.messenger.setDetails(id, { name: "Named" });
  await n.messenger.setDetails(id, { description: "Changed" });
  assert.equal((await n.messenger.details(id))?.name, "Named");
});

test("group details from others are cleaned and ranked", () => {
  assert.equal(cleanDetails({ name: "x", avatar: "https://evil.example/p.png" }).avatar, undefined);
  assert.equal(cleanDetails({ name: "n".repeat(200) }).name.length, 80);
  const admin = { version: 5, official: true };
  assert.ok(supersedes({ version: 1, official: false }));
  assert.ok(!supersedes({ version: 9, official: false }, admin));
  assert.ok(!supersedes({ version: 4, official: true }, admin));
  assert.ok(supersedes({ version: 1, official: true }, { version: 99, official: false }));
});

test("a quiet group still gets fresh keys now and then", async () => {
  const [mo, ned] = await Promise.all(["mo", "ned"].map(account));
  await befriend(mo, ned);
  const [m, n] = await Promise.all([fresh(mo), fresh(ned)]);
  const chat = (await mo.request<{ id: number }>("post", "/chats", { userId: ned.id })).id;
  await say(m, chat, "one");
  await n.messenger.sync();
  const epochNow = async () => (await mo.request<{ epoch: number }>("get", `/mls/chats/${chat}`)).epoch;
  const before = await epochNow();
  await say(m, chat, "two");
  assert.equal(await epochNow(), before);

  const days = 8;
  const later = new Messenger(m.api.delivery, m.vault, m.messenger.device, {
    now: () => Date.now() + days * 86_400_000,
  });
  await later.send(chat, { type: "TEXT", content: { text: "a week on" } });
  assert.equal(await epochNow(), before + 1);
  await later.send(chat, { type: "TEXT", content: { text: "straight after" } });
  assert.equal(await epochNow(), before + 1);
  await n.messenger.sync();
  assert.deepEqual((await texts(n, chat)).slice(-2), ["a week on", "straight after"]);
  assert.deepEqual(n.errors, []);
});

/** A client that, like the app, trusts a recent check, and counts its calls. */
async function quick(person: Person) {
  const calls: string[] = [];
  const line = { down: false };
  const wrap = (api: DeliveryApi) =>
    Object.fromEntries(
      Object.entries(api).map(([name, call]) => [
        name,
        async (...args: unknown[]) => {
          calls.push(name);
          if (line.down && name === "send") throw new Error("Network Error");
          return (call as (...a: unknown[]) => unknown)(...args);
        },
      ]),
    ) as unknown as DeliveryApi;
  const made = await client(
    person,
    (api) => createIdentity(api, person.id, PASSPHRASE, CHEAP),
    wrap,
    person.request,
    { freshFor: 60_000, receiptDelay: 10 },
  );
  return { ...made, calls, line };
}

async function pair(name: string) {
  const [one, two] = await Promise.all([account(`${name}1`), account(`${name}2`)]);
  await befriend(one, two);
  const [x, y] = [await quick(one), await quick(two)];
  const chat = (await one.request<{ id: number }>("post", "/chats", { userId: two.id })).id;
  await say(x, chat, "first");
  await y.messenger.sync();
  return { x, y, chat, one, two };
}

test("messages written in a burst show at once and arrive in order", async () => {
  const { x, y, chat } = await pair("burst");
  x.calls.length = 0;
  const words = ["one", "two", "three", "four", "five"];
  const sending = words.map((word) => say(x, chat, word));
  // all of them are on screen before the first has been confirmed
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal((await x.messenger.messages(chat)).filter((m) => !m.notice).length, 6);
  await Promise.all(sending);
  // one request each: the group is not checked over again for every message
  assert.deepEqual(x.calls.filter((c) => c !== "sync" && c !== "ack"), words.map(() => "send"));
  await y.messenger.sync();
  assert.deepEqual(await texts(y, chat), ["first", ...words]);
  assert.deepEqual(await texts(x, chat), ["first", ...words]);
  assert.deepEqual(y.errors, []);
});

test("a send over a group that has moved on recovers by itself", async () => {
  const { x, y, chat, two } = await pair("moved");
  await say(x, chat, "settled");
  await y.messenger.sync();
  // a second device joins; the sender is not told
  const other = await secondDevice(two);
  await y.messenger.reconcile(chat);
  await say(x, chat, "after the change");
  await other.messenger.sync();
  await y.messenger.sync();
  assert.deepEqual((await texts(y, chat)).at(-1), "after the change");
  assert.deepEqual((await texts(other, chat)).at(-1), "after the change");
});

test("what fails for want of a connection is sent when it returns", async () => {
  const { x, y, chat } = await pair("offline");
  x.line.down = true;
  await assert.rejects(say(x, chat, "in a tunnel"));
  const [held] = (await x.messenger.messages(chat)).filter((m) => m.status === "failed");
  assert.equal(held.unsent, true);
  const [mine] = (await x.messenger.messages(chat)).filter((m) => m.content.text === "first");
  // a reaction that cannot be sent does not stay on screen
  await assert.rejects(x.messenger.react(chat, mine.id, "👍", true));
  assert.deepEqual((await x.messenger.messages(chat)).find((m) => m.id === mine.id)!.reactions, []);
  x.line.down = false;
  await Promise.all([x.messenger.resume(), x.messenger.resume()]);
  await y.messenger.receive();
  assert.deepEqual(await texts(y, chat), ["first", "in a tunnel"]);
  assert.equal((await x.messenger.messages(chat)).filter((m) => m.status !== "sent").length, 0);
});

test("receiving does not wait on receipts, which follow together", async () => {
  const { x, y, chat } = await pair("receipts");
  await Promise.all([say(x, chat, "a"), say(x, chat, "b")]);
  y.calls.length = 0;
  await Promise.all([y.messenger.receive(), y.messenger.receive()]);
  assert.deepEqual(await texts(y, chat), ["first", "a", "b"]);
  assert.ok(!y.calls.includes("send"));
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(y.calls.filter((c) => c === "send").length, 1);
  await x.messenger.sync();
  const mine = (await x.messenger.messages(chat)).filter((m) => !m.notice);
  assert.ok(mine.every((m) => m.receipts[0]?.deliveredAt));
});

test("a reply can quote a status", async () => {
  const { x, y, chat, two } = await pair("quote");
  await x.messenger.send(chat, {
    type: "TEXT",
    content: { text: "lovely" },
    quoted: { id: "status:7", senderId: two.id, type: "TEXT", content: { text: "sunset" } },
  });
  await y.messenger.sync();
  const last = (await y.messenger.messages(chat)).at(-1)!;
  assert.equal(last.replyTo?.id, "status:7");
  assert.equal(last.replyTo?.content.text, "sunset");
});

test("a message deleted before its turn is never sent", async () => {
  const { x, y, chat } = await pair("deleted");
  const first = say(x, chat, "kept");
  const second = say(x, chat, "regretted");
  await new Promise((resolve) => setTimeout(resolve, 5));
  const held = (await x.messenger.messages(chat)).find((m) => m.content.text === "regretted")!;
  await x.messenger.deleteForMe(chat, held.id);
  await Promise.all([first, second]);
  await y.messenger.sync();
  assert.deepEqual(await texts(y, chat), ["first", "kept"]);
});

for (const own of [false, true]) {
  const how = own ? "we make" : "we receive";
  test(`closing mid-way through a change ${how} does not lose its notice`, async () => {
    const [una, vic] = await Promise.all(
      [`una${+own}`, `vic${+own}`].map(account),
    );
    await befriend(una, vic);
    const [u, v] = await Promise.all([fresh(una), fresh(vic)]);
    const chat = (await una.request<{ id: number }>("post", "/chats", { userId: vic.id })).id;
    await say(u, chat, "hi");
    await v.messenger.sync();
    await secondDevice(vic);
    if (!own) await v.messenger.reconcile(chat);

    // the app is closed just as the notice is about to be written
    const put = u.vault.put.bind(u.vault);
    let reached = false;
    u.vault.put = (table, key, value) => {
      if ((value as { notice?: { kind: string } }).notice?.kind === "device-added") {
        reached = true;
        return new Promise<never>(() => {});
      }
      return put(table, key, value);
    };
    void (own ? u.messenger.reconcile(chat) : u.messenger.sync());
    for (let i = 0; i < 100 && !reached; i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(reached, "the change never arrived");
    u.vault.put = put;

    // opened again, over the same stored data
    const again = new Messenger(serverApi(una.request).delivery, u.vault, u.device);
    await again.sync();
    const notices = (await again.messages(chat)).filter((m) => m.notice?.kind === "device-added");
    assert.equal(notices.length, 1);
  });
}
