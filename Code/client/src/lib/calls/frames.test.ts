import assert from "node:assert/strict";
import { test } from "node:test";
import { clearLength, Opener, Sealer } from "./frames.ts";

const key = () =>
  crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
const frame = (text: string) => new TextEncoder().encode(text);
const secret = "the quick brown fox jumps over the lazy dog";

async function pair() {
  const sealer = new Sealer();
  const opener = new Opener();
  const shared = await key();
  sealer.use(3, shared);
  opener.add("ann", 3, shared);
  return { sealer, opener };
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
  opener.add("bob", 3, await key());
  const sealed = (await sealer.seal(frame(secret), 1))!;
  assert.equal(await opener.open("bob", "audio", sealed), undefined);
  assert.equal(await opener.open("cat", "audio", sealed), undefined);
});

test("keys roll over with the group, and the departed are forgotten", async () => {
  const { sealer, opener } = await pair();
  const before = (await sealer.seal(frame("before"), 1))!;
  const next = await key();
  sealer.use(4, next);
  const after = (await sealer.seal(frame("after"), 1))!;
  // not yet known to the receiver
  assert.equal(await opener.open("ann", "audio", after), undefined);
  opener.add("ann", 4, next);
  assert.ok(await opener.open("ann", "audio", after));
  assert.ok(await opener.open("ann", "audio", before));
  opener.forget("ann");
  assert.equal(await opener.open("ann", "audio", after), undefined);
});
