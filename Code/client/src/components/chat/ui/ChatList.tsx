"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReactNode, useRef, useState } from "react";
import { FaArchive, FaBellSlash, FaChevronDown, FaThumbtack } from "react-icons/fa";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useChats, useContacts } from "@/src/hooks/useChats";
import {
  chatAvatar,
  chatName,
  listTime,
  peerOf,
} from "@/src/lib/format";
import { ChatsService } from "@/src/services/chats.service";
import type { Chat } from "@/src/types/api";
import { useSession } from "../../providers/E2EProvider";
import { useRealtime } from "../../providers/RealtimeProvider";
import Avatar from "../../ui/Avatar";
import Menu, { MenuItem } from "../../ui/Menu";
import SearchInput from "../../ui/SearchInput";
import Ticks from "../../ui/Ticks";
import MessagePreview, { DeletedPreview } from "./MessagePreview";

function ChatRow({ chat }: { chat: Chat }) {
  const { me, messenger } = useSession();
  const { typing } = useRealtime();
  const client = useQueryClient();
  const row = useRef<HTMLDivElement>(null);
  const active = usePathname() === `/chats/${chat.id}`;
  const last = chat.lastMessage;
  const name = chatName(chat, me.id);
  const typers = typing[chat.id]?.length;
  const unread = chat.unreadCount > 0;

  let summary: ReactNode = "";
  if (typers) summary = "typing...";
  else if (last?.deleted) summary = <DeletedPreview />;
  else if (last) {
    const sender = chat.participants.find((p) => p.user.id === last.senderId);
    const who =
      chat.type === "GROUP" &&
      (last.senderId === me.id ? "You" : sender?.user.name.split(" ")[0]);
    summary = (
      <>
        {who && `${who}: `}
        <MessagePreview type={last.type} content={last.content} />
      </>
    );
  }

  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
      await client.invalidateQueries({ queryKey: ["chats"] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div
      ref={row}
      className={`group relative mx-2 rounded-xl touch:select-none touch:[-webkit-touch-callout:none] ${active ? "bg-active" : "hover:bg-hover"}`}
    >
      <Link
        href={`/chats/${chat.id}`}
        className="flex h-[72px] items-center gap-3 px-3"
      >
        <Avatar
          name={name}
          src={chatAvatar(chat, me.id)}
          group={chat.type === "GROUP"}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate text-[17px]">{name}</p>
            <span
              className={`shrink-0 text-xs ${unread ? "font-medium text-badge" : "text-muted"}`}
            >
              {listTime(last?.createdAt ?? null)}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-muted">
            {!typers && last && !last.deleted && last.senderId === me.id && (
              <span className="text-xs">
                <Ticks message={last} chat={chat} />
              </span>
            )}
            <p
              className={`min-w-0 flex-1 truncate text-sm ${typers ? "text-accent" : ""}`}
            >
              {summary}
            </p>
            {chat.me.muted && <FaBellSlash size={13} title="Muted" />}
            {chat.me.pinned && <FaThumbtack size={13} title="Pinned" />}
            {unread && (
              <span className="min-w-5 rounded-full bg-badge px-1.5 text-center text-xs font-semibold leading-5 text-white dark:text-[#111b21]">
                {chat.unreadCount}
              </span>
            )}
            {/* room for the chevron that slides in on hover */}
            <span className="w-0 transition-all group-hover:w-5 touch:hidden" />
          </div>
        </div>
      </Link>
      <div className="absolute bottom-2.5 right-2">
        <Menu
          label={`Options for ${name}`}
          holdRef={row}
          icon={<FaChevronDown size={13} />}
          className="flex h-6 w-6 items-center justify-center text-muted opacity-0 focus-visible:opacity-100 group-hover:opacity-100 touch:pointer-events-none"
        >
          <MenuItem
            label={chat.me.archived ? "Unarchive chat" : "Archive chat"}
            onClick={() =>
              act(() => ChatsService.archive(chat.id, !chat.me.archived))
            }
          />
          <MenuItem
            label={chat.me.muted ? "Unmute notifications" : "Mute notifications"}
            onClick={() => act(() => ChatsService.mute(chat.id, !chat.me.muted))}
          />
          <MenuItem
            label={chat.me.pinned ? "Unpin from top" : "Pin to top"}
            onClick={() => act(() => ChatsService.pin(chat.id, !chat.me.pinned))}
          />
          {unread && (
            <MenuItem
              label="Mark as read"
              onClick={() =>
                act(async () => {
                  await messenger.markRead(chat.id, me.readReciepts);
                  await ChatsService.read(chat.id);
                })
              }
            />
          )}
        </Menu>
      </div>
    </div>
  );
}

const FILTERS = ["All", "Unread", "Favorites", "Groups"] as const;

export default function ChatList() {
  const { me } = useSession();
  const chats = useChats();
  const contacts = useContacts();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [archived, setArchived] = useState(false);
  const all = chats.data ?? [];
  const needle = search.trim().toLowerCase();
  const favorites = new Set(
    contacts.data?.filter((c) => c.favorite).map((c) => c.id),
  );
  const matches = {
    All: () => true,
    Unread: (c: Chat) => c.unreadCount > 0,
    Favorites: (c: Chat) =>
      c.type === "DIRECT" && favorites.has(peerOf(c, me.id)?.id ?? 0),
    Groups: (c: Chat) => c.type === "GROUP",
  }[filter];
  // searching looks everywhere, including the archive
  const shown = all.filter((c) =>
    needle
      ? chatName(c, me.id).toLowerCase().includes(needle)
      : c.me.archived === archived && matches(c),
  );
  const archivedCount = all.filter((c) => c.me.archived).length;

  return (
    <>
      <SearchInput value={search} onChange={setSearch} placeholder="Search" />
      {!needle && !archived && (
        <div className="flex shrink-0 gap-2 px-3 pb-2">
          {FILTERS.map((f) => (
            <button
              key={f}
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`rounded-full px-3 py-1 text-sm ${filter === f ? "bg-accent/20 font-medium text-accent" : "bg-bg text-muted hover:bg-active"}`}
            >
              {f}
            </button>
          ))}
        </div>
      )}
      <div className="scroll pb-2">
        {(archivedCount > 0 || archived) && !needle && (
          <button
            className="row !px-5"
            onClick={() => setArchived(!archived)}
          >
            <span className="flex w-[49px] justify-center text-accent">
              <FaArchive />
            </span>
            <span className="flex-1">
              {archived ? "Back to chats" : "Archived"}
            </span>
            <span className="text-xs text-accent">{archivedCount}</span>
          </button>
        )}
        {chats.isPending && (
          <p className="py-6 text-center text-sm text-muted">Loading chats...</p>
        )}
        {chats.isError && (
          <p className="py-6 text-center text-sm text-red-500">
            Failed to load chats
          </p>
        )}
        {chats.isSuccess && shown.length === 0 && (
          <p className="py-6 text-center text-sm text-muted">No chats</p>
        )}
        {shown.map((chat) => (
          <ChatRow key={chat.id} chat={chat} />
        ))}
      </div>
    </>
  );
}
