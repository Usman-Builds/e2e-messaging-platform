import assert from "node:assert/strict";
import { test } from "node:test";
import { decryptFile, encryptFile } from "./files.ts";

const bytes = (text: string) => new TextEncoder().encode(text).buffer;
const text = (data: Uint8Array) => new TextDecoder().decode(data);

test("files round-trip, hide their size and detect tampering", async () => {
  const sealed = await encryptFile(bytes("file body"), bytes("thumb"));
  const other = await encryptFile(bytes("a somewhat longer file body"));
  assert.equal(sealed.data.byteLength, other.data.byteLength);
  assert.equal(
    text(await decryptFile(sealed.data, sealed.key, sealed.iv)),
    "file body",
  );
  assert.equal(
    text(
      await decryptFile(sealed.preview!, sealed.key, sealed.previewIv!, "preview"),
    ),
    "thumb",
  );
  const broken = new Uint8Array(sealed.data.slice(0));
  broken[0] ^= 1;
  await assert.rejects(decryptFile(broken.buffer, sealed.key, sealed.iv));
  // a thumbnail cannot stand in for the file
  await assert.rejects(
    decryptFile(sealed.preview!, sealed.key, sealed.previewIv!),
  );
});

test("padding never pushes a file over the server's limit", async () => {
  const data = new Uint8Array(1000).buffer;
  const sealed = await encryptFile(data, undefined, 1010);
  assert.ok(sealed.data.byteLength <= 1010 + 16);
  assert.equal(
    (await decryptFile(sealed.data, sealed.key, sealed.iv)).length,
    1000,
  );
});
