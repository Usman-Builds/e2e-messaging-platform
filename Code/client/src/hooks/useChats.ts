"use client";

import { useQuery } from "@tanstack/react-query";
import { useSession } from "../components/providers/E2EProvider";
import { ChatsService } from "../services/chats.service";
import { ContactsService } from "../services/contacts.service";
import type { Chat } from "../types/api";

/** The server's chats, with the last message and unread count from this device. */
export function useChats() {
  const { messenger } = useSession();
  return useQuery({
    queryKey: ["chats"],
    queryFn: async () => {
      const chats = await Promise.all(
        (await ChatsService.list()).map(async (chat): Promise<Chat> => {
          const { last, unread } = await messenger.summary(chat.id);
          const details =
            chat.type === "GROUP"
              ? await messenger.details(chat.id)
              : undefined;
          return {
            ...chat,
            name: details?.name,
            description: details?.description,
            avatar: details?.avatar,
            lastMessage: last,
            unreadCount: unread,
          };
        }),
      );
      const activity = (c: Chat) =>
        Date.parse(c.lastMessage?.createdAt ?? c.createdAt);
      return chats.sort(
        (a, b) =>
          Number(b.me.pinned) - Number(a.me.pinned) || activity(b) - activity(a),
      );
    },
  });
}

export const useContacts = () =>
  useQuery({ queryKey: ["contacts"], queryFn: ContactsService.list });

/** Messages live on this device, so reading them needs no network. */
export function useMessages(chatId: number) {
  const { messenger } = useSession();
  return useQuery({
    queryKey: ["messages", chatId],
    queryFn: () => messenger.messages(chatId),
    networkMode: "always",
  });
}

/** Who can read a chat according to its cryptographic state, and warnings. */
export function useRoster(chatId: number, userIds: number[]) {
  const { messenger } = useSession();
  return useQuery({
    queryKey: ["roster", chatId, userIds.join()],
    queryFn: async () => ({
      roster: (await messenger.roster(chatId)) ?? null,
      warnings: await messenger.trust.warnings(userIds),
    }),
    networkMode: "always",
  });
}
