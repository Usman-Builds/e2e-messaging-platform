import assert from "node:assert/strict";
import { test } from "node:test";
import {
  change,
  createConversation,
  createDevice,
  createKeyPackage,
  deserialize,
  type Device,
  encryptMessage,
  epoch,
  exportSecret,
  isActive,
  join,
  members,
  receive,
  serialize,
  signatureKeys,
} from "./conversation.ts";
import { pad, unbase64, unpad } from "./encoding.ts";
import {
  createAccountKey,
  IdentityChangedError,
  type PinStore,
  safetyNumber,
} from "./identity.ts";

function pins(): PinStore {
  const map = new Map<number, string>();
  return {
    get: async (id) => map.get(id),
    set: async (id, key) => void map.set(id, key),
  };
}

async function person(userId: number, account = createAccountKey()) {
  return { device: await createDevice(account, userId), pins: pins(), account };
}

const CHAT = 7;

async function group(...others: { device: Device; pins: PinStore }[]) {
  const alice = await person(1);
  const packages = await Promise.all(
    others.map((o) => createKeyPackage(o.device)),
  );
  const added = await change(
    await createConversation(alice.device, CHAT, alice.pins),
    alice.pins,
    { add: packages.map((p) => p.publicPackage) },
  );
  const states = await Promise.all(
    others.map((o, i) => join(added.welcome!, packages[i], CHAT, o.pins)),
  );
  return { alice, state: added.state, states };
}

test("members read messages and learn the true sender", async () => {
  const bob = await person(2);
  const { state, states } = await group(bob);
  const sent = await encryptMessage(state, { text: "hello bob" });
  assert.ok(!Buffer.from(unbase64(sent.message)).includes("hello bob"));
  const got = await receive(states[0], sent.message, bob.pins);
  assert.equal(got.kind, "message");
  if (got.kind !== "message") return;
  assert.deepEqual(got.value, { text: "hello bob" });
  assert.equal(got.sender.userId, 1);

  // the same ciphertext cannot be delivered twice
  await assert.rejects(receive(got.state, sent.message, bob.pins));
});

test("tampered ciphertext is rejected", async () => {
  const bob = await person(2);
  const { state, states } = await group(bob);
  const sent = await encryptMessage(state, { text: "pay 10" });
  const bytes = Buffer.from(sent.message, "base64");
  bytes[bytes.length - 5] ^= 1;
  await assert.rejects(receive(states[0], bytes.toString("base64"), bob.pins));
});

test("a removed device cannot read what follows, others are told", async () => {
  const bob = await person(2);
  const carol = await person(3);
  const { alice, state, states } = await group(bob, carol);

  const removal = await change(state, alice.pins, { remove: [carol.device] });
  const atBob = await receive(states[0], removal.commit, bob.pins);
  assert.equal(atBob.kind, "change");
  if (atBob.kind !== "change") return;
  assert.equal(atBob.change.by.userId, 1);
  assert.deepEqual(
    atBob.change.removed.map((m) => m.userId),
    [3],
  );
  const atCarol = await receive(states[1], removal.commit, carol.pins);
  assert.equal(isActive(atCarol.state), false);

  const later = await encryptMessage(removal.state, { text: "without carol" });
  await assert.rejects(receive(atCarol.state, later.message, carol.pins));
  const got = await receive(atBob.state, later.message, bob.pins);
  assert.equal(got.kind, "message");
});

test("a newly added device cannot read earlier messages", async () => {
  const bob = await person(2);
  const { alice, state, states } = await group(bob);
  const earlier = await encryptMessage(state, { text: "before dave" });
  const dave = await person(4);
  const pack = await createKeyPackage(dave.device);
  const added = await change(earlier.state, alice.pins, {
    add: [pack.publicPackage],
  });
  const atDave = await join(added.welcome!, pack, CHAT, dave.pins);
  await assert.rejects(receive(atDave, earlier.message, dave.pins));
  assert.equal(members(atDave).length, 3);
  assert.equal(epoch(atDave), epoch(added.state));
  assert.ok(epoch(added.state) > epoch(states[0]));
});

test("a second device of one account joins with its own keys", async () => {
  const bob = await person(2);
  const laptop = await person(2, bob.account);
  const { state, alice } = await group(bob);
  const pack = await createKeyPackage(laptop.device);
  const added = await change(state, alice.pins, { add: [pack.publicPackage] });
  const roster = members(added.state).filter((m) => m.userId === 2);
  assert.equal(roster.length, 2);
  assert.notEqual(roster[0].deviceId, roster[1].deviceId);
});

