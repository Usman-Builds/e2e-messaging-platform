/**
 * Attachments are encrypted in the browser under one-off AES-256-GCM keys, which
 * travel inside the encrypted message. They are padded first, so the size the
 * server sees reveals only a range.
 */
import {
  base64,
  copy,
  pad,
  random,
  unbase64,
  unpad,
  utf8,
  type Bytes,
} from "./mls/encoding.ts";

const importKey = (raw: Bytes) =>
  crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

async function seal(key: CryptoKey, data: Bytes, context: string) {
  const iv = random(12);
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf8(context) },
    key,
    data,
  );
  return { data: sealed, iv: base64(iv) };
}

/** Pads, but never beyond what the server accepts. */
function padded(data: Uint8Array, limit: number) {
  const out = pad(data);
  return out.length <= limit
    ? out
    : copy(out.subarray(0, Math.max(limit, data.length + 4)));
}

export async function encryptFile(
  data: ArrayBuffer,
  preview?: ArrayBuffer,
  limit = Number.MAX_SAFE_INTEGER,
) {
  const raw = random(32);
  const key = await importKey(raw);
  const file = await seal(key, padded(new Uint8Array(data), limit), "file");
  const thumb = preview
    ? await seal(key, padded(new Uint8Array(preview), limit), "preview")
    : undefined;
  return {
    key: base64(raw),
    data: file.data,
    iv: file.iv,
    preview: thumb?.data,
    previewIv: thumb?.iv,
  };
}

export async function decryptFile(
  data: ArrayBuffer,
  key: string,
  iv: string,
  variant: "file" | "preview" = "file",
): Promise<Bytes> {
  const plain = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unbase64(iv), additionalData: utf8(variant) },
      await importKey(unbase64(key)),
      data,
    ),
  );
  return unpad(plain);
}
