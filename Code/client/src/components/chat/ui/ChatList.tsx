"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { FaArchive, FaBellSlash, FaThumbtack } from "react-icons/fa";
import { useChats, useContent } from "@/src/hooks/useChats";
import { chatAvatar, chatName, peerOf, preview, time } from "@/src/lib/format";
import type { Chat } from "@/src/types/api";
import { useSession } from "../../providers/E2EProvider";
import { useRealtime } from "../../providers/RealtimeProvider";
import Avatar from "../../ui/Avatar";

function ChatRow({ chat }: { chat: Chat }) {
  const { me } = useSession();
  const { typing } = useRealtime();
  const active = usePathname() === `/chats/${chat.id}`;
  const last = chat.lastMessage;
  const content = useContent(chat.id, last);
  const name = chatName(chat, me.id);

  let summary = "No messages yet";
  if (typing[chat.id]?.length) summary = "typing...";
  else if (last?.deleted) summary = "Message deleted";
  else if (last) {
    summary = content.isError
      ? "Encrypted message"
      : preview(last.type, content.data);
  }

  return (
    <Link
      href={`/chats/${chat.id}`}
      className={`row ${active ? "bg-black/5 dark:bg-white/10" : ""}`}
    >
      <Avatar
        name={name}
        src={chatAvatar(chat, me.id)}
        online={chat.type === "DIRECT" && peerOf(chat, me.id)?.online}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{name}</p>
        <p className="truncate text-sm text-muted">{summary}</p>
      </div>
      <div className="flex flex-col items-end gap-1 text-xs text-muted">
        <span>{time(last?.sentAt ?? null)}</span>
        <span className="flex items-center gap-1">
          {chat.me.pinned && <FaThumbtack />}
          {chat.me.muted && <FaBellSlash />}
          {chat.unreadCount > 0 && (
            <span className="rounded-full bg-accent px-1.5 text-white">
              {chat.unreadCount}
            </span>
          )}
        </span>
      </div>
    </Link>
  );
}

export default function ChatList() {
  const { me } = useSession();
  const chats = useChats();
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const all = chats.data ?? [];
  const needle = search.trim().toLowerCase();
  const shown = all.filter((c) =>
    needle
      ? chatName(c, me.id).toLowerCase().includes(needle)
      : c.me.archived === archived,
  );
  const archivedCount = all.filter((c) => c.me.archived).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="p-3">
        <input
          className="field"
          placeholder="Search chats"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="flex-1 overflow-y-auto">
        {(archivedCount > 0 || archived) && !needle && (
          <button
            className="row text-sm text-muted"
            onClick={() => setArchived(!archived)}
          >
            <FaArchive />
            {archived ? "Back to chats" : `Archived (${archivedCount})`}
          </button>
        )}
        {chats.isPending && (
          <p className="py-4 text-center text-sm text-muted">Loading chats...</p>
        )}
        {chats.isError && (
          <p className="py-4 text-center text-sm text-red-500">
            Failed to load chats
          </p>
        )}
        {chats.isSuccess && shown.length === 0 && (
          <p className="py-4 text-center text-sm text-muted">No chats</p>
        )}
        {shown.map((chat) => (
          <ChatRow key={chat.id} chat={chat} />
        ))}
      </div>
    </div>
  );
}
