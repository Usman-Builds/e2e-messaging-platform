/**
 * 24-hour stories. Each has a one-off key, sealed to every contact's
 * post-quantum story key, and is signed with the author's account key.
 */
import { hpke } from "../mls/conversation.ts";
import {
  base64,
  fromUtf8,
  random,
  unbase64,
  utf8,
  type Bytes,
} from "../mls/encoding.ts";
import type { AccountKey } from "../mls/identity.ts";
import { sign, storyKeys, storyKeyStatement, verify } from "./account.ts";
import type { Trust } from "./trust.ts";
import type { Attachment } from "./types.ts";

export interface StoryContent {
  text?: string;
  file?: Attachment;
  /** the colour behind a status of words alone */
  background?: string;
}

export interface Recipient {
  id: number;
  identityKey: string | null;
  storyKey: string | null;
  storyKeySignature: string | null;
}

export interface SealedStory {
  ciphertext: string;
  iv: string;
  signature: string;
  mediaId?: string;
}

const context = (authorId: number) => utf8(`privy:status:v2|${authorId}`);
const keyInfo = (authorId: number, userId: number) =>
  utf8(`privy:status-key:v2|${authorId}|${userId}`);
const statement = (
  authorId: number,
  s: { ciphertext: string; iv: string; mediaId?: string },
) => `privy:status:v2|${authorId}|${s.iv}|${s.ciphertext}|${s.mediaId ?? ""}`;

const aes = (raw: Bytes) =>
  crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

export async function sealStory(
  account: AccountKey,
  authorId: number,
  trust: Trust,
  contacts: Recipient[],
  content: StoryContent,
) {
  const raw = random(32);
  const iv = random(12);
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: context(authorId) },
    await aes(raw),
    utf8(JSON.stringify(content)),
  );
  const own = await storyKeys(account, authorId);
  const suite = await hpke();
  const keys: { userId: number; wrappedKey: string }[] = [];
  const share = async (userId: number, publicKey: string) => {
    const sealed = await suite.seal(
      await suite.importPublicKey(unbase64(publicKey)),
      raw,
      keyInfo(authorId, userId),
    );
    keys.push({
      userId,
      wrappedKey: `${base64(sealed.enc)}.${base64(sealed.ct)}`,
    });
  };
  await share(authorId, own.publicKey);
  for (const contact of contacts) {
    const { id, identityKey, storyKey, storyKeySignature } = contact;
    if (!identityKey || !storyKey || !storyKeySignature) continue;
    // only a key the contact's pinned account key vouches for will do
    const pin = await trust.see(id, identityKey).catch(() => undefined);
    if (pin?.key !== identityKey) continue;
    const vouched = verify(
      identityKey,
      storyKeyStatement(id, storyKey),
      storyKeySignature,
    );
    if (vouched) await share(id, storyKey);
  }
  const sealed: SealedStory = {
    ciphertext: base64(new Uint8Array(data)),
    iv: base64(iv),
    signature: "",
    mediaId: content.file?.mediaId,
  };
  sealed.signature = sign(account, statement(authorId, sealed));
  return { ...sealed, keys };
}

export async function openStory(
  account: AccountKey,
  userId: number,
  trust: Trust,
  story: {
    userId: number;
    authorKey: string | null;
    ciphertext: string;
    iv: string;
    signature: string;
    mediaId: string | null;
    wrappedKey: string;
  },
): Promise<StoryContent> {
  const author =
    story.userId === userId ? base64(account.publicKey) : story.authorKey;
  if (!author || (await trust.see(story.userId, author)).key !== author) {
    throw new Error("The author's security key has changed");
  }
  const signed = { ...story, mediaId: story.mediaId ?? undefined };
  if (!verify(author, statement(story.userId, signed), story.signature)) {
    throw new Error("This status was not signed by its author");
  }
  const [enc, ct] = story.wrappedKey.split(".");
  const suite = await hpke();
  const raw = await suite.open(
    (await storyKeys(account, userId)).privateKey,
    unbase64(enc),
    unbase64(ct),
    keyInfo(story.userId, userId),
  );
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: unbase64(story.iv),
      additionalData: context(story.userId),
    },
    await aes(new Uint8Array(raw)),
    unbase64(story.ciphertext),
  );
  return JSON.parse(fromUtf8(new Uint8Array(plain)));
}
