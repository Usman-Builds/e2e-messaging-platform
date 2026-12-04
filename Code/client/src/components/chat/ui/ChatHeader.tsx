"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import {
  FaArrowLeft,
  FaEllipsisV,
  FaPhone,
  FaSearch,
  FaVideo,
} from "react-icons/fa";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useMessages } from "@/src/hooks/useChats";
import { chatAvatar, chatName, peerOf, presence } from "@/src/lib/format";
import { ChatsService } from "@/src/services/chats.service";
import type { Chat } from "@/src/types/api";
import MessageListModal from "../../modals/MessageListModal";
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

type Dialog = "pins" | "scheduled" | "timer";

export default function ChatHeader({
  chat,
  onInfo,
  onSearch,
}: {
  chat: Chat;
  onInfo: () => void;
  onSearch: () => void;
}) {
  const { me, messenger } = useSession();
  const { typing } = useRealtime();
  const { start, groupCalls, ongoing, join } = useCalls();
  const call = ongoing.find((c) => c.conversationId === chat.id);
  const client = useQueryClient();
  const [dialog, setDialog] = useState<Dialog>();
  const close = () => setDialog(undefined);
  const peer = peerOf(chat, me.id);
  const name = chatName(chat, me.id);

  const history = useMessages(chat.id);
  const pins = history.data?.filter((m) => m.pinned);
  const scheduled = useQuery({
    queryKey: ["scheduled", chat.id],
    queryFn: () => messenger.scheduled(chat.id),
    enabled: dialog === "scheduled",
    networkMode: "always",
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
      ? chat.participants
          .map((p) => (p.user.id === me.id ? "You" : p.user.name))
          .join(", ")
      : presence(peer);
  if (typers.length) {
    subtitle =
      chat.type === "GROUP" ? `${typers.join(", ")} typing...` : "typing...";
  }

  return (
    <>
      <header className="z-10 flex h-[60px] shrink-0 items-center gap-1 bg-header px-2 md:px-4">
        <Link href="/chats" className="icon-btn md:!hidden" aria-label="Back">
          <FaArrowLeft />
        </Link>
        <button
          className="flex min-w-0 flex-1 items-center gap-3 self-stretch text-left"
          onClick={onInfo}
        >
          <Avatar
            size="sm"
            name={name}
            src={chatAvatar(chat, me.id)}
            group={chat.type === "GROUP"}
          />
          <div className="min-w-0">
            <p className="truncate leading-5">{name}</p>
            <p className="truncate text-[13px] text-muted">
              {subtitle}
              {chat.disappearingSeconds ? " · disappearing messages on" : ""}
            </p>
          </div>
        </button>

        {(chat.type === "DIRECT" || groupCalls) && (
          <>
            <button
              className="icon-btn"
              title="Video call"
              onClick={() => start(chat, "video")}
            >
              <FaVideo size={19} />
            </button>
            <button
              className="icon-btn"
              title="Voice call"
              onClick={() => start(chat, "voice")}
            >
              <FaPhone size={17} />
            </button>
          </>
        )}
        {/* on a phone the name needs the room; the menu has Search too */}
        <button
          className="icon-btn max-sm:!hidden"
          title="Search in chat"
          onClick={onSearch}
        >
          <FaSearch size={17} />
        </button>
        <Menu label="Chat options" icon={<FaEllipsisV />}>
          <MenuItem label="Chat info" onClick={onInfo} />
          <MenuItem label="Search" onClick={onSearch} />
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
            onClick={() =>
              act(() => ChatsService.pin(chat.id, !chat.me.pinned))
            }
          />
          <MenuItem
            label={chat.me.muted ? "Unmute" : "Mute notifications"}
            onClick={() =>
              act(() => ChatsService.mute(chat.id, !chat.me.muted))
            }
          />
          <MenuItem
            label={chat.me.archived ? "Unarchive" : "Archive"}
            onClick={() =>
              act(() => ChatsService.archive(chat.id, !chat.me.archived))
            }
          />
        </Menu>

        {dialog === "pins" && (
          <MessageListModal
            title="Pinned messages"
            empty="Nothing pinned"
            messages={pins}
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
                  await messenger.deleteForMe(chat.id, m.id);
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
      </header>
      {call && call.participants.length > 0 && (
        <div className="flex shrink-0 items-center gap-3 bg-header px-4 pb-2 text-sm">
          <span className="min-w-0 flex-1 truncate">
            {call.type === "VIDEO" ? "Video" : "Voice"} call in progress ·{" "}
            {call.participants.length}{" "}
            {call.participants.length === 1 ? "person" : "people"}
          </span>
          <button className="btn" onClick={() => join(call)}>
            Join call
          </button>
        </div>
      )}
    </>
  );
}
