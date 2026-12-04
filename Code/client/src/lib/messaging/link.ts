/**
 * Linking a new device through one the user already trusts.
 *
 * The new device makes a random secret and shows it, as a QR code and as text.
 * It never reaches the server. The new device authenticates a fresh public key
 * with it; the trusted device answers with the account key, and the history,
 * encrypted to that key and to the secret together. So the server can neither
 * pose as the new device nor forge an answer, and the secret alone, learnt
 * later, opens nothing.
 */
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { hpke } from "../mls/conversation.ts";
import {
  base64,
  copy,
  fromUtf8,
  random,
  unbase64,
  utf8,
  type Bytes,
} from "../mls/encoding.ts";
import type { AccountKey } from "../mls/identity.ts";
import { accountFromSecret } from "./account.ts";
import type { ServerApi } from "./http.ts";
import type { Attachment } from "./types.ts";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const PREFIX = "PRIVYLINK";
const SECRET_BYTES = 16;
const CODE_LENGTH = Math.ceil((SECRET_BYTES * 8) / 5);

/** Crockford base32: no letters that read like digits. */
export function formatCode(secret: Uint8Array) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of secret) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) out += ALPHABET[(value << (5 - bits)) & 31];
  return out.match(/.{1,5}/g)!.join("-");
}

export const qrText = (code: string) => `${PREFIX}:${code}`;

/** Accepts what was scanned or typed, however it was spaced. */
export function parseCode(text: string): Bytes {
  const code = text
    .toUpperCase()
    .replace(/^\s*PRIVYLINK:/, "")
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (code.length !== CODE_LENGTH) throw new Error("That code is not complete");
  const out = new Uint8Array(SECRET_BYTES);
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const char of code) {
    const digit = ALPHABET.indexOf(char);
    if (digit < 0) throw new Error("That is not a linking code");
    value = ((value << 5) | digit) & 0xffff;
    bits += 5;
    if (bits >= 8 && at < SECRET_BYTES) {
      out[at++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return out;
}

const statement = (userId: number, publicKey: string) =>
  utf8(`privy:link:v1|${userId}|${publicKey}`);

const prove = (secret: Bytes, userId: number, publicKey: string) =>
  base64(
    copy(
      hmac(
        sha512,
        hkdf(sha512, secret, undefined, utf8("privy:link:proof:v1"), 64),
        statement(userId, publicKey),
      ).subarray(0, 32),
    ),
  );

function bundleKey(secret: Bytes, shared: Uint8Array) {
  const input = new Uint8Array(shared.length + secret.length);
  input.set(shared);
  input.set(secret, shared.length);
  return crypto.subtle.importKey(
    "raw",
    copy(hkdf(sha512, input, undefined, utf8("privy:link:bundle:v1"), 32)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}

const keyInfo = (userId: number) => utf8(`privy:link:key:v1|${userId}`);

/** Where the history goes: encrypted uploads only this account can fetch. */
export interface Transfer {
  store(data: Bytes): Promise<Attachment>;
  fetch(file: Attachment): Promise<Bytes>;
}

interface Grant {
  secretKey: string;
  history: Attachment[];
}

/** On the new device: returns the code to show, and a way to await approval. */
export async function requestLink(api: ServerApi, userId: number) {
  const secret = random(SECRET_BYTES);
  const suite = await hpke();
  const pair = await suite.generateKeyPair();
  const publicKey = base64(await suite.exportPublicKey(pair.publicKey));
  const { id } = await api.links.request({
    publicKey,
    proof: prove(secret, userId, publicKey),
  });

  /** Undefined until a trusted device has approved. */
  const poll = async (published: string) => {
    const { bundle } = await api.links.collect(id);
    if (!bundle) return undefined;
    const sealed = JSON.parse(bundle);
    const shared = await suite.open(
      pair.privateKey,
      unbase64(sealed.enc),
      unbase64(sealed.ct),
      keyInfo(userId),
    );
    const plain = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: unbase64(sealed.iv),
        additionalData: statement(userId, publicKey),
      },
      await bundleKey(secret, new Uint8Array(shared)),
      unbase64(sealed.data),
    );
    const grant = JSON.parse(fromUtf8(new Uint8Array(plain))) as Grant;
    const account = accountFromSecret(unbase64(grant.secretKey));
    if (base64(account.publicKey) !== published) {
      throw new Error("The other device holds a different account key");
    }
    return { account, history: grant.history };
  };

  return { code: formatCode(secret), poll, cancel: () => api.links.cancel(id) };
}

/**
 * On the trusted device. `history` is read only once the request has proved it
 * came from the device showing the code.
 */
export async function approveLink(
  api: ServerApi,
  userId: number,
  account: AccountKey,
  code: string,
  history: () => Promise<Attachment[]>,
) {
  const secret = parseCode(code);
  const request = (await api.links.pending()).find(
    (r) => prove(secret, userId, r.publicKey) === r.proof,
  );
  if (!request) {
    throw new Error("No new device is waiting with that code");
  }
  const grant: Grant = {
    secretKey: base64(account.secretKey),
    history: await history(),
  };
  const suite = await hpke();
  const shared = random(32);
  const wrapped = await suite.seal(
    await suite.importPublicKey(unbase64(request.publicKey)),
    shared,
    keyInfo(userId),
  );
  const iv = random(12);
  const data = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: statement(userId, request.publicKey),
    },
    await bundleKey(secret, shared),
    utf8(JSON.stringify(grant)),
  );
  await api.links.answer(
    request.id,
    JSON.stringify({
      enc: base64(wrapped.enc),
      ct: base64(wrapped.ct),
      iv: base64(iv),
      data: base64(new Uint8Array(data)),
    }),
  );
}
