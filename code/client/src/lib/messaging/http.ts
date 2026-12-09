/** The server's delivery service, over whatever sends the HTTP requests. */
import type { ChatInfo, DeliveryApi } from "./api.ts";

export type Request = <T>(
  method: "get" | "post" | "put" | "delete",
  path: string,
  body?: unknown,
) => Promise<T>;

export interface ServerIdentity {
  identityKey: string | null;
  identityBackup: string | null;
}

export interface NewIdentity {
  identityKey: string;
  backup: string;
  storyKey: string;
  storyKeySignature: string;
}

export interface DeviceInfo {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

interface ServerChat {
  id: number;
  type: "DIRECT" | "GROUP";
  disappearingSeconds: number | null;
  participants: { role: string; user: { id: number } }[];
}

const chatInfo = (chat: ServerChat): ChatInfo => ({
  id: chat.id,
  type: chat.type,
  disappearingSeconds: chat.disappearingSeconds,
  participants: chat.participants.map((p) => p.user.id),
  moderators:
    chat.type === "GROUP"
      ? chat.participants.filter((p) => p.role !== "MEMBER").map((p) => p.user.id)
      : [],
});

export interface LinkRequest {
  id: string;
  publicKey: string;
  proof: string;
}

export function serverApi(request: Request) {
  const chat = (id: number) => `/mls/chats/${id}`;
  const delivery: DeliveryApi = {
    log: (from) => request("get", `/mls/log?from=${from}`),
    register: (device) => request("post", "/mls/devices", device),
    keyPackages: () => request("get", "/mls/key-packages"),
    publishKeyPackages: (body) => request("post", "/mls/key-packages", body),
    chat: async (id) => chatInfo(await request("get", `/chats/${id}`)),
    state: (id) => request("get", chat(id)),
    claim: (id, deviceIds) => request("post", `${chat(id)}/claim`, { deviceIds }),
    commit: (id, body) => request("post", `${chat(id)}/commit`, body),
    send: (id, body) => request("post", `${chat(id)}/messages`, body),
    resync: (id) => request("post", `${chat(id)}/resync`),
    releaseMedia: (id, mediaId) => request("delete", `${chat(id)}/media/${mediaId}`),
    sync: () => request("get", "/mls/sync"),
    ack: (chats) => request("post", "/mls/ack", { chats }),
  };
  return {
    delivery,
    identity: () => request<ServerIdentity>("get", "/mls/identity"),
    saveIdentity: (body: NewIdentity) => request("put", "/mls/identity", body),
    devices: () => request<DeviceInfo[]>("get", "/mls/devices"),
    /** the mailbox through which a trusted device approves a new one */
    links: {
      request: (body: { publicKey: string; proof: string }) =>
        request<{ id: string }>("post", "/mls/links", body),
      pending: () => request<LinkRequest[]>("get", "/mls/links"),
      answer: (id: string, bundle: string) =>
        request<unknown>("post", `/mls/links/${id}/bundle`, { bundle }),
      collect: (id: string) =>
        request<{ bundle: string | null }>("get", `/mls/links/${id}`),
      cancel: (id: string) => request<unknown>("delete", `/mls/links/${id}`),
    },
    removeDevice: (id: string) =>
      request("delete", `/mls/devices/${encodeURIComponent(id)}`),
  };
}

export type ServerApi = ReturnType<typeof serverApi>;
