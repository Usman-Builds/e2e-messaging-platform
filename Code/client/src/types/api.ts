export interface UserView {
  id: number;
  name: string;
  username: string | null;
  avatar: string | null;
  status: string | null;
  publicKey: string | null;
  online: boolean;
  lastSeenAt: string | null;
}

export type Visibility = "EVERYONE" | "CONTACTS" | "NOBODY";

export interface Me {
  id: number;
  name: string;
  username: string | null;
  email: string;
  avatar: string | null;
  bio: string | null;
  darkMode: boolean;
  readReciepts: boolean;
  onlineStatus: boolean;
  groupAdd: boolean;
  lastSeenVisibility: Visibility;
  avatarVisibility: Visibility;
  notifyMessages: boolean;
  notifyGroups: boolean;
  notifyEmail: boolean;
  notifySms: boolean;
  phone: string | null;
  twoFactorEnabled: boolean;
  isUsername: boolean;
  hasPassword: boolean;
}

export interface Contact extends UserView {
  pinned: boolean;
  favorite: boolean;
}

export type MessageType =
  | "TEXT"
  | "IMAGE"
  | "VIDEO"
  | "FILE"
  | "AUDIO"
  | "SYSTEM";

export interface Sealed {
  ciphertext: string | null;
  iv: string | null;
  keyVersion: number;
}

export interface Message extends Sealed {
  id: number;
  chatId: number;
  senderId: number;
  type: MessageType;
  replyTo: (Sealed & { id: number; senderId: number; type: MessageType }) | null;
  forwarded: boolean;
  scheduledFor: string | null;
  sentAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  deleted: boolean;
  pinned: boolean;
  starred: boolean;
  mediaIds: string[];
  reactions: { userId: number; emoji: string }[];
  receipts: {
    userId: number;
    deliveredAt: string | null;
    readAt: string | null;
  }[];
}

export type Role = "OWNER" | "ADMIN" | "MEMBER";

export interface Chat {
  id: number;
  type: "DIRECT" | "GROUP";
  name: string | null;
  description: string | null;
  avatar: string | null;
  currentKeyVersion: number;
  needsRekey: boolean;
  disappearingSeconds: number | null;
  createdAt: string;
  me: { role: Role; muted: boolean; pinned: boolean; archived: boolean };
  participants: { role: Role; user: UserView }[];
  lastMessage: Message | null;
  unreadCount: number;
}

export interface ChatKeys {
  conversationId: number;
  currentVersion: number;
  needsRekey: boolean;
  keys: {
    version: number;
    wrappedKey: string;
    iv: string;
    wrapperPublicKey: string;
    confirmedAt: string | null;
  }[];
  members: { userId: number; publicKey: string | null }[];
}

export interface Attachment {
  mediaId: string;
  key: string;
  iv: string;
  previewIv?: string;
  name: string;
  mime: string;
  size: number;
}

/** The plaintext inside a message ciphertext. */
export interface Content {
  text?: string;
  files?: Attachment[];
}

export interface FriendRequest {
  id: number;
  senderId: number;
  sender: UserView;
}

export interface AppNotification {
  id: number;
  type: string;
  data: { chatId?: number; userId?: number; count?: number };
  readAt: string | null;
  createdAt: string;
}

export interface Call {
  id: number;
  conversationId: number;
  callerId: number;
  calleeId: number;
  type: "VOICE" | "VIDEO";
  status: "RINGING" | "ONGOING" | "ENDED" | "MISSED" | "REJECTED";
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
}

export interface CallRecord extends Call {
  direction: "incoming" | "outgoing";
  peer: UserView;
}

export interface Story {
  id: number;
  userId: number;
  user: UserView;
  ciphertext: string;
  iv: string;
  mediaId: string | null;
  createdAt: string;
  expiresAt: string;
  key: { wrappedKey: string; iv: string; wrapperPublicKey: string };
  viewed: boolean;
  views: { userId: number; viewedAt: string }[];
}

export type AuthResult =
  | {
      accessToken: string;
      user: { id: number; isUsername: boolean };
      twoFactorRequired?: undefined;
    }
  | { twoFactorRequired: true; challengeToken: string };
