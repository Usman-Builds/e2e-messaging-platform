import apiClient from "../endpoints/api";
import { ENDPOINTS } from "../endpoints/endpoints";
import type { Chat, ChatKeys, Message, MessageType } from "../types/api";

export interface Outgoing {
  ciphertext: string;
  iv: string;
  keyVersion: number;
  type?: MessageType;
  replyToId?: number;
  mediaIds?: string[];
}

export const ChatsService = {
  list: async (): Promise<Chat[]> =>
    (await apiClient.get(ENDPOINTS.CHATS.ROOT)).data,
  get: async (id: number): Promise<Chat> =>
    (await apiClient.get(ENDPOINTS.CHATS.ONE(id))).data,
  open: async (userId: number): Promise<Chat> =>
    (await apiClient.post(ENDPOINTS.CHATS.ROOT, { userId })).data,

  messages: async (id: number, before?: number): Promise<Message[]> =>
    (
      await apiClient.get(ENDPOINTS.CHATS.MESSAGES(id), {
        params: { before, take: PAGE_SIZE },
      })
    ).data,
  send: async (id: number, body: Outgoing): Promise<Message> =>
    (await apiClient.post(ENDPOINTS.CHATS.MESSAGES(id), body)).data,
  schedule: async (id: number, body: Outgoing, scheduledFor: string) =>
    (
      await apiClient.post(ENDPOINTS.CHATS.ACTION(id, "schedule"), {
        ...body,
        scheduledFor,
      })
    ).data,
  scheduled: async (id: number): Promise<Message[]> =>
    (await apiClient.get(ENDPOINTS.CHATS.ACTION(id, "schedule"))).data,

  remove: async (id: number, msg: number, scope: "me" | "everyone") =>
    (
      await apiClient.delete(ENDPOINTS.CHATS.MESSAGE(id, msg), {
        params: { scope },
      })
    ).data,
  react: async (id: number, msg: number, emoji: string, add: boolean) =>
    add
      ? apiClient.post(ENDPOINTS.CHATS.REACTION(id, msg), { emoji })
      : apiClient.delete(ENDPOINTS.CHATS.REACTION(id, msg), {
          data: { emoji },
        }),
  forward: async (
    id: number,
    msg: number,
    targets: (Outgoing & { chatId: number })[],
  ) =>
    (await apiClient.post(ENDPOINTS.CHATS.FORWARD(id, msg), { targets })).data,

  read: async (id: number) =>
    apiClient.post(ENDPOINTS.CHATS.ACTION(id, "read")),
  pins: async (id: number): Promise<Message[]> =>
    (await apiClient.get(ENDPOINTS.CHATS.ACTION(id, "pins"))).data,
  starred: async (): Promise<Message[]> =>
    (await apiClient.get(ENDPOINTS.MESSAGES.STARRED)).data,
  pinMessage: async (msg: number, pinned: boolean) =>
    apiClient.post(ENDPOINTS.MESSAGES.PIN(msg), { pinned }),
  starMessage: async (msg: number, starred: boolean) =>
    apiClient.post(ENDPOINTS.MESSAGES.STAR(msg), { starred }),

  archive: async (id: number, archived: boolean) =>
    apiClient.post(ENDPOINTS.CHATS.ACTION(id, "archive"), { archived }),
  pin: async (id: number, pinned: boolean) =>
    apiClient.put(ENDPOINTS.CHATS.ACTION(id, "pin"), { pinned }),
  mute: async (id: number, muted: boolean) =>
    apiClient.put(ENDPOINTS.CHATS.ACTION(id, "mute"), { muted }),
  ephemeral: async (id: number, seconds: number | null) =>
    apiClient.post(ENDPOINTS.CHATS.ACTION(id, "ephemeral"), { seconds }),

  keys: async (id: number): Promise<ChatKeys> =>
    (await apiClient.get(ENDPOINTS.KEYS.CHAT(id))).data,
  publishKey: async (
    step: "initiate" | "rotate",
    body: {
      conversationId: number;
      version: number;
      keys: { userId: number; wrappedKey: string; iv: string }[];
    },
  ) => apiClient.post(ENDPOINTS.KEYS.EXCHANGE(step), body),
  confirmKey: async (conversationId: number, version: number) =>
    apiClient.post(ENDPOINTS.KEYS.EXCHANGE("confirm"), {
      conversationId,
      version,
    }),

  createGroup: async (data: {
    name: string;
    description?: string;
    memberIds: number[];
  }): Promise<Chat> =>
    (await apiClient.post(ENDPOINTS.GROUPS.ROOT, data)).data,
  updateGroup: async (
    id: number,
    data: { name?: string; description?: string; avatar?: string },
  ) => apiClient.put(ENDPOINTS.GROUPS.ONE(id), data),
  deleteGroup: async (id: number) =>
    apiClient.delete(ENDPOINTS.GROUPS.ONE(id)),
  addMember: async (id: number, userId: number) =>
    apiClient.post(ENDPOINTS.GROUPS.PARTICIPANTS(id), { userId }),
  removeMember: async (id: number, userId: number) =>
    apiClient.delete(ENDPOINTS.GROUPS.PARTICIPANT(id, userId)),
  setAdmin: async (id: number, userId: number, admin: boolean) =>
    admin
      ? apiClient.post(ENDPOINTS.GROUPS.ADMIN(id, userId))
      : apiClient.delete(ENDPOINTS.GROUPS.ADMIN(id, userId)),
};

export const PAGE_SIZE = 40;
