/** Creating or recovering the account identity, and making this device. */
import { createDevice, type Device } from "../mls/conversation.ts";
import { base64 } from "../mls/encoding.ts";
import { type AccountKey, createAccountKey } from "../mls/identity.ts";
import { ARGON, openBackup, sealBackup, storyKeys } from "./account.ts";
import type { ServerApi, ServerIdentity } from "./http.ts";

/** A new account key. Replacing an old one removes every other device. */
export async function createIdentity(
  api: ServerApi,
  userId: number,
  passphrase: string,
  cost = ARGON,
) {
  const account = createAccountKey();
  const story = await storyKeys(account, userId);
  await api.saveIdentity({
    identityKey: base64(account.publicKey),
    backup: await sealBackup(account, passphrase, cost),
    storyKey: story.publicKey,
    storyKeySignature: story.signature,
  });
  return createDevice(account, userId);
}

export async function recoverIdentity(
  identity: ServerIdentity,
  userId: number,
  passphrase: string,
) {
  const account: AccountKey = await openBackup(identity.identityBackup!, passphrase);
  if (base64(account.publicKey) !== identity.identityKey) {
    throw new Error("The backup does not match the published key");
  }
  return createDevice(account, userId);
}

export type { Device };