test("a device without the account's certificate is refused", async () => {
  const bob = await person(2);
  const { alice, state } = await group(bob);

  // what a malicious server would need: a device for bob under its own key
  const ghost = await person(2);
  const pack = await createKeyPackage(ghost.device);
  await assert.rejects(
    change(state, alice.pins, { add: [pack.publicPackage] }),
    IdentityChangedError,
  );

  // and a certificate that names the real key but was not signed by it
  const forged = await createDevice(
    { publicKey: bob.account.publicKey, secretKey: createAccountKey().secretKey },
    2,
  );
  const bad = await createKeyPackage(forged);
  await assert.rejects(
    change(state, alice.pins, { add: [bad.publicPackage] }),
    /not certified/,
  );
});

test("members refuse a commit that adds an unexpected identity", async () => {
  const bob = await person(2);
  const { alice, state, states } = await group(bob);
  const carol = await person(3);
  // bob has already met a different key for carol
  await bob.pins.set(3, "someone-else");
  const pack = await createKeyPackage(carol.device);
  const added = await change(state, alice.pins, { add: [pack.publicPackage] });
  await assert.rejects(
    receive(states[0], added.commit, bob.pins),
    IdentityChangedError,
  );
});

test("an invitation cannot be redirected to another chat", async () => {
  const alice = await person(1);
  const bob = await person(2);
  const pack = await createKeyPackage(bob.device);
  const added = await change(
    await createConversation(alice.device, CHAT, alice.pins),
    alice.pins,
    { add: [pack.publicPackage] },
  );
  await assert.rejects(
    join(added.welcome!, pack, CHAT + 1, bob.pins),
    /another chat/,
  );
});

test("state survives storage and members derive the same secrets", async () => {
  const bob = await person(2);
  const { state, states } = await group(bob);
  const restored = deserialize(serialize(states[0]));
  const sent = await encryptMessage(state, 1);
  assert.equal((await receive(restored, sent.message, bob.pins)).kind, "message");
  assert.deepEqual(
    await exportSecret(state, "call", "42"),
    await exportSecret(restored, "call", "42"),
  );
  assert.notDeepEqual(
    await exportSecret(state, "call", "42"),
    await exportSecret(state, "call", "43"),
  );
});

test("a change the server turns down leaves the saved state usable", async () => {
  const bob = await person(2);
  const { alice, state, states } = await group(bob);
  const traffic = await encryptMessage(states[0], { text: "hi" });
  const heard = await receive(state, traffic.message, alice.pins);
  const saved = serialize(heard.state);
  const before = Buffer.from(saved).toString("base64");

  // both change the group at once, and the server takes bob's
  await change(deserialize(saved), alice.pins, {});
  assert.equal(Buffer.from(saved).toString("base64"), before);
  const winner = await change(traffic.state, bob.pins, {});
  const next = await receive(deserialize(saved), winner.commit, alice.pins);
  assert.equal(epoch(next.state), epoch(winner.state));
});

test("safety numbers agree from both sides and differ for another key", () => {
  const a = { userId: 1, accountKey: "AAA" };
  const b = { userId: 2, accountKey: "BBB" };
  assert.equal(safetyNumber(a, b), safetyNumber(b, a));
  assert.notEqual(safetyNumber(a, b), safetyNumber(a, { ...b, accountKey: "C" }));
  assert.match(safetyNumber(a, b), /^(\d{5} ){11}\d{5}$/);
});

test("padding hides small differences in length", () => {
  const sizes = [1, 50, 200].map((n) => pad(new Uint8Array(n)).length);
  assert.deepEqual(sizes, [256, 256, 256]);
  const big = new Uint8Array(100_000).fill(9);
  assert.ok(pad(big).length <= big.length * 1.13);
  assert.deepEqual(unpad(pad(big)), big);
});

test("one person cannot appear under two account keys", async () => {
  const bob = await person(2);
  const { alice, state } = await group(bob);
  const impostor = await person(2);
  const keys = await createKeyPackage(impostor.device);
  const trusting: PinStore = { ...alice.pins, changed: async () => true };
  await assert.rejects(
    change(state, trusting, { add: [keys.publicPackage] }),
    /Two different security keys/,
  );
});


test("the group lists a signing key a device can use for call frames", async () => {
  const { device, pins: store } = await person(7);
  const state = await createConversation(device, CHAT, store);
  const listed = signatureKeys(state).get(`7:${device.deviceId}`)!;
  assert.deepEqual(listed, device.signature.publicKey);
  // the same key pair works with the browser's own Ed25519
  const sign = await crypto.subtle.importKey(
    "pkcs8",
    new Uint8Array(device.signature.signKey),
    "Ed25519",
    false,
    ["sign"],
  );
  const verify = await crypto.subtle.importKey("raw", listed, "Ed25519", false, ["verify"]);
  const data = new Uint8Array([1, 2, 3]);
  const sig = await crypto.subtle.sign("Ed25519", sign, data);
  assert.ok(await crypto.subtle.verify("Ed25519", verify, sig, data));
});
