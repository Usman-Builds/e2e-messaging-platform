import apiClient from "../endpoints/api";
import { ENDPOINTS } from "../endpoints/endpoints";
import type { ServerChat } from "../types/api";

export const ChatsService = {
  list: async (): Promise<ServerChat[]> =>
    (await apiClient.get(ENDPOINTS.CHATS.ROOT)).data,
  get: async (id: number): Promise<ServerChat> =>
    (await apiClient.get(ENDPOINTS.CHATS.ONE(id))).data,
  open: async (userId: number): Promise<ServerChat> =>
    (await apiClient.post(ENDPOINTS.CHATS.ROOT, { userId })).data,
  /** clears this chat's notifications */
  read: async (id: number) =>
    apiClient.post(ENDPOINTS.CHATS.ACTION(id, "read")),

  archive: async (id: number, archived: boolean) =>
    apiClient.post(ENDPOINTS.CHATS.ACTION(id, "archive"), { archived }),
  pin: async (id: number, pinned: boolean) =>
    apiClient.put(ENDPOINTS.CHATS.ACTION(id, "pin"), { pinned }),
  mute: async (id: number, muted: boolean) =>
    apiClient.put(ENDPOINTS.CHATS.ACTION(id, "mute"), { muted }),
  ephemeral: async (id: number, seconds: number | null) =>
    apiClient.post(ENDPOINTS.CHATS.ACTION(id, "ephemeral"), { seconds }),

  createGroup: async (data: {
    name: string;
    description?: string;
    memberIds: number[];
  }): Promise<ServerChat> =>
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

