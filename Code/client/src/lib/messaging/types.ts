export type MessageType =
  | "TEXT"
  | "IMAGE"
  | "VIDEO"
  | "FILE"
  | "AUDIO"
  | "SYSTEM";

export interface Attachment {
  mediaId: string;
  key: string;
  iv: string;
  previewIv?: string;
  name: string;
  mime: string;
  size: number;
  /** the plaintext was padded to hide its exact size */
  padded?: boolean;
}

/** What a person wrote or attached. */
export interface Content {
  text?: string;
  files?: Attachment[];
}

export interface Quote {
  id: string;
  senderId: number;
  type: MessageType;
  content: Content;
}

export interface Receipt {
  userId: number;
  deliveredAt: string | null;
  readAt: string | null;
}

/** A message as this device remembers it. The server keeps no copy. */
export interface Message {
  id: string;
  chatId: number;
  senderId: number;
  type: MessageType;
  content: Content;
  replyTo: Quote | null;
  forwarded: boolean;
  scheduledFor: string | null;
  sentAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  deleted: boolean;
  pinned: boolean;
  starred: boolean;
  reactions: { userId: number; emoji: string }[];
  receipts: Receipt[];
  status: "scheduled" | "pending" | "sent" | "failed";
  /** it failed for want of a connection, so it is sent again by itself */
  unsent?: boolean;
  /** read on this device */
  seen: boolean;
  /** the position the server gave it, which every device agrees on */
  order: number;
  /** a notice generated from the group's cryptographic state */
  notice?: Notice;
}

export type Notice =
  | { kind: "added" | "removed"; by: number; users: number[] }
  | { kind: "device-added" | "device-removed"; by: number; user: number }
  | { kind: "joined" }
  | { kind: "gap" };

/** The plaintext inside an MLS application message. */
export type Payload = { seq: number } & (
  | {
      t: "message";
      id: string;
      sentAt: number;
      type: MessageType;
      content: Content;
      replyTo?: Quote;
      forwarded?: boolean;
      /** seconds until it disappears */
      ttl?: number;
      /** the key log as the sender sees it */
      head?: { size: number; root: string };
    }
  | {
      t: "details";
      version: number;
      name: string;
      description: string;
      avatar?: string;
    }
  | { t: "reaction"; id: string; emoji: string; add: boolean }
  | { t: "delete"; id: string }
  | { t: "pin"; id: string; pinned: boolean }
  | { t: "receipt"; kind: "delivered" | "read"; ids: string[] }
);

export type Event =
  Payload extends infer P ? (P extends unknown ? Omit<P, "seq"> : never) : never;
