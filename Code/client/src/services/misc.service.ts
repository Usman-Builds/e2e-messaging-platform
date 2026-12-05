import apiClient from "../endpoints/api";
import { ENDPOINTS } from "../endpoints/endpoints";
import type { SealedStory } from "../lib/messaging/stories";
import type {
  AppNotification,
  Call,
  CallRecord,
  GroupCall,
  GroupCallSettings,
  Story,
  TrackKind,
} from "../types/api";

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
  create: async (
    body: SealedStory & { keys: { userId: number; wrappedKey: string }[] },
  ) => apiClient.post(ENDPOINTS.STATUS.ROOT, body),
  view: async (id: number) => apiClient.post(ENDPOINTS.STATUS.VIEW(id)),
  like: async (id: number, liked: boolean) =>
    apiClient.put(ENDPOINTS.STATUS.LIKE(id), { liked }),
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

const group = (id: number, action: string) =>
  ENDPOINTS.CALLS.GROUP_ACTION(id, action);

export const GroupCallsService = {
  settings: async (): Promise<GroupCallSettings> =>
    (await apiClient.get(ENDPOINTS.CALLS.GROUP_SETTINGS)).data,
  active: async (): Promise<GroupCall[]> =>
    (await apiClient.get(ENDPOINTS.CALLS.GROUP)).data,
  start: async (
    conversationId: number,
    type: "VOICE" | "VIDEO",
  ): Promise<GroupCall> =>
    (await apiClient.post(ENDPOINTS.CALLS.GROUP, { conversationId, type }))
      .data,
  join: async (id: number): Promise<GroupCall> =>
    (await apiClient.post(group(id, "join"))).data,
  publish: async (
    id: number,
    sdp: string,
    tracks: { mid: string; kind: TrackKind }[],
  ): Promise<{ sdp: string }> =>
    (await apiClient.post(group(id, "publish"), { sdp, tracks })).data,
  ready: async (id: number) => apiClient.post(group(id, "ready")),
  subscribe: async (
    id: number,
  ): Promise<{
    sdp?: string;
    tracks: {
      mid: string;
      kind: TrackKind;
      userId: number;
      deviceId: string;
      joinKey: string;
    }[];
  }> => (await apiClient.post(group(id, "subscribe"))).data,
  answer: async (id: number, sdp: string) =>
    apiClient.put(group(id, "answer"), { sdp }),
  leave: async (id: number) => apiClient.post(group(id, "leave")),
  decline: async (id: number) => apiClient.post(group(id, "decline")),
};
