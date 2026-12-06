"use client";

import { useRef } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { downloadDecrypted, saveBlob } from "@/src/lib/media";
import {
  FaBan,
  FaChevronDown,
  FaReply,
  FaShare,
  FaStar,
  FaThumbtack,
} from "react-icons/fa";
import { MdTimer } from "react-icons/md";
import { clock, memberName, senderColor } from "@/src/lib/format";
import type { Chat, Message } from "@/src/types/api";
import { useSwipeReply } from "@/src/hooks/useSwipeReply";
import { useSession } from "../../providers/E2EProvider";
import Menu, { MenuItem } from "../../ui/Menu";
import ReactionIcon, { REACTIONS, reactionName } from "../../ui/Reaction";
import Ticks from "../../ui/Ticks";
import Attachment from "./Attachment";
import MessagePreview from "./MessagePreview";
import { STATUS_QUOTE } from "@/src/lib/format";

export interface MessageActions {
  reply: (message: Message) => void;
  react: (message: Message, emoji: string, add: boolean) => void;
  forward: (message: Message) => void;
  pin: (message: Message) => void;
  star: (message: Message) => void;
  remove: (message: Message, scope: "me" | "everyone") => void;
  retry: (message: Message) => void;
}

function Quote({ chat, message }: { chat: Chat; message: Message }) {
  const { me } = useSession();
  const quoted = message.replyTo!;
  const color = senderColor(quoted.senderId);
  const gone = !quoted.content.text && !quoted.content.files?.length;
  return (
    <blockquote
      className="mb-1 overflow-hidden rounded-md border-l-4 bg-black/5 px-2 py-1 text-[13px] dark:bg-black/20"
      style={{ borderColor: color }}
    >
      <p className="font-medium" style={{ color }}>
        {memberName(chat, quoted.senderId, me.id)}
        {quoted.id.startsWith(STATUS_QUOTE) && " · Status"}
      </p>
      <p className="line-clamp-2 text-muted">
        {gone ? (
          "Message deleted"
        ) : (
          <MessagePreview type={quoted.type} content={quoted.content} />
        )}
      </p>
    </blockquote>
  );
}

