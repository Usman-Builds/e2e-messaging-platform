/**
 * What a device passes on to another of the same account: its messages, the
 * keys it expects of contacts, and who it agrees belongs in each chat. Group
 * keys are never copied; the new device is added to each group in its own right.
 */
import type { StoredDetails } from "./details.ts";
import type { Pin } from "./trust.ts";
import type { Message } from "./types.ts";
import type { Vault } from "./vault.ts";

export interface Roster {
  /** people this device agrees belong in the conversation */
  allowed: number[];
  /** the other side of a one-to-one chat, fixed when first seen */
  peer?: number;
}

export interface History {
  pins?: Pin[];
  chats?: [string, Roster][];
  groups?: [string, StoredDetails][];
  messages: Message[];
}

/** Splits the history into JSON documents of roughly at most `limit` characters. */
export async function readHistory(vault: Vault, limit: number, now = Date.now()) {
  const messages = (await vault.list<Message>("msg")).filter(
    // unsent and scheduled messages stay with the device that will send them
    (m) => m.status === "sent" && (!m.expiresAt || Date.parse(m.expiresAt) > now),
  );
  const parts: string[] = [];
  let head: Omit<History, "messages"> = {
    pins: await vault.list<Pin>("pin"),
    chats: await vault.entries<Roster>("chat"),
    groups: await vault.entries<StoredDetails>("details"),
  };
  let batch: string[] = [];
  let size = 0;
  const flush = () => {
    const start = JSON.stringify(head).slice(0, -1);
    const comma = start.length > 1 ? "," : "";
    parts.push(`${start}${comma}"messages":[${batch.join(",")}]}`);
    head = {};
    batch = [];
    size = 0;
  };
  for (const message of messages) {
    const text = JSON.stringify(message);
    if (batch.length && size + text.length > limit) flush();
    batch.push(text);
    size += text.length + 1;
  }
  flush();
  return parts;
}

export async function writeHistory(vault: Vault, part: string) {
  const history = JSON.parse(part) as History;
  for (const pin of history.pins ?? []) await vault.put("pin", pin.userId, pin);
  for (const [chatId, roster] of history.chats ?? []) {
    await vault.put("chat", chatId, roster);
  }
  for (const [chatId, details] of history.groups ?? []) {
    await vault.put("details", chatId, details);
  }
  for (const message of history.messages) {
    await vault.put("msg", `${message.chatId}:${message.id}`, message);
  }
}
