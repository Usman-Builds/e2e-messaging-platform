export interface UserView {
  id: number;
  name: string;
  username: string | null;
  avatar: string | null;
  status: string | null;
  /** the account identity key, and the status key it signed */
  identityKey: string | null;
  storyKey: string | null;
  storyKeySignature: string | null;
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

export type {
  Attachment,
  Content,
  Message,
  MessageType,
} from "../lib/messaging/types";
import type { Message } from "../lib/messaging/types";

export type Role = "OWNER" | "ADMIN" | "MEMBER";

/** A chat as the server describes it. */
export interface ServerChat {
  id: number;
  type: "DIRECT" | "GROUP";
  /** a group's details come from this device: the server does not have them */
  name?: string;
  description?: string;
  avatar?: string;
  disappearingSeconds: number | null;
  createdAt: string;
  activityAt: string;
  me: { role: Role; muted: boolean; pinned: boolean; archived: boolean };
  participants: { role: Role; user: UserView }[];
}

/** With what only this device knows. */
export interface Chat extends ServerChat {
  lastMessage: Message | null;
  unreadCount: number;
}

export interface FriendRequest {
  id: number;
  senderId: number;
  sender: UserView;
}

export interface AppNotification {
  id: number;
  type: string;
  data: {
    chatId?: number;
    userId?: number;
    count?: number;
    /** of a newly added device */
    name?: string;
  };
  readAt: string | null;
  createdAt: string;
}

export interface Call {
  id: number;
  conversationId: number;
  callerId: number;
  /** empty for group calls */
  calleeId: number | null;
  group: boolean;
  type: "VOICE" | "VIDEO";
  status: "RINGING" | "ONGOING" | "ENDED" | "MISSED" | "REJECTED";
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
}

export interface CallRecord extends Call {
  direction: "incoming" | "outgoing";
  /** the other side of a one-to-one call */
  peer?: UserView;
}

export type TrackKind = "audio" | "video";

export interface CallParticipant {
  userId: number;
  deviceId: string;
  joinKey: string;
  /** their media is flowing and can be asked for */
  ready: boolean;
  kinds: TrackKind[];
}

export interface GroupCall extends Call {
  participants: CallParticipant[];
  declined: number[];
}

export interface GroupCallSettings {
  group: boolean;
  maxParticipants: number;
  maxMinutes: number;
}

export interface Story {
  id: number;
  userId: number;
  user: UserView;
  ciphertext: string;
  iv: string;
  signature: string;
  mediaId: string | null;
  createdAt: string;
  expiresAt: string;
  key: { wrappedKey: string };
  viewed: boolean;
  /** by this user */
  liked: boolean;
  /** who has seen and liked it, told only to its author */
  views: StoryView[];
}

export interface StoryView {
  userId: number;
  viewedAt: string;
  likedAt: string | null;
  user: UserView;
}

export type AuthResult =
  | {
      accessToken: string;
      user: { id: number; isUsername: boolean };
      twoFactorRequired?: undefined;
    }
  | { twoFactorRequired: true; challengeToken: string }
  /** sign-up done; the account waits for its email to be confirmed */
  | { verificationRequired: true; twoFactorRequired?: undefined };
