"use client";

import { useQueryClient } from "@tanstack/react-query";
import { use, useEffect, useState } from "react";
import toast from "react-hot-toast";
import ChatHeader from "@/src/components/chat/ui/ChatHeader";
import ChatInput from "@/src/components/chat/ui/ChatInput";
import type { MessageActions } from "@/src/components/chat/ui/MessageBubble";
import MessageList from "@/src/components/chat/ui/MessageList";
import ForwardModal from "@/src/components/modals/ForwardModal";
import { errorMessage } from "@/src/endpoints/api";
import { useChats } from "@/src/hooks/useChats";
import { ChatsService } from "@/src/services/chats.service";
import type { Chat, Content, Message } from "@/src/types/api";

function ChatView({ chat, chats }: { chat: Chat; chats: Chat[] }) {
  const client = useQueryClient();
  const [replyTo, setReplyTo] = useState<Message>();
  const [forwarding, setForwarding] = useState<{
    message: Message;
    content: Content;
  }>();

  // mark as read while the chat is actually on screen
  useEffect(() => {
    const read = () => {
      if (document.visibilityState !== "visible" || !chat.unreadCount) return;
      void ChatsService.read(chat.id).then(() => {
        void client.invalidateQueries({ queryKey: ["chats"] });
        void client.invalidateQueries({ queryKey: ["notifications"] });
      });
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [chat.id, chat.unreadCount, client]);

  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
      await client.invalidateQueries({ queryKey: ["messages", chat.id] });
      await client.invalidateQueries({ queryKey: ["chats"] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const actions: MessageActions = {
    reply: setReplyTo,
    forward: (message, content) => setForwarding({ message, content }),
    react: (m, emoji, add) =>
      act(() => ChatsService.react(chat.id, m.id, emoji, add)),
    pin: (m) => act(() => ChatsService.pinMessage(m.id, !m.pinned)),
    star: (m) => act(() => ChatsService.starMessage(m.id, !m.starred)),
    remove: (m, scope) => act(() => ChatsService.remove(chat.id, m.id, scope)),
  };

  return (
    <>
      <ChatHeader chat={chat} />
      <MessageList chat={chat} actions={actions} />
      <ChatInput
        chat={chat}
        replyTo={replyTo}
        onSent={() => setReplyTo(undefined)}
      />
      {forwarding && (
        <ForwardModal
          {...forwarding}
          chats={chats}
          onClose={() => setForwarding(undefined)}
        />
      )}
    </>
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
      <p className="m-auto text-muted">
        {chats.isPending ? "Loading..." : "Chat not found"}
      </p>
    );
  }
  // keyed so replies and drafts never carry over to another chat
  return <ChatView key={chat.id} chat={chat} chats={chats.data!} />;
}
