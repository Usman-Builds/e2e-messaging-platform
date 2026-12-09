/** Paths relative to the API base URL. */
type Id = number | string;

export const ENDPOINTS = {
  AUTH: {
    REGISTER: "/auth/register",
    LOGIN: "/auth/login",
    LOGOUT: "/auth/logout",
    VERIFY_EMAIL: "/auth/verify-email",
    RESEND_VERIFICATION: "/auth/verify-email/resend",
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
    ACTION: (id: Id, action: "read" | "archive" | "pin" | "mute" | "ephemeral") =>
      `/chats/${id}/${action}`,
  },
  MEDIA: {
    UPLOAD: "/media/upload",
    PICTURE_SIGNATURE: "/media/picture-signature",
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
    LIKE: (id: Id) => `/status/${id}/like`,
  },
  CALLS: {
    ROOT: "/calls",
    ICE: "/calls/ice-servers",
    START: (type: "voice" | "video") => `/calls/${type}`,
    ACTION: (id: Id, action: "answer" | "reject" | "end") =>
      `/calls/${id}/${action}`,
    GROUP: "/calls/group",
    GROUP_SETTINGS: "/calls/group/settings",
    GROUP_ACTION: (id: Id, action: string) => `/calls/group/${id}/${action}`,
  },
} as const;
