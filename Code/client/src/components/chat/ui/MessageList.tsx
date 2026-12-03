"use client";

import { useEffect, useRef } from "react";
import { useMessages } from "@/src/hooks/useChats";
import type { Chat } from "@/src/types/api";
import MessageBubble, { type MessageActions } from "./MessageBubble";

export default function MessageList({
  chat,
  actions,
}: {
  chat: Chat;
  actions: MessageActions;
}) {
  const history = useMessages(chat.id);
  const bottom = useRef<HTMLDivElement>(null);
  // pages run newest first; messages inside a page run oldest first
  const messages = [...(history.data?.pages ?? [])].reverse().flat();
  const newest = messages.at(-1)?.id;

  useEffect(() => {
    bottom.current?.scrollIntoView();
  }, [newest]);

  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-4">
      {history.hasNextPage && (
        <div className="text-center">
          <button
            className="btn-ghost"
            disabled={history.isFetchingNextPage}
            onClick={() => history.fetchNextPage()}
          >
            Load earlier messages
          </button>
        </div>
      )}
      {history.isPending && (
        <p className="text-center text-sm text-muted">Loading...</p>
      )}
      {history.isSuccess && messages.length === 0 && (
        <p className="text-center text-sm text-muted">
          Messages here are end-to-end encrypted. Say hello.
        </p>
      )}
      {messages.map((message) => (
        <MessageBubble
          key={message.id}
          chat={chat}
          message={message}
          actions={actions}
        />
      ))}
      <div ref={bottom} />
    </div>
  );
}
