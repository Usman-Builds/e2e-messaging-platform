import apiClient from "../endpoints/api";
import { ENDPOINTS } from "../endpoints/endpoints";
import type { IdentityBackup } from "../lib/crypto";
import type { AppNotification, Call, CallRecord, Story } from "../types/api";

export const KeysService = {
  mine: async (): Promise<
    IdentityBackup | { [K in keyof IdentityBackup]: null }
  > => (await apiClient.get(ENDPOINTS.KEYS.ME)).data,
  save: async (backup: IdentityBackup) =>
    apiClient.put(ENDPOINTS.KEYS.ME, backup),
};

export const NotificationsService = {
  list: async (): Promise<{ items: AppNotification[]; unread: number }> =>
    (await apiClient.get(ENDPOINTS.NOTIFICATIONS.ROOT)).data,
  read: async (ids?: number[]) =>
    apiClient.post(ENDPOINTS.NOTIFICATIONS.READ, ids ? { ids } : {}),
  vapidKey: async (): Promise<{ publicKey: string | null }> =>
    (await apiClient.get(ENDPOINTS.NOTIFICATIONS.VAPID)).data,
  subscribe: async (body: { endpoint: string; p256dh: string; auth: string }) =>
    apiClient.post(ENDPOINTS.NOTIFICATIONS.PUSH, body),
  unsubscribe: async (endpoint: string) =>
    apiClient.delete(ENDPOINTS.NOTIFICATIONS.PUSH, { data: { endpoint } }),
};

export const StatusService = {
  list: async (): Promise<Story[]> =>
    (await apiClient.get(ENDPOINTS.STATUS.ROOT)).data,
  create: async (body: {
    ciphertext: string;
    iv: string;
    mediaId?: string;
    keys: { userId: number; wrappedKey: string; iv: string }[];
  }) => apiClient.post(ENDPOINTS.STATUS.ROOT, body),
  view: async (id: number) => apiClient.post(ENDPOINTS.STATUS.VIEW(id)),
  remove: async (id: number) => apiClient.delete(ENDPOINTS.STATUS.ONE(id)),
};

export const CallsService = {
  history: async (): Promise<CallRecord[]> =>
    (await apiClient.get(ENDPOINTS.CALLS.ROOT)).data,
  iceServers: async (): Promise<{ iceServers: RTCIceServer[] }> =>
    (await apiClient.get(ENDPOINTS.CALLS.ICE)).data,
  start: async (
    type: "voice" | "video",
    conversationId: number,
  ): Promise<Call> =>
    (await apiClient.post(ENDPOINTS.CALLS.START(type), { conversationId }))
      .data,
  act: async (id: number, action: "answer" | "reject" | "end") =>
    apiClient.post(ENDPOINTS.CALLS.ACTION(id, action)),
};
