"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { FaEllipsisV, FaPhone, FaVideo } from "react-icons/fa";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { chatAvatar, chatName, peerOf, presence } from "@/src/lib/format";
import { ChatsService } from "@/src/services/chats.service";
import type { Chat } from "@/src/types/api";
import ChatInfoModal from "../../modals/ChatInfoModal";
import MessageListModal from "../../modals/MessageListModal";
import SearchModal from "../../modals/SearchModal";
import { useCalls } from "../../providers/CallProvider";
import { useSession } from "../../providers/E2EProvider";
import { useRealtime } from "../../providers/RealtimeProvider";
import Avatar from "../../ui/Avatar";
import Menu, { MenuItem } from "../../ui/Menu";
import Modal from "../../ui/Modal";

const TIMERS: [string, number | null][] = [
  ["Off", null],
  ["1 minute", 60],
  ["1 hour", 3600],
  ["1 day", 86400],
  ["1 week", 604800],
];

type Dialog = "info" | "pins" | "scheduled" | "search" | "timer";

export default function ChatHeader({ chat }: { chat: Chat }) {
  const { me } = useSession();
  const { typing } = useRealtime();
  const { start } = useCalls();
  const client = useQueryClient();
  const [dialog, setDialog] = useState<Dialog>();
  const close = () => setDialog(undefined);
  const peer = peerOf(chat, me.id);
  const name = chatName(chat, me.id);

  const pins = useQuery({
    queryKey: ["pins", chat.id],
    queryFn: () => ChatsService.pins(chat.id),
    enabled: dialog === "pins",
  });
  const scheduled = useQuery({
    queryKey: ["scheduled", chat.id],
    queryFn: () => ChatsService.scheduled(chat.id),
    enabled: dialog === "scheduled",
    gcTime: 0,
  });

  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
      await client.invalidateQueries({ queryKey: ["chats"] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const typers = (typing[chat.id] ?? [])
    .map((id) => chat.participants.find((p) => p.user.id === id)?.user.name)
    .filter(Boolean);
  let subtitle =
    chat.type === "GROUP"
      ? `${chat.participants.length} members`
      : presence(peer);
  if (typers.length) {
    subtitle =
      chat.type === "GROUP" ? `${typers.join(", ")} typing...` : "typing...";
  }

  return (
    <div className="flex items-center justify-between border-b border-line bg-panel px-4 py-2">
      <button
        className="flex min-w-0 items-center gap-3 text-left"
        onClick={() => setDialog("info")}
      >
        <Avatar
          name={name}
          src={chatAvatar(chat, me.id)}
          online={chat.type === "DIRECT" && peer?.online}
        />
        <div className="min-w-0">
          <p className="truncate font-semibold">{name}</p>
          <p className="truncate text-xs text-muted">
            {subtitle}
            {chat.disappearingSeconds ? " · disappearing messages on" : ""}
          </p>
        </div>
      </button>

      <div className="flex items-center gap-1">
        {chat.type === "DIRECT" && (
          <>
            <button
              className="icon-btn"
              title="Voice call"
              onClick={() => start(chat, "voice")}
            >
              <FaPhone />
            </button>
            <button
              className="icon-btn"
              title="Video call"
              onClick={() => start(chat, "video")}
            >
              <FaVideo />
            </button>
          </>
        )}
        <Menu label="Chat options" icon={<FaEllipsisV />}>
          <MenuItem label="Chat info" onClick={() => setDialog("info")} />
          <MenuItem label="Search" onClick={() => setDialog("search")} />
          <MenuItem label="Pinned messages" onClick={() => setDialog("pins")} />
          <MenuItem
            label="Scheduled messages"
            onClick={() => setDialog("scheduled")}
          />
          <MenuItem
            label="Disappearing messages"
            onClick={() => setDialog("timer")}
          />
          <MenuItem
            label={chat.me.pinned ? "Unpin chat" : "Pin chat"}
            onClick={() => act(() => ChatsService.pin(chat.id, !chat.me.pinned))}
          />
          <MenuItem
            label={chat.me.muted ? "Unmute" : "Mute notifications"}
            onClick={() => act(() => ChatsService.mute(chat.id, !chat.me.muted))}
          />
          <MenuItem
            label={chat.me.archived ? "Unarchive" : "Archive"}
            onClick={() =>
              act(() => ChatsService.archive(chat.id, !chat.me.archived))
            }
          />
        </Menu>
      </div>

      {dialog === "info" && <ChatInfoModal chat={chat} onClose={close} />}
      {dialog === "search" && (
        <SearchModal chats={[chat]} chatId={chat.id} onClose={close} />
      )}
      {dialog === "pins" && (
        <MessageListModal
          title="Pinned messages"
          empty="Nothing pinned"
          messages={pins.data}
          chats={[chat]}
          onClose={close}
        />
      )}
      {dialog === "scheduled" && (
        <MessageListModal
          title="Scheduled messages"
          empty="Nothing scheduled"
          messages={scheduled.data}
          chats={[chat]}
          onClose={close}
          action={{
            label: "Cancel",
            run: (m) =>
              act(async () => {
                await ChatsService.remove(chat.id, m.id, "me");
                await scheduled.refetch();
              }),
          }}
        />
      )}
      {dialog === "timer" && (
        <Modal title="Disappearing messages" onClose={close}>
          <p className="text-sm text-muted">
            New messages are deleted for everyone after the chosen time.
          </p>
          {TIMERS.map(([label, seconds]) => (
            <button
              key={label}
              className={
                chat.disappearingSeconds === seconds ? "btn" : "btn-ghost"
              }
              onClick={() => {
                close();
                void act(() => ChatsService.ephemeral(chat.id, seconds));
              }}
            >
              {label}
            </button>
          ))}
        </Modal>
      )}
    </div>
  );
}
