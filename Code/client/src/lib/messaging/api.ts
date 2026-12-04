/** What the engine needs from the server, which only orders and relays. */
import type { LogPage } from "./keylog.ts";

export interface ChatInfo {
  id: number;
  type: "DIRECT" | "GROUP";
  participants: number[];
  /** may delete other people's messages */
  moderators: number[];
  disappearingSeconds: number | null;
}

export interface DeviceRef {
  deviceId: string;
  userId: number;
}

export interface GroupStatus {
  epoch: number;
  exists: boolean;
  joined: boolean;
  members: DeviceRef[];
  missing: DeviceRef[];
  stale: DeviceRef[];
}

export interface Delivery {
  id: number;
  chatId: number;
  kind: "WELCOME" | "COMMIT" | "MESSAGE";
  epoch: number;
  data: string;
  createdAt: string;
}

export interface DeliveryApi {
  /** the key transparency log from entry `from` on */
  log(from: number): Promise<LogPage>;
  register(device: {
    id: string;
    name: string;
    signatureKey: string;
  }): Promise<unknown>;
  keyPackages(): Promise<{ available: number; lastResort: boolean }>;
  publishKeyPackages(body: {
    packages: string[];
    lastResort?: string;
  }): Promise<unknown>;
  chat(chatId: number): Promise<ChatInfo>;
  state(chatId: number): Promise<GroupStatus>;
  claim(
    chatId: number,
    deviceIds: string[],
  ): Promise<(DeviceRef & { keyPackage: string })[]>;
  commit(
    chatId: number,
    body: {
      epoch: number;
      commit: string;
      welcome?: string;
      added: string[];
      removed: string[];
    },
  ): Promise<unknown>;
  send(
    chatId: number,
    body: {
      epoch: number;
      data: string;
      notify?: boolean;
      mediaIds?: string[];
      mediaSeconds?: number;
    },
  ): Promise<{ id: number; sentAt: string }>;
  resync(chatId: number): Promise<unknown>;
  releaseMedia(chatId: number, mediaId: string): Promise<unknown>;
  sync(): Promise<{ deliveries: Delivery[]; more: boolean }>;
  ack(chats: { chatId: number; upTo: number }[]): Promise<unknown>;
}

export const httpStatus = (err: unknown): number | undefined => {
  const e = err as { status?: number; response?: { status?: number } };
  return e?.response?.status ?? e?.status;
};
