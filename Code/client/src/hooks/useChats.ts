"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSession } from "../components/providers/E2EProvider";
import { ChatsService, PAGE_SIZE } from "../services/chats.service";
import { ContactsService } from "../services/contacts.service";
import type { Content, Sealed } from "../types/api";

export const useChats = () =>
  useQuery({ queryKey: ["chats"], queryFn: ChatsService.list });

export const useContacts = () =>
  useQuery({ queryKey: ["contacts"], queryFn: ContactsService.list });

export const useMessages = (chatId: number) =>
  useInfiniteQuery({
    queryKey: ["messages", chatId],
    queryFn: ({ pageParam }) => ChatsService.messages(chatId, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) =>
      page.length === PAGE_SIZE ? page[0].id : undefined,
  });

/** Decrypts one sealed payload; results are cached by ciphertext. */
export function useContent(chatId: number, sealed?: Sealed | null) {
  const { keyring } = useSession();
  return useQuery<Content>({
    queryKey: ["plain", chatId, sealed?.keyVersion, sealed?.iv],
    queryFn: () => keyring.open(chatId, sealed!),
    enabled: !!sealed?.ciphertext,
    staleTime: Infinity,
    retry: false,
  });
}
