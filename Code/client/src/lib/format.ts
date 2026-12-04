import type { Chat, Content, MessageType, UserView } from "../types/api";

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

export function peerOf(chat: Chat, meId: number): UserView | undefined {
  return chat.participants.find((p) => p.user.id !== meId)?.user;
}

export function chatName(chat: Chat, meId: number) {
  if (chat.type === "GROUP") return chat.name ?? "Group";
  return peerOf(chat, meId)?.name ?? "Deleted account";
}

export function chatAvatar(chat: Chat, meId: number) {
  return (chat.type === "GROUP" ? chat.avatar : peerOf(chat, meId)?.avatar) ?? "";
}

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
export const senderColor = (id: number) => senderColors[id % senderColors.length];

/** Elapsed time as m:ss, or h:mm:ss from an hour. */
export function duration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = two(total % 60);
  return hours ? `${hours}:${two(minutes)}:${seconds}` : `${minutes}:${seconds}`;
}
