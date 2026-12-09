/**
 * Who a device belongs to.
 *
 * An account has a long-term Ed25519 identity key. Every device generates its
 * own signature key, and the account key certifies it. The server stores and
 * relays these certificates but cannot create one, so it cannot slip a device
 * of its own into a conversation.
 */
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha512 } from "@noble/hashes/sha2.js";
import type { AuthenticationService, Credential } from "ts-mls";
import { base64, fromUtf8, unbase64, utf8, type Bytes } from "./encoding.ts";

export interface AccountKey {
  secretKey: Bytes;
  publicKey: Bytes;
}

export interface DeviceId {
  userId: number;
  deviceId: string;
}

export interface DeviceCertificate extends DeviceId {
  accountKey: string;
  signature: string;
}

/** Remembers the account key first seen for each user, per device. */
export interface PinStore {
  get(userId: number): Promise<string | undefined>;
  set(userId: number, accountKey: string): Promise<void>;
  /**
   * Called when a user presents a different key. Resolving to true accepts it
   * (after recording a warning); otherwise the device is refused.
   */
  changed?(userId: number, accountKey: string): Promise<boolean>;
}

export class IdentityChangedError extends Error {
  readonly userId: number;
  readonly accountKey: string;

  constructor(userId: number, accountKey: string) {
    super(`The security key of user ${userId} has changed`);
    this.name = "IdentityChangedError";
    this.userId = userId;
    this.accountKey = accountKey;
  }
}

export function createAccountKey(): AccountKey {
  const { secretKey, publicKey } = ed25519.keygen();
  return {
    secretKey: new Uint8Array(secretKey),
    publicKey: new Uint8Array(publicKey),
  };
}

const statement = (device: DeviceId, deviceKey: Uint8Array) =>
  utf8(
    `privy:device:v1|${device.userId}|${device.deviceId}|${base64(deviceKey)}`,
  );

export function certifyDevice(
  account: AccountKey,
  device: DeviceId,
  deviceKey: Uint8Array,
): DeviceCertificate {
  return {
    userId: device.userId,
    deviceId: device.deviceId,
    accountKey: base64(account.publicKey),
    signature: base64(
      ed25519.sign(statement(device, deviceKey), account.secretKey),
    ),
  };
}

export const toCredential = (certificate: DeviceCertificate): Credential => ({
  // 1 is the MLS "basic" credential
  credentialType: 1,
  identity: utf8(JSON.stringify(certificate)),
});

export function readCertificate(credential: Credential): DeviceCertificate {
  if (credential.credentialType !== 1 || !("identity" in credential)) {
    throw new Error("Unsupported credential");
  }
  const value = JSON.parse(fromUtf8(credential.identity)) as DeviceCertificate;
  if (
    !Number.isSafeInteger(value.userId) ||
    typeof value.deviceId !== "string" ||
    typeof value.accountKey !== "string" ||
    typeof value.signature !== "string"
  ) {
    throw new Error("Malformed credential");
  }
  return value;
}

export function verifyCertificate(
  certificate: DeviceCertificate,
  deviceKey: Uint8Array,
) {
  try {
    return ed25519.verify(
      unbase64(certificate.signature),
      statement(certificate, deviceKey),
      unbase64(certificate.accountKey),
    );
  } catch {
    return false;
  }
}

/**
 * Decides which devices MLS accepts. Rejections are recorded in `failures`
 * because MLS itself only reports that authentication failed.
 */
export function authenticator(pins: PinStore) {
  const failures: Error[] = [];

  const check = async (credential: Credential, deviceKey: Uint8Array) => {
    const certificate = readCertificate(credential);
    if (!verifyCertificate(certificate, deviceKey)) {
      throw new Error(
        `A device claiming to be user ${certificate.userId} is not certified`,
      );
    }
    const pinned = await pins.get(certificate.userId);
    if (pinned === undefined) {
      await pins.set(certificate.userId, certificate.accountKey);
    } else if (
      pinned !== certificate.accountKey &&
      !(await pins.changed?.(certificate.userId, certificate.accountKey))
    ) {
      throw new IdentityChangedError(certificate.userId, certificate.accountKey);
    }
  };

  const service: AuthenticationService = {
    batchSize: 1,
    async validateCredentialBatch(batches) {
      for (const item of batches.flat()) {
        try {
          await check(item.credential, item.signaturePublicKey);
        } catch (err) {
          failures.push(err as Error);
          return { kind: "error", error: (err as Error).message };
        }
      }
      return { kind: "ok" };
    },
  };

  return { service, failures };
}

/**
 * Sixty digits derived from both account keys. They match on both sides only if
 * neither was shown a substitute key.
 */
export function safetyNumber(
  a: { userId: number; accountKey: string },
  b: { userId: number; accountKey: string },
) {
  const parts = [a, b]
    .sort((x, y) => x.userId - y.userId)
    .map((p) => `${p.userId}:${p.accountKey}`);
  const digest = sha512(utf8(`privy:safety:v1|${parts.join("|")}`));
  const view = new DataView(digest.buffer, digest.byteOffset);
  return Array.from({ length: 12 }, (_, i) =>
    String(view.getUint32(i * 4) % 100_000).padStart(5, "0"),
  ).join(" ");
}
