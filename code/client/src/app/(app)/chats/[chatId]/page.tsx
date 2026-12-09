"use client";

import { useQueryClient } from "@tanstack/react-query";
import { use, useEffect, useState } from "react";
import toast from "react-hot-toast";
import ChatHeader from "@/src/components/chat/ui/ChatHeader";
import ChatInput from "@/src/components/chat/ui/ChatInput";
import type { MessageActions } from "@/src/components/chat/ui/MessageBubble";
import MessageList from "@/src/components/chat/ui/MessageList";
import SearchPanel from "@/src/components/chat/ui/SearchPanel";
import ChatInfoPanel from "@/src/components/modals/ChatInfoPanel";
import ForwardModal from "@/src/components/modals/ForwardModal";
import { errorMessage } from "@/src/endpoints/api";
import { useSession } from "@/src/components/providers/E2EProvider";
import { useChats } from "@/src/hooks/useChats";
import { ChatsService } from "@/src/services/chats.service";
import type { Chat, Message } from "@/src/types/api";

function ChatView({ chat, chats }: { chat: Chat; chats: Chat[] }) {
  const client = useQueryClient();
  const { me, messenger } = useSession();
  const [replyTo, setReplyTo] = useState<Message>();
  const [panel, setPanel] = useState<"info" | "search">();
  const closePanel = () => setPanel(undefined);
  const [forwarding, setForwarding] = useState<Message>();

  // mark as read while the chat is actually on screen
  useEffect(() => {
    const read = () => {
      if (document.visibilityState !== "visible" || !chat.unreadCount) return;
      void messenger
        .markRead(chat.id, me.readReciepts)
        .catch((error) => console.warn("Messaging:", error));
      void ChatsService.read(chat.id).then(() =>
        client.invalidateQueries({ queryKey: ["notifications"] }),
      );
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [chat.id, chat.unreadCount, client, me.readReciepts, messenger]);

  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const actions: MessageActions = {
    reply: setReplyTo,
    forward: setForwarding,
    react: (m, emoji, add) =>
      act(() => messenger.react(chat.id, m.id, emoji, add)),
    pin: (m) => act(() => messenger.pin(chat.id, m.id, !m.pinned)),
    star: (m) => act(() => messenger.star(chat.id, m.id, !m.starred)),
    remove: (m, scope) =>
      act(() =>
        scope === "me"
          ? messenger.deleteForMe(chat.id, m.id)
          : messenger.deleteForEveryone(chat.id, m.id),
      ),
    retry: (m) => act(() => messenger.retry(chat.id, m.id)),
  };

  return (
    <div className="relative flex min-h-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col">
        <ChatHeader
          chat={chat}
          onInfo={() => setPanel("info")}
          onSearch={() => setPanel("search")}
        />
        <div className="wallpaper flex min-h-0 flex-1 flex-col">
          <MessageList chat={chat} actions={actions} />
        </div>
        <ChatInput
          chat={chat}
          replyTo={replyTo}
          onSent={() => setReplyTo(undefined)}
        />
      </section>
      {panel === "info" && <ChatInfoPanel chat={chat} onClose={closePanel} />}
      {panel === "search" && <SearchPanel chat={chat} onClose={closePanel} />}
      {forwarding && (
        <ForwardModal
          message={forwarding}
          chats={chats}
          onClose={() => setForwarding(undefined)}
        />
      )}
    </div>
  );
}

export default function ChatPage({
  params,
}: {
  params: Promise<{ chatId: string }>;
}) {
  const { chatId } = use(params);
  const chats = useChats();
  const chat = chats.data?.find((c) => String(c.id) === chatId);

  if (!chat) {
    return (
      <p className="m-auto p-6 text-muted">
        {chats.isPending ? "Loading..." : "Chat not found"}
      </p>
    );
  }
  // keyed so replies and drafts never carry over to another chat
  return <ChatView key={chat.id} chat={chat} chats={chats.data!} />;
}
