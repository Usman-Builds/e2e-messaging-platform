/** Paths relative to the API base URL. */
type Id = number | string;

export const ENDPOINTS = {
  AUTH: {
    REGISTER: "/auth/register",
    LOGIN: "/auth/login",
    LOGOUT: "/auth/logout",
    GOOGLE: "/auth/google",
    TWO_FACTOR: (step: "verify" | "setup" | "enable" | "disable") =>
      `/auth/2fa/${step}`,
  },
  USERS: {
    ME: "/users/me",
    PASSWORD: "/users/me/password",
    DELETE: "/users",
    SET_USERNAME: "/users/username",
    CHECK_USERNAME: "/users/check-username",
  },
  SETTINGS: (section: "profile" | "theme" | "notifications" | "privacy") =>
    `/settings/${section}`,
  FRIENDS: {
    RESPOND_REQUEST: "/friends/respond",
    INCOMING_REQUESTS: "/friends/requests",
  },
  CONTACTS: {
    ROOT: "/contacts",
    SEARCH: "/contacts/search",
    BLOCKED: "/contacts/blocked",
    ONE: (id: Id) => `/contacts/${id}`,
    BLOCK: (id: Id) => `/contacts/block/${id}`,
    UNBLOCK: (id: Id) => `/contacts/unblock/${id}`,
    PIN: (id: Id) => `/contacts/${id}/pin`,
  },
  CHATS: {
    ROOT: "/chats",
    ONE: (id: Id) => `/chats/${id}`,
    MESSAGES: (id: Id) => `/chats/${id}/messages`,
    MESSAGE: (id: Id, msg: Id) => `/chats/${id}/messages/${msg}`,
    REACTION: (id: Id, msg: Id) => `/chats/${id}/messages/${msg}/reaction`,
    FORWARD: (id: Id, msg: Id) => `/chats/${id}/messages/${msg}/forward`,
    ACTION: (
      id: Id,
      action:
        | "read"
        | "pins"
        | "schedule"
        | "archive"
        | "pin"
        | "mute"
        | "ephemeral",
    ) => `/chats/${id}/${action}`,
  },
  MESSAGES: {
    STARRED: "/messages/starred",
    PIN: (id: Id) => `/messages/${id}/pin`,
    STAR: (id: Id) => `/messages/${id}/star`,
  },
  KEYS: {
    ME: "/keys/me",
    CHAT: (id: Id) => `/key-exchange/${id}`,
    EXCHANGE: (step: "initiate" | "rotate" | "confirm") =>
      `/key-exchange/${step}`,
  },
  MEDIA: {
    UPLOAD: "/media/upload",
    FILE: (id: string, variant: "download" | "preview") =>
      `/media/${id}/${variant}`,
  },
  GROUPS: {
    ROOT: "/groups",
    ONE: (id: Id) => `/groups/${id}`,
    PARTICIPANTS: (id: Id) => `/groups/${id}/participants`,
    PARTICIPANT: (id: Id, uid: Id) => `/groups/${id}/participants/${uid}`,
    ADMIN: (id: Id, uid: Id) => `/groups/${id}/admins/${uid}`,
  },
  NOTIFICATIONS: {
    ROOT: "/notifications",
    READ: "/notifications/read",
    VAPID: "/notifications/vapid-public-key",
    PUSH: "/notifications/push-subscription",
  },
  STATUS: {
    ROOT: "/status",
    ONE: (id: Id) => `/status/${id}`,
    VIEW: (id: Id) => `/status/${id}/view`,
  },
  CALLS: {
    ROOT: "/calls",
    ICE: "/calls/ice-servers",
    START: (type: "voice" | "video") => `/calls/${type}`,
    ACTION: (id: Id, action: "answer" | "reject" | "end") =>
      `/calls/${id}/${action}`,
  },
} as const;
