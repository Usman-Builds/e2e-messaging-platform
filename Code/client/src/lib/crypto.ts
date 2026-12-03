/**
 * End-to-end encryption primitives (WebCrypto only).
 *
 * - Each user has an ECDH P-256 identity key pair.
 * - Each chat has random AES-256-GCM keys, one per version.
 * - A chat key is wrapped per member with a key derived (ECDH + HKDF) from the
 *   wrapper's private key and the member's public key.
 * - The private key is backed up on the server encrypted with a passphrase
 *   (PBKDF2-SHA256) that never leaves the browser.
 */

const subtle = () => globalThis.crypto.subtle;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
export const PBKDF2_ITERATIONS = 600_000;

export type Bytes = Uint8Array<ArrayBuffer>;

export function toBase64(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function fromBase64(text: string): Bytes {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const random = (length: number): Bytes =>
  globalThis.crypto.getRandomValues(new Uint8Array(length));

const text = (value: string): Bytes => new Uint8Array(encoder.encode(value));

async function seal(key: CryptoKey, data: BufferSource, context: string) {
  const iv = random(12);
  const sealed = await subtle().encrypt(
    { name: "AES-GCM", iv, additionalData: text(context) },
    key,
    data,
  );
  return { data: sealed, iv: toBase64(iv) };
}

function open(key: CryptoKey, data: BufferSource, iv: string, context: string) {
  return subtle().decrypt(
    { name: "AES-GCM", iv: fromBase64(iv), additionalData: text(context) },
    key,
    data,
  );
}

const importAes = (raw: BufferSource) =>
  subtle().importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

const importPrivate = (pkcs8: BufferSource) =>
  // non-extractable: scripts can use the stored key but cannot read it
  subtle().importKey("pkcs8", pkcs8, CURVE, false, ["deriveBits"]);

const importPublic = (jwk: string) =>
  subtle().importKey("jwk", JSON.parse(jwk), CURVE, false, []);

async function passphraseKey(passphrase: string, salt: Bytes) {
  const base = await subtle().importKey(
    "raw",
    text(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return subtle().deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export interface IdentityBackup {
  publicKey: string;
  encryptedPrivateKey: string;
  privateKeyIv: string;
  privateKeySalt: string;
}

export interface Identity {
  publicKey: string;
  privateKey: CryptoKey;
}

export async function createIdentity(passphrase: string) {
  const pair = await subtle().generateKey(CURVE, true, ["deriveBits"]);
  const pkcs8 = await subtle().exportKey("pkcs8", pair.privateKey);
  const publicKey = JSON.stringify(
    await subtle().exportKey("jwk", pair.publicKey),
  );
  const salt = random(16);
  const sealed = await seal(
    await passphraseKey(passphrase, salt),
    pkcs8,
    "privy:identity",
  );
  const backup: IdentityBackup = {
    publicKey,
    encryptedPrivateKey: toBase64(sealed.data),
    privateKeyIv: sealed.iv,
    privateKeySalt: toBase64(salt),
  };
  const identity: Identity = {
    publicKey,
    privateKey: await importPrivate(pkcs8),
  };
  return { backup, identity };
}

/** Throws if the passphrase is wrong. */
export async function unlockIdentity(
  backup: IdentityBackup,
  passphrase: string,
): Promise<Identity> {
  const pkcs8 = await open(
    await passphraseKey(passphrase, fromBase64(backup.privateKeySalt)),
    fromBase64(backup.encryptedPrivateKey),
    backup.privateKeyIv,
    "privy:identity",
  );
  return {
    publicKey: backup.publicKey,
    privateKey: await importPrivate(pkcs8),
  };
}

async function wrappingKey(privateKey: CryptoKey, peerPublicKey: string) {
  const shared = await subtle().deriveBits(
    { name: "ECDH", public: await importPublic(peerPublicKey) },
    privateKey,
    256,
  );
  const base = await subtle().importKey("raw", shared, "HKDF", false, [
    "deriveKey",
  ]);
  return subtle().deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(32),
      info: text("privy:wrap:v1"),
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export const newRawKey = () => random(32);

/** `context` binds the wrapped key to one purpose and recipient. */
export async function wrapKey(
  raw: Bytes,
  privateKey: CryptoKey,
  recipientPublicKey: string,
  context: string,
) {
  const sealed = await seal(
    await wrappingKey(privateKey, recipientPublicKey),
    raw,
    context,
  );
  return { wrappedKey: toBase64(sealed.data), iv: sealed.iv };
}

export async function unwrapKey(
  wrapped: { wrappedKey: string; iv: string; wrapperPublicKey: string },
  privateKey: CryptoKey,
  context: string,
) {
  const raw = await open(
    await wrappingKey(privateKey, wrapped.wrapperPublicKey),
    fromBase64(wrapped.wrappedKey),
    wrapped.iv,
    context,
  );
  return importAes(raw);
}

export const chatKeyContext = (
  chatId: number,
  version: number,
  userId: number,
) => `chat:${chatId}:v${version}:to:${userId}`;

export const messageContext = (chatId: number, version: number) =>
  `chat:${chatId}:v${version}`;

export const statusKeyContext = (ownerId: number, userId: number) =>
  `status:from:${ownerId}:to:${userId}`;

export const importRawKey = (raw: Bytes) => importAes(raw);

export async function encryptJson(
  key: CryptoKey,
  value: unknown,
  context: string,
) {
  const sealed = await seal(key, text(JSON.stringify(value)), context);
  return { ciphertext: toBase64(sealed.data), iv: sealed.iv };
}

export async function decryptJson<T>(
  key: CryptoKey,
  payload: { ciphertext: string; iv: string },
  context: string,
): Promise<T> {
  const plain = await open(
    key,
    fromBase64(payload.ciphertext),
    payload.iv,
    context,
  );
  return JSON.parse(decoder.decode(plain)) as T;
}

/** Encrypts a file (and optional thumbnail) under a fresh one-off key. */
export async function encryptFile(data: ArrayBuffer, preview?: ArrayBuffer) {
  const raw = newRawKey();
  const key = await importAes(raw);
  const file = await seal(key, data, "file");
  const thumb = preview ? await seal(key, preview, "preview") : undefined;
  return {
    key: toBase64(raw),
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
) {
  return open(await importAes(fromBase64(key)), data, iv, variant);
}

/** The same digits on both sides mean nobody swapped the public keys. */
export async function safetyNumber(a: string, b: string) {
  const point = (jwk: string) => {
    const { x, y } = JSON.parse(jwk);
    return `${x}.${y}`;
  };
  const digest = await subtle().digest(
    "SHA-256",
    text([point(a), point(b)].sort().join("|")),
  );
  const view = new DataView(digest);
  return Array.from({ length: 6 }, (_, i) =>
    String(view.getUint32(i * 4) % 100_000).padStart(5, "0"),
  ).join(" ");
}
