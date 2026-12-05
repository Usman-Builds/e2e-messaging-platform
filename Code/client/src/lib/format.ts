import type { Notice } from "./messaging/types";
import type { Content, MessageType, ServerChat, UserView } from "../types/api";

export function clock(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "Today", "Yesterday", a weekday within the last week, or a date. */
export function day(value: string) {
  const date = new Date(value);
  const midnight = (d: Date) => new Date(d).setHours(0, 0, 0, 0);
  const ago = Math.round((midnight(new Date()) - midnight(date)) / 86_400_000);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  if (ago > 1 && ago < 7) {
    return date.toLocaleDateString(undefined, { weekday: "long" });
  }
  return date.toLocaleDateString();
}

/** Compact stamp for lists: the time today, otherwise the day. */
export function listTime(value: string | null) {
  if (!value) return "";
  const label = day(value);
  return label === "Today" ? clock(value) : label;
}

export function time(value: string | null) {
  if (!value) return "";
  const label = day(value);
  return label === "Today" ? clock(value) : `${label}, ${clock(value)}`;
}

export function peerOf(chat: ServerChat, meId: number): UserView | undefined {
  return chat.participants.find((p) => p.user.id !== meId)?.user;
}

export function chatName(chat: ServerChat, meId: number) {
  if (chat.type === "GROUP") return chat.name ?? "Group";
  return peerOf(chat, meId)?.name ?? "Deleted account";
}

export function chatAvatar(chat: ServerChat, meId: number) {
  return (
    (chat.type === "GROUP" ? chat.avatar : peerOf(chat, meId)?.avatar) ?? ""
  );
}

/** how the id of a quoted status begins; messages have no colon in theirs */
export const STATUS_QUOTE = "status:";

const labels: Record<MessageType, string> = {
  TEXT: "",
  IMAGE: "📷 Photo",
  VIDEO: "🎥 Video",
  FILE: "📄 File",
  AUDIO: "🎤 Voice message",
  SYSTEM: "",
};

export function preview(type: MessageType, content?: Content) {
  return content?.text || labels[type] || content?.files?.[0]?.name || "";
}

export function presence(user?: UserView) {
  if (!user) return "";
  if (user.online) return "online";
  return user.lastSeenAt ? `last seen ${time(user.lastSeenAt)}` : "";
}

const senderColors = [
  "#e542a3",
  "#1f7aec",
  "#029d00",
  "#c04c0b",
  "#6b4fbb",
  "#0b93a6",
  "#d42a66",
  "#a07400",
];

/** A stable colour for each member's name in a group. */
export const senderColor = (id: number) =>
  senderColors[id % senderColors.length];

/** Elapsed time as m:ss, or h:mm:ss from an hour. */
export function duration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = two(total % 60);
  return hours
    ? `${hours}:${two(minutes)}:${seconds}`
    : `${minutes}:${seconds}`;
}

export const memberName = (chat: ServerChat, userId: number, meId: number) =>
  userId === meId
    ? "You"
    : (chat.participants.find((p) => p.user.id === userId)?.user.name ??
      "A former member");

/** Notices come from the signed group state, not from the server's say-so. */
export function noticeText(notice: Notice, chat: ServerChat, meId: number) {
  const name = (id: number) => memberName(chat, id, meId);
  const list = (ids: number[]) =>
    ids
      .map((id) => (id === meId ? "you" : name(id)))
      .join(", ")
      // the placeholder for someone gone is written to start a sentence
      .replaceAll("A former member", "a former member");
  // nobody joins or leaves a one-to-one chat: this is a person's devices all
  // being replaced, which happens when they reset their encryption
  if (chat.type === "DIRECT" && "users" in notice) {
    const whose = notice.users.includes(meId)
      ? "Your"
      : `${list(notice.users)}'s`;
    return notice.kind === "added"
      ? `${whose} new device was added`
      : `${whose} old devices were removed`;
  }
  switch (notice.kind) {
    case "added":
      return `${name(notice.by)} added ${list(notice.users)}`;
    case "removed":
      return `${name(notice.by)} removed ${list(notice.users)}`;
    case "device-added":
      return `A new device was added for ${notice.user === meId ? "you" : name(notice.user)}`;
    case "device-removed":
      return `A device was removed for ${notice.user === meId ? "you" : name(notice.user)}`;
    case "joined":
      return "This device joined the conversation";
    case "gap":
      return "Some messages could not be delivered";
  }
}
