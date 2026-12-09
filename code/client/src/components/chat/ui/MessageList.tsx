"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { noticeText } from "@/src/lib/format";
import { FaChevronDown, FaLock } from "react-icons/fa";
import { useMessages } from "@/src/hooks/useChats";
import { day } from "@/src/lib/format";
import type { Chat } from "@/src/types/api";
import { useSession } from "../../providers/E2EProvider";
import ChatSecurity from "./ChatSecurity";
import MessageBubble, { type MessageActions } from "./MessageBubble";

const PAGE = 60;

const chip =
  "mx-auto block w-fit rounded-lg bg-bubble-in px-3 py-1.5 text-xs text-muted shadow-sm";

export default function MessageList({
  chat,
  actions,
}: {
  chat: Chat;
  actions: MessageActions;
}) {
  const history = useMessages(chat.id);
  const { me } = useSession();
  const bottom = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const all = history.data ?? [];
  const messages = all.slice(-limit);
  const newest = messages.at(-1)?.id;
  const toBottom = () => bottom.current?.scrollIntoView();

  useEffect(() => {
    bottom.current?.scrollIntoView();
  }, [newest]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          className="scroll overflow-x-hidden px-3 py-2 sm:px-[6%]"
          onScroll={(e) => {
            const el = e.currentTarget;
            setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 200);
          }}
          // pictures and voice notes decrypt after the first paint and push the
          // end down
          onLoadCapture={() => !away && toBottom()}
          onLoadedMetadataCapture={() => !away && toBottom()}
        >
          {all.length > limit ? (
            <div className="py-2">
              <button className={chip} onClick={() => setLimit(limit + PAGE)}>
                Load earlier messages
              </button>
            </div>
          ) : (
            history.isSuccess && (
              <p className="mx-auto my-2 flex w-fit max-w-lg items-start gap-2 rounded-lg bg-notice px-3 py-1.5 text-center text-xs text-notice-fg shadow-sm">
                <FaLock className="mt-0.5 shrink-0" size={10} />
                Messages and calls are end-to-end encrypted. No one outside of
                this chat can read or listen to them. Messages are kept only on
                your devices.
              </p>
            )
          )}
          {history.isPending && <p className={chip}>Loading...</p>}
          {messages.map((message, index) => {
            const previous = messages[index - 1];
            const date = day(message.sentAt ?? message.createdAt);
            const newDay =
              !previous || day(previous.sentAt ?? previous.createdAt) !== date;
            const first =
              newDay ||
              !!previous.notice ||
              previous.senderId !== message.senderId;
            return (
              <Fragment key={message.id}>
                {newDay && <p className={`${chip} my-3`}>{date}</p>}
                {message.notice ? (
                  <p className={`${chip} mt-3 max-w-lg text-center`}>
                    {noticeText(message.notice, chat, me.id)}
                  </p>
                ) : (
                  <div className={first ? "mt-3" : "mt-0.5"}>
                    <MessageBubble
                      chat={chat}
                      message={message}
                      first={first}
                      actions={actions}
                    />
                  </div>
                )}
              </Fragment>
            );
          })}
          <div ref={bottom} className="h-2" />
        </div>
        {away && (
          <button
            className="absolute bottom-3 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-bubble-in text-muted shadow-md"
            aria-label="Scroll to bottom"
            onClick={toBottom}
          >
            <FaChevronDown />
          </button>
        )}
      </div>
      {/* outside the scrolling list, so a warning cannot be scrolled past */}
      <div className="max-h-48 shrink-0 overflow-y-auto px-3">
        <ChatSecurity chat={chat} />
      </div>
    </div>
  );
}
