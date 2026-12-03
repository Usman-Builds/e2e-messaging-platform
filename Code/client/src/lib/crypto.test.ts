import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chatKeyContext,
  createIdentity,
  decryptFile,
  decryptJson,
  encryptFile,
  encryptJson,
  importRawKey,
  newRawKey,
  safetyNumber,
  unlockIdentity,
  unwrapKey,
  wrapKey,
} from "./crypto.ts";

test("a wrapped chat key lets only the recipient read messages", async () => {
  const ann = await createIdentity("ann passphrase");
  const bob = await createIdentity("bob passphrase");
  const eve = await createIdentity("eve passphrase");
  const raw = newRawKey();
  const context = chatKeyContext(1, 1, 2);
  const wrapped = await wrapKey(
    raw,
    ann.identity.privateKey,
    bob.identity.publicKey,
    context,
  );
  const payload = { ...wrapped, wrapperPublicKey: ann.identity.publicKey };

  const sent = await encryptJson(await importRawKey(raw), { text: "hi" }, "c");
  const key = await unwrapKey(payload, bob.identity.privateKey, context);
  assert.deepEqual(await decryptJson(key, sent, "c"), { text: "hi" });

  await assert.rejects(unwrapKey(payload, eve.identity.privateKey, context));
  // a key cannot be replayed into another chat, nor a message into another
  await assert.rejects(
    unwrapKey(payload, bob.identity.privateKey, chatKeyContext(2, 1, 2)),
  );
  await assert.rejects(decryptJson(key, sent, "other"));
});

test("the private key backup opens only with the passphrase", async () => {
  const { backup } = await createIdentity("correct horse");
  assert.ok(await unlockIdentity(backup, "correct horse"));
  await assert.rejects(unlockIdentity(backup, "wrong horse"));
});

test("files round-trip and detect tampering", async () => {
  const data = new TextEncoder().encode("file body").buffer;
  const sealed = await encryptFile(data);
  const plain = await decryptFile(sealed.data, sealed.key, sealed.iv);
  assert.equal(new TextDecoder().decode(plain), "file body");
  const broken = new Uint8Array(sealed.data.slice(0));
  broken[0] ^= 1;
  await assert.rejects(decryptFile(broken.buffer, sealed.key, sealed.iv));
});

test("safety numbers match from both sides", async () => {
  const a = (await createIdentity("passphrase a")).identity.publicKey;
  const b = (await createIdentity("passphrase b")).identity.publicKey;
  assert.equal(await safetyNumber(a, b), await safetyNumber(b, a));
});
