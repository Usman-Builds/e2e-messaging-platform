import apiClient from "../endpoints/api";
import { ENDPOINTS } from "../endpoints/endpoints";
import type { Contact, FriendRequest, UserView } from "../types/api";

export const ContactsService = {
  list: async (): Promise<Contact[]> =>
    (await apiClient.get(ENDPOINTS.CONTACTS.ROOT)).data,

  search: async (
    q: string,
  ): Promise<{ contacts: Contact[]; others: UserView[] }> =>
    (await apiClient.get(ENDPOINTS.CONTACTS.SEARCH, { params: { q } })).data,

  /** Sends a request, or accepts one already waiting from that user. */
  add: async (username: string) =>
    (await apiClient.post(ENDPOINTS.CONTACTS.ROOT, { username })).data,

  remove: async (id: number) =>
    (await apiClient.delete(ENDPOINTS.CONTACTS.ONE(id))).data,

  setPreference: async (
    id: number,
    data: { pinned?: boolean; favorite?: boolean },
  ) => (await apiClient.put(ENDPOINTS.CONTACTS.PIN(id), data)).data,

  blocked: async (): Promise<UserView[]> =>
    (await apiClient.get(ENDPOINTS.CONTACTS.BLOCKED)).data,

  block: async (id: number) =>
    (await apiClient.post(ENDPOINTS.CONTACTS.BLOCK(id))).data,

  unblock: async (id: number) =>
    (await apiClient.post(ENDPOINTS.CONTACTS.UNBLOCK(id))).data,

  incomingRequests: async (): Promise<FriendRequest[]> =>
    (await apiClient.get(ENDPOINTS.FRIENDS.INCOMING_REQUESTS)).data,

  respond: async (requestId: number, accept: boolean) =>
    (
      await apiClient.post(ENDPOINTS.FRIENDS.RESPOND_REQUEST, {
        requestId,
        accept,
      })
    ).data,
};
