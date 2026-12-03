import type { Chat, Content, MessageType, UserView } from "../types/api";

export function time(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(
    undefined,
    today
      ? { hour: "2-digit", minute: "2-digit" }
      : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
  );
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
