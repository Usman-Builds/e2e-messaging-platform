"use client";

import Link from "next/link";
import { useContent } from "@/src/hooks/useChats";
import { chatName, preview, time } from "@/src/lib/format";
import type { Chat, Message } from "@/src/types/api";
import { useSession } from "../providers/E2EProvider";
import Modal from "../ui/Modal";

function Row({
  message,
  chat,
  onOpen,
  action,
}: {
  message: Message;
  chat?: Chat;
  onOpen: () => void;
  action?: { label: string; run: (message: Message) => void };
}) {
  const { me } = useSession();
  const content = useContent(message.chatId, message);
  const sender = chat?.participants.find((p) => p.user.id === message.senderId);
  return (
    <div className="flex items-center gap-2 rounded-lg border border-line p-2">
      <Link
        href={`/chats/${message.chatId}`}
        onClick={onOpen}
        className="min-w-0 flex-1"
      >
        <p className="text-xs text-muted">
          {chat ? chatName(chat, me.id) : "Chat"} ·{" "}
          {sender?.user.name ?? "Former member"} ·{" "}
          {time(message.sentAt ?? message.scheduledFor)}
        </p>
        <p className="truncate text-sm">
          {content.isError
            ? "Cannot decrypt"
            : preview(message.type, content.data)}
        </p>
      </Link>
      {action && (
        <button className="btn-ghost" onClick={() => action.run(message)}>
          {action.label}
        </button>
      )}
    </div>
  );
}

/** Pinned, starred, scheduled and search results. */
export default function MessageListModal({
  title,
  messages,
  chats,
  empty,
  onClose,
  action,
}: {
  title: string;
  messages?: Message[];
  chats: Chat[];
  empty: string;
  onClose: () => void;
  action?: { label: string; run: (message: Message) => void };
}) {
  return (
    <Modal title={title} onClose={onClose}>
      {!messages && <p className="text-sm text-muted">Loading...</p>}
      {messages?.length === 0 && <p className="text-sm text-muted">{empty}</p>}
      {messages?.map((m) => (
        <Row
          key={m.id}
          message={m}
          chat={chats.find((c) => c.id === m.chatId)}
          onOpen={onClose}
          action={action}
        />
      ))}
    </Modal>
  );
}
