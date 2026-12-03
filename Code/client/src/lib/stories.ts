import { KeysService, StatusService } from "../services/misc.service";
import type { Attachment, Contact, Story } from "../types/api";
import type { ChatKeyring } from "./chatKeys";
import {
  decryptJson,
  encryptJson,
  importRawKey,
  newRawKey,
  statusKeyContext,
  unwrapKey,
  wrapKey,
} from "./crypto";

export interface StoryContent {
  text?: string;
  file?: Attachment;
}

/** One fresh key per story, wrapped for each contact with encryption set up. */
export async function postStory(
  keyring: ChatKeyring,
  contacts: Contact[],
  content: StoryContent,
) {
  const mine = await KeysService.mine();
  const raw = newRawKey();
  const recipients = [
    { id: keyring.userId, publicKey: mine.publicKey },
    ...contacts,
  ].filter((r) => r.publicKey);
  const keys = await Promise.all(
    recipients.map(async (r) => ({
      userId: r.id,
      ...(await wrapKey(
        raw,
        keyring.identity.privateKey,
        r.publicKey!,
        statusKeyContext(keyring.userId, r.id),
      )),
    })),
  );
  const sealed = await encryptJson(await importRawKey(raw), content, "status");
  await StatusService.create({
    ...sealed,
    mediaId: content.file?.mediaId,
    keys,
  });
}

export async function openStory(keyring: ChatKeyring, story: Story) {
  const key = await unwrapKey(
    story.key,
    keyring.identity.privateKey,
    statusKeyContext(story.userId, keyring.userId),
  );
  return decryptJson<StoryContent>(key, story, "status");
}
