import assert from "node:assert/strict";
import { test } from "node:test";
import { clearLength, Opener, Sealer } from "./frames.ts";

const key = () =>
  crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
const signer = () =>
  crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"]) as Promise<CryptoKeyPair>;
const frame = (text: string) => new TextEncoder().encode(text);
const secret = "the quick brown fox jumps over the lazy dog";

async function pair() {
  const sealer = new Sealer();
  const opener = new Opener();
  const shared = await key();
  const keys = await signer();
  sealer.use(3, shared, keys.privateKey, "ann");
  opener.add("ann", 3, shared, keys.publicKey);
  return { sealer, opener, shared, keys };
}

test("a sealed frame hides all but its header, and opens again", async () => {
  const { sealer, opener } = await pair();
  const sealed = (await sealer.seal(frame(secret), 10))!;
  const wire = new TextDecoder().decode(sealed);
  assert.ok(wire.startsWith(secret.slice(0, 10)));
  assert.ok(!wire.includes("brown fox") && !wire.includes("lazy"));
  const opened = await opener.open("ann", "video", sealed);
  assert.deepEqual(opened, frame(secret));
});

test("frames shorter than the clear header survive", async () => {
  const { sealer, opener } = await pair();
  for (const text of ["", "a"]) {
    const sealed = (await sealer.seal(
      frame(text),
      clearLength("video", "key"),
    ))!;
    assert.deepEqual(await opener.open("ann", "video", sealed), frame(text));
  }
});

test("nothing is sent without a key, and nothing unsealed is accepted", async () => {
  assert.equal(await new Sealer().seal(frame(secret), 1), undefined);
  const { opener } = await pair();
  assert.equal(await opener.open("ann", "audio", frame(secret)), undefined);
  assert.equal(await opener.open("ann", "audio", frame("x")), undefined);
});

test("no part of a frame can be altered", async () => {
  const { sealer, opener } = await pair();
  const sealed = (await sealer.seal(frame(secret), 3))!;
  for (const at of [
    0,
    5,
    sealed.length - 1,
    sealed.length - 2,
    sealed.length - 3,
    sealed.length - 8,
  ]) {
    const altered = sealed.slice();
    altered[at] ^= 1;
    assert.equal(
      await opener.open("ann", "video", altered),
      undefined,
      `${at}`,
    );
  }
  assert.ok(await opener.open("ann", "video", sealed));
});

test("a frame is accepted once", async () => {
  const { sealer, opener } = await pair();
  const first = (await sealer.seal(frame("one"), 1))!;
  const second = (await sealer.seal(frame("two"), 1))!;
  // arriving out of order is normal; arriving twice is not
  assert.ok(await opener.open("ann", "audio", second));
  assert.ok(await opener.open("ann", "audio", first));
  assert.equal(await opener.open("ann", "audio", first), undefined);
  assert.equal(await opener.open("ann", "audio", second), undefined);
});

test("another participant's key does not open it", async () => {
  const { sealer, opener } = await pair();
  opener.add("bob", 3, await key(), (await signer()).publicKey);
  const sealed = (await sealer.seal(frame(secret), 1))!;
  assert.equal(await opener.open("bob", "audio", sealed), undefined);
  assert.equal(await opener.open("cat", "audio", sealed), undefined);
});

test("keys roll over with the group, and the departed are forgotten", async () => {
  const { sealer, opener, keys } = await pair();
  const before = (await sealer.seal(frame("before"), 1))!;
  const next = await key();
  sealer.use(4, next, keys.privateKey, "ann");
  const after = (await sealer.seal(frame("after"), 1))!;
  // not yet known to the receiver
  assert.equal(await opener.open("ann", "audio", after), undefined);
  opener.add("ann", 4, next, keys.publicKey);
  assert.ok(await opener.open("ann", "audio", after));
  assert.ok(await opener.open("ann", "audio", before));
  opener.forget("ann");
  assert.equal(await opener.open("ann", "audio", after), undefined);
});

test("a member who holds the sender's key still cannot pose as them", async () => {
  const { opener, shared } = await pair();
  // bob is in the group, so he has ann's frame key, but not ann's signing key
  const bob = new Sealer();
  const bobsKeys = await signer();
  bob.use(3, shared, bobsKeys.privateKey, "bob");
  const asBob = (await bob.seal(frame(secret), 1))!;
  assert.equal(await opener.open("ann", "audio", asBob), undefined);
  // signing under ann's name with his own key is no better
  const lying = new Sealer();
  lying.use(3, shared, bobsKeys.privateKey, "ann");
  assert.equal(
    await opener.open("ann", "audio", (await lying.seal(frame(secret), 1))!),
    undefined,
  );
});

test("a frame signed for one sender is refused as another's", async () => {
  const { sealer, opener, shared, keys } = await pair();
  opener.add("cat", 3, shared, keys.publicKey);
  const sealed = (await sealer.seal(frame(secret), 1))!;
  // the media server may put a frame in the wrong place; it is not accepted
  assert.equal(await opener.open("cat", "audio", sealed), undefined);
  assert.ok(await opener.open("ann", "audio", sealed));
});

test("a forged frame does not use up the real one's place", async () => {
  const { sealer, opener } = await pair();
  const real = (await sealer.seal(frame("real"), 1))!;
  const forged = real.slice();
  forged[forged.length - 40] ^= 1;
  assert.equal(await opener.open("ann", "audio", forged), undefined);
  assert.ok(await opener.open("ann", "audio", real));
});
