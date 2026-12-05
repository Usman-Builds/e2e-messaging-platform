"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useSession } from "../components/providers/E2EProvider";
import { ChatsService } from "../services/chats.service";
import { ContactsService } from "../services/contacts.service";
import type { Chat, ServerChat } from "../types/api";

/**
 * The server's chats, with the last message and unread count from this device.
 * The two are fetched apart: a new message changes only what is held here. The
 * list as last seen shows at once while the server is still being asked.
 */
export function useChats() {
  const { messenger } = useSession();
  const server = useQuery({
    queryKey: ["chats"],
    queryFn: async () => {
      const list = await ChatsService.list();
      void messenger.saveChats(list).catch(() => undefined);
      return list;
    },
  });
  const saved = useQuery({
    queryKey: ["saved-chats"],
    queryFn: async () => (await messenger.savedChats<ServerChat[]>()) ?? null,
    networkMode: "always",
    staleTime: Infinity,
  });
  const list = server.data ?? saved.data ?? undefined;
  const local = useQuery({
    queryKey: ["chat-summaries", list?.map((c) => `${c.id}:${c.type}`).join()],
    queryFn: async () =>
      new Map(
        await Promise.all(
          list!.map(async (chat) => {
            const { last, unread } = await messenger.summary(chat.id);
            const details =
              chat.type === "GROUP"
                ? await messenger.details(chat.id)
                : undefined;
            return [chat.id, { last, unread, details }] as const;
          }),
        ),
      ),
    enabled: !!list,
    placeholderData: keepPreviousData,
    networkMode: "always",
  });

  const data = useMemo(() => {
    if (!list || !local.data) return undefined;
    const chats = list.map((chat): Chat => {
      const here = local.data.get(chat.id);
      return {
        ...chat,
        name: here?.details?.name,
        description: here?.details?.description,
        avatar: here?.details?.avatar,
        lastMessage: here?.last ?? null,
        unreadCount: here?.unread ?? 0,
      };
    });
    const activity = (c: Chat) =>
      Date.parse(c.lastMessage?.createdAt ?? c.createdAt);
    return chats.sort(
      (a, b) =>
        Number(b.me.pinned) - Number(a.me.pinned) || activity(b) - activity(a),
    );
  }, [list, local.data]);

  const isError = !data && server.isError;
  return {
    data,
    error: server.error,
    isError,
    isSuccess: !!data,
    isPending: !data && !isError,
  };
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
