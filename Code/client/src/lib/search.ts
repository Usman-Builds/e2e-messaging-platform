import { ChatsService, PAGE_SIZE } from "../services/chats.service";
import type { Content, Message } from "../types/api";
import type { ChatKeyring } from "./chatKeys";

const MAX_PAGES = 25;

export interface Hit {
  message: Message;
  content: Content;
}

/**
 * Message search runs here, not on the server: the server cannot read text.
 * Looks through the newest `MAX_PAGES` pages of each chat.
 */
export async function searchMessages(
  keyring: ChatKeyring,
  chatIds: number[],
  query: string,
): Promise<Hit[]> {
  const needle = query.trim().toLowerCase();
  const hits: Hit[] = [];
  for (const chatId of chatIds) {
    let before: number | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const messages = await ChatsService.messages(chatId, before);
      for (const message of messages) {
        const content = await keyring.open(chatId, message).catch(() => null);
        if (!content) continue;
        const haystack = [content.text, ...(content.files ?? []).map((f) => f.name)]
          .join(" ")
          .toLowerCase();
        if (haystack.includes(needle)) hits.push({ message, content });
      }
      if (messages.length < PAGE_SIZE) break;
      before = messages[0].id;
    }
  }
  return hits.sort((a, b) => b.message.id - a.message.id);
}
