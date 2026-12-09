/**
 * The account identity: how it is backed up under the user's passphrase, and
 * the other keys derived from it.
 */
import { ed25519 } from "@noble/curves/ed25519.js";
import { argon2idAsync } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { hpke } from "../mls/conversation.ts";
import { base64, copy, random, unbase64, utf8, type Bytes } from "../mls/encoding.ts";
import type { AccountKey } from "../mls/identity.ts";

/**
 * Argon2id cost: memory in KiB, passes, lanes. The server holds the sealed
 * backup, so anyone who gets the database can guess passphrases offline; this
 * is what each guess costs. A backup records its own cost, so ones made at the
 * earlier 19 MiB, 2 passes still open.
 */
export const ARGON = { m: 65_536, t: 3, p: 1 };

export const accountFromSecret = (secretKey: Bytes): AccountKey => ({
  secretKey,
  publicKey: copy(ed25519.getPublicKey(secretKey)),
});

const derive = (secret: Uint8Array, purpose: string, length = 32) =>
  copy(hkdf(sha512, secret, undefined, utf8(purpose), length));

async function passphraseKey(
  passphrase: string,
  salt: Bytes,
  cost: typeof ARGON,
) {
  const raw = await argon2idAsync(utf8(passphrase.normalize("NFKC")), salt, {
    ...cost,
    dkLen: 32,
  });
  return crypto.subtle.importKey("raw", copy(raw), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

const BACKUP_CONTEXT = utf8("privy:account-backup:v1");

/** The account secret, readable only with the passphrase. */
export async function sealBackup(
  account: AccountKey,
  passphrase: string,
  cost = ARGON,
) {
  const salt = random(16);
  const iv = random(12);
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: BACKUP_CONTEXT },
    await passphraseKey(passphrase, salt, cost),
    account.secretKey,
  );
  return JSON.stringify({
    v: 1,
    kdf: "argon2id",
    ...cost,
    salt: base64(salt),
    iv: base64(iv),
    data: base64(new Uint8Array(data)),
  });
}

export async function openBackup(backup: string, passphrase: string) {
  const value = JSON.parse(backup);
  if (value.v !== 1 || value.kdf !== "argon2id") {
    throw new Error("Unknown backup format");
  }
  // the server stores the cost, so refuse values chosen to weaken or stall us
  if (!(value.m >= 1024 && value.m <= 262_144 && value.t >= 1 && value.t <= 10)) {
    throw new Error("Unreasonable backup settings");
  }
  const key = await passphraseKey(passphrase, unbase64(value.salt), {
    m: value.m,
    t: value.t,
    p: 1,
  });
  const secret = await crypto.subtle
    .decrypt(
      { name: "AES-GCM", iv: unbase64(value.iv), additionalData: BACKUP_CONTEXT },
      key,
      unbase64(value.data),
    )
    .catch(() => {
      throw new Error("Wrong passphrase");
    });
  return accountFromSecret(new Uint8Array(secret));
}

export const sign = (account: AccountKey, statement: string) =>
  base64(ed25519.sign(utf8(statement), account.secretKey));

export function verify(accountKey: string, statement: string, signature: string) {
  try {
    return ed25519.verify(unbase64(signature), utf8(statement), unbase64(accountKey));
  } catch {
    return false;
  }
}

/** Wraps this device's local storage key so a passphrase can recover it. */
export const vaultWrappingKey = (account: AccountKey) =>
  crypto.subtle.importKey(
    "raw",
    derive(account.secretKey, "privy:vault:v1"),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );

/** The post-quantum key pair others use to send this account status keys. */
export async function storyKeys(account: AccountKey, userId: number) {
  const suite = await hpke();
  const pair = await suite.deriveKeyPair(
    derive(account.secretKey, "privy:story-key:v1", 64),
  );
  const publicKey = base64(await suite.exportPublicKey(pair.publicKey));
  return {
    privateKey: pair.privateKey,
    publicKey,
    signature: sign(account, storyKeyStatement(userId, publicKey)),
  };
}

export const storyKeyStatement = (userId: number, publicKey: string) =>
  `privy:story-key:v1|${userId}|${publicKey}`;
