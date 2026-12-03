import { ChatsService, type Outgoing } from "../services/chats.service";
import type { ChatKeys, Content, Sealed } from "../types/api";
import {
  chatKeyContext,
  decryptJson,
  encryptJson,
  type Identity,
  messageContext,
  newRawKey,
  unwrapKey,
  wrapKey,
} from "./crypto";

/** Unwraps, caches, creates and rotates chat keys for the signed-in user. */
export class ChatKeyring {
  private cache = new Map<string, CryptoKey>();
  private pending = new Map<number, Promise<ChatKeys>>();

  constructor(
    readonly userId: number,
    readonly identity: Identity,
  ) {}

  private fetch(chatId: number) {
    let request = this.pending.get(chatId);
    if (!request) {
      request = ChatsService.keys(chatId).finally(() =>
        this.pending.delete(chatId),
      );
      this.pending.set(chatId, request);
    }
    return request;
  }

  async key(chatId: number, version: number): Promise<CryptoKey> {
    const id = `${chatId}:${version}`;
    const cached = this.cache.get(id);
    if (cached) return cached;
    const bundle = await this.fetch(chatId);
    const wrapped = bundle.keys.find((k) => k.version === version);
    if (!wrapped) throw new Error("You do not have the key for this message");
    const key = await unwrapKey(
      wrapped,
      this.identity.privateKey,
      chatKeyContext(chatId, version, this.userId),
    );
    this.cache.set(id, key);
    if (!wrapped.confirmedAt) {
      void ChatsService.confirmKey(chatId, version).catch(() => undefined);
    }
    return key;
  }

  /**
   * Returns the version to encrypt with, publishing a new key first if the chat
   * has none yet or its membership changed.
   */
  async current(chatId: number, attempt = 0): Promise<number> {
    const bundle = await ChatsService.keys(chatId);
    if (bundle.currentVersion > 0 && !bundle.needsRekey) {
      return bundle.currentVersion;
    }
    const version = bundle.currentVersion + 1;
    const raw = newRawKey();
    const keys = await Promise.all(
      bundle.members
        .filter((m) => m.publicKey)
        .map(async (m) => ({
          userId: m.userId,
          ...(await wrapKey(
            raw,
            this.identity.privateKey,
            m.publicKey!,
            chatKeyContext(chatId, version, m.userId),
          )),
        })),
    );
    try {
      await ChatsService.publishKey(
        bundle.currentVersion ? "rotate" : "initiate",
        { conversationId: chatId, version, keys },
      );
    } catch (err) {
      // someone else published first: use theirs
      const status = (err as { response?: { status?: number } }).response
        ?.status;
      if (status === 409 && attempt < 2) {
        return this.current(chatId, attempt + 1);
      }
      throw err;
    }
    return version;
  }

  async seal(chatId: number, content: Content): Promise<Outgoing> {
    const keyVersion = await this.current(chatId);
    const sealed = await encryptJson(
      await this.key(chatId, keyVersion),
      content,
      messageContext(chatId, keyVersion),
    );
    return { ...sealed, keyVersion };
  }

  async open(chatId: number, message: Sealed): Promise<Content> {
    if (!message.ciphertext || !message.iv) return {};
    return decryptJson<Content>(
      await this.key(chatId, message.keyVersion),
      { ciphertext: message.ciphertext, iv: message.iv },
      messageContext(chatId, message.keyVersion),
    );
  }
}
