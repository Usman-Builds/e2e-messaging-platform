"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Irish_Grover } from "next/font/google";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FaBell } from "react-icons/fa";
import { useChats, useContacts } from "@/src/hooks/useChats";
import { chatName, time } from "@/src/lib/format";
import { NotificationsService } from "@/src/services/misc.service";
import type { AppNotification } from "@/src/types/api";
import { useSession } from "../providers/E2EProvider";
import Modal from "../ui/Modal";

const irishGrover = Irish_Grover({ subsets: ["latin"], weight: "400" });

const texts: Record<string, string> = {
  MESSAGE: "sent you a message",
  GROUP_MESSAGE: "posted in a group",
  FRIEND_REQUEST: "sent you a friend request",
  FRIEND_ACCEPT: "accepted your friend request",
  GROUP_ADDED: "added you to a group",
  CALL: "called you",
  STATUS: "posted a status",
};

export default function Header() {
  const { me } = useSession();
  const router = useRouter();
  const client = useQueryClient();
  const chats = useChats();
  const contacts = useContacts();
  const [open, setOpen] = useState(false);
  const notifications = useQuery({
    queryKey: ["notifications"],
    queryFn: NotificationsService.list,
  });
  const unread = notifications.data?.unread ?? 0;

  const describe = (n: AppNotification) => {
    const chat = chats.data?.find((c) => c.id === n.data.chatId);
    const who =
      chat?.participants.find((p) => p.user.id === n.data.userId)?.user.name ??
      contacts.data?.find((c) => c.id === n.data.userId)?.name ??
      "Someone";
    const where = chat?.type === "GROUP" ? ` (${chatName(chat, me.id)})` : "";
    const count = n.data.count ? ` ×${n.data.count}` : "";
    return `${who} ${texts[n.type] ?? "did something"}${where}${count}`;
  };

  const markRead = async (ids?: number[]) => {
    await NotificationsService.read(ids);
    await client.invalidateQueries({ queryKey: ["notifications"] });
  };

  const follow = (n: AppNotification) => {
    setOpen(false);
    void markRead([n.id]);
    if (n.type === "STATUS") router.push("/status");
    else if (n.type.startsWith("FRIEND") || !n.data.chatId) {
      router.push("/contacts");
    } else router.push(`/chats/${n.data.chatId}`);
  };

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-line bg-panel px-4">
      <h1 className={`text-2xl text-accent ${irishGrover.className}`}>Privy</h1>
      <button
        className="icon-btn relative"
        aria-label="Notifications"
        onClick={() => setOpen(true)}
      >
        <FaBell />
        {unread > 0 && (
          <span className="absolute right-0 top-0 rounded-full bg-red-500 px-1.5 text-[10px] text-white">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <Modal title="Notifications" onClose={() => setOpen(false)}>
          {unread > 0 && (
            <button className="btn-ghost" onClick={() => markRead()}>
              Mark all as read
            </button>
          )}
          {notifications.data?.items.length === 0 && (
            <p className="text-sm text-muted">Nothing yet</p>
          )}
          {notifications.data?.items.map((n) => (
            <button
              key={n.id}
              onClick={() => follow(n)}
              className={`rounded-lg border p-2 text-left text-sm ${n.readAt ? "border-line text-muted" : "border-accent"}`}
            >
              <p>{describe(n)}</p>
              <p className="text-xs text-muted">{time(n.createdAt)}</p>
            </button>
          ))}
        </Modal>
      )}
    </header>
  );
}