export default function MessageBubble({
  chat,
  message,
  first,
  actions,
}: {
  chat: Chat;
  message: Message;
  /** starts a run from one sender, so it gets a tail and a name */
  first: boolean;
  actions: MessageActions;
}) {
  const { me } = useSession();
  const body = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const own = message.senderId === me.id;
  const sender = chat.participants.find((p) => p.user.id === message.senderId);
  const canModerate = chat.type === "GROUP" && chat.me.role !== "MEMBER";
  const text = message.content.text;
  const sent = message.status === "sent";
  const files = message.content.files;
  const download = async () => {
    try {
      for (const file of files ?? []) {
        saveBlob(await downloadDecrypted(me.id, file), file.name);
      }
    } catch (err) {
      toast.error(errorMessage(err, "Could not download"));
    }
  };
  useSwipeReply(
    row,
    body,
    sent && !message.deleted ? () => actions.reply(message) : undefined,
  );

  const reactions = new Map<string, number[]>();
  for (const r of message.reactions) {
    reactions.set(r.emoji, [...(reactions.get(r.emoji) ?? []), r.userId]);
  }
  const names = (ids: number[]) =>
    ids
      .map(
        (id) =>
          chat.participants.find((p) => p.user.id === id)?.user.name ??
          "Former member",
      )
      .join(", ");

  const meta = (
    <span className="relative top-1.5 float-right ml-3 flex items-center gap-1 text-[11px] leading-4 text-muted">
      {message.expiresAt && <MdTimer title="Disappearing message" />}
      {message.pinned && <FaThumbtack size={9} title="Pinned" />}
      {message.starred && <FaStar size={9} title="Starred" />}
      <span>{clock(message.sentAt)}</span>
      {own && !message.deleted && <Ticks message={message} chat={chat} />}
    </span>
  );

  return (
    <div
      ref={row}
      className={`relative flex touch-pan-y ${own ? "justify-end" : "justify-start"}`}
    >
      {/* uncovered as the message is dragged aside */}
      <span
        aria-hidden
        className="pointer-events-none absolute left-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-bubble-in text-muted shadow-sm [opacity:var(--swipe,0)] [scale:var(--swipe,0)]"
      >
        <FaReply size={13} />
      </span>
      <div
        ref={body}
        className={`group relative max-w-[85%] break-words touch:select-none touch:[-webkit-touch-callout:none] rounded-lg px-2 pb-2 pt-1.5 shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] lg:max-w-[65%] ${own ? "bg-bubble-out" : "bg-bubble-in"} ${first ? (own ? "tail-out" : "tail-in") : ""} ${reactions.size ? "mb-4" : ""}`}
      >
        {chat.type === "GROUP" && !own && first && (
          <p
            className="text-[13px] font-medium"
            style={{ color: senderColor(message.senderId) }}
          >
            {sender?.user.name ?? "Former member"}
          </p>
        )}
        {message.forwarded && (
          <p className="flex items-center gap-1 text-[13px] italic text-muted">
            <FaShare size={11} /> Forwarded
          </p>
        )}
        {message.replyTo && !message.deleted && (
          <Quote chat={chat} message={message} />
        )}
        {message.deleted ? (
          <div className="flow-root text-sm italic text-muted">
            <FaBan className="mr-1 inline" />
            <p className="inline">This message was deleted</p>
            {meta}
          </div>
        ) : (
          <>
            {message.content.files?.map((file) => (
              <Attachment key={file.mediaId} file={file} type={message.type} />
            ))}
            <div className="flow-root text-[14.2px] leading-[19px]">
              {text && <p className="inline whitespace-pre-wrap">{text}</p>}
              {meta}
            </div>
          </>
        )}

        {message.status === "failed" && (
          <button
            className="mt-1 text-xs text-red-500 underline touch:py-2"
            onClick={() => actions.retry(message)}
          >
            {message.unsent ? "Not sent yet. Retry now" : "Not sent. Try again"}
          </button>
        )}

        {reactions.size > 0 && (
          <div
            className={`absolute -bottom-4 z-[1] flex gap-1 ${own ? "right-2" : "left-2"}`}
          >
            {[...reactions].map(([emoji, users]) => {
              const mine = users.includes(me.id);
              return (
                <button
                  key={emoji}
                  className={`reaction whitespace-nowrap rounded-full border bg-bubble-in px-1.5 text-xs leading-5 shadow-sm touch:px-2.5 touch:leading-6 ${mine ? "border-accent" : "border-line"}`}
                  title={names(users)}
                  aria-label={`${reactionName(emoji)} ${users.length}`}
                  aria-pressed={mine}
                  onClick={() => actions.react(message, emoji, !mine)}
                >
                  <span className="flex items-center gap-1">
                    <ReactionIcon value={emoji} size={13} /> {users.length}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="absolute right-1 top-1">
          <Menu
            label="Message actions"
            holdRef={body}
            icon={<FaChevronDown size={12} />}
            alignLeft={!own}
            className={`flex h-6 w-7 items-center justify-center rounded-md text-muted opacity-0 focus-visible:opacity-100 group-hover:opacity-100 touch:pointer-events-none ${own ? "bg-bubble-out" : "bg-bubble-in"}`}
          >
            {!message.deleted && sent && (
              <>
                <div className="flex justify-between px-3 py-2">
                  {REACTIONS.map(({ value, name }) => (
                    <button
                      key={value}
                      aria-label={name}
                      title={name}
                      className="rounded-full p-1 text-xl transition hover:scale-125 hover:bg-hover max-md:p-1.5 max-md:text-[28px] short:p-1.5 short:text-[28px] md:touch:text-2xl"
                      onClick={() =>
                        actions.react(
                          message,
                          value,
                          !reactions.get(value)?.includes(me.id),
                        )
                      }
                    >
                      <ReactionIcon value={value} />
                    </button>
                  ))}
                </div>
                <MenuItem label="Reply" onClick={() => actions.reply(message)} />
                <MenuItem
                  label="Forward"
                  onClick={() => actions.forward(message)}
                />
                {text && (
                  <MenuItem
                    label="Copy text"
                    onClick={() => navigator.clipboard.writeText(text)}
                  />
                )}
                <MenuItem
                  label={message.pinned ? "Unpin" : "Pin"}
                  onClick={() => actions.pin(message)}
                />
                <MenuItem
                  label={message.starred ? "Unstar" : "Star"}
                  onClick={() => actions.star(message)}
                />
                {!!files?.length && (
                  <MenuItem label="Download" onClick={download} />
                )}
              </>
            )}
            <MenuItem
              label="Delete for me"
              danger
              onClick={() => actions.remove(message, "me")}
            />
            {!message.deleted && sent && (own || canModerate) && (
              <MenuItem
                label="Delete for everyone"
                danger
                onClick={() => actions.remove(message, "everyone")}
              />
            )}
          </Menu>
        </div>
      </div>
    </div>
  );
}
