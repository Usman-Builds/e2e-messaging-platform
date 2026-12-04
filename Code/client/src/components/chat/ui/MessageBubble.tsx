"use client";

import {
  FaBan,
  FaChevronDown,
  FaShare,
  FaStar,
  FaThumbtack,
} from "react-icons/fa";
import { MdTimer } from "react-icons/md";
import { useContent } from "@/src/hooks/useChats";
import { clock, preview, senderColor } from "@/src/lib/format";
import type { Chat, Content, Message } from "@/src/types/api";
import { useSession } from "../../providers/E2EProvider";
import Menu, { MenuItem } from "../../ui/Menu";
import Ticks from "../../ui/Ticks";
import Attachment from "./Attachment";

const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

export interface MessageActions {
  reply: (message: Message) => void;
  react: (message: Message, emoji: string, add: boolean) => void;
  forward: (message: Message, content: Content) => void;
  pin: (message: Message) => void;
  star: (message: Message) => void;
  remove: (message: Message, scope: "me" | "everyone") => void;
}

function Quote({ chat, message }: { chat: Chat; message: Message }) {
  const { me } = useSession();
  const quoted = message.replyTo!;
  const content = useContent(chat.id, quoted);
  const author = chat.participants.find((p) => p.user.id === quoted.senderId);
  const color = senderColor(quoted.senderId);
  return (
    <blockquote
      className="mb-1 overflow-hidden rounded-md border-l-4 bg-black/5 px-2 py-1 text-[13px] dark:bg-black/20"
      style={{ borderColor: color }}
    >
      <p className="font-medium" style={{ color }}>
        {quoted.senderId === me.id
          ? "You"
          : (author?.user.name ?? "Former member")}
      </p>
      <p className="line-clamp-2 text-muted">
        {!quoted.ciphertext
          ? "Message deleted"
          : content.isError
            ? "Unavailable"
            : preview(quoted.type, content.data)}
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
  const own = message.senderId === me.id;
  const content = useContent(chat.id, message);
  const sender = chat.participants.find((p) => p.user.id === message.senderId);
  const canModerate = chat.type === "GROUP" && chat.me.role !== "MEMBER";
  const text = content.data?.text;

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
    <div className={`flex ${own ? "justify-end" : "justify-start"}`}>
      <div
        className={`group relative max-w-[85%] break-words rounded-lg px-2 pb-2 pt-1.5 shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] md:max-w-[65%] ${own ? "bg-bubble-out" : "bg-bubble-in"} ${first ? (own ? "tail-out" : "tail-in") : ""} ${reactions.size ? "mb-4" : ""}`}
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
        {message.deleted || content.isError ? (
          <div className="flow-root text-sm italic text-muted">
            <FaBan className="mr-1 inline" />
            <p className="inline">
              {message.deleted
                ? "This message was deleted"
                : "This message cannot be decrypted with your key"}
            </p>
            {meta}
          </div>
        ) : (
          <>
            {content.data?.files?.map((file) => (
              <Attachment key={file.mediaId} file={file} type={message.type} />
            ))}
            <div className="flow-root text-[14.2px] leading-[19px]">
              {text && <p className="inline whitespace-pre-wrap">{text}</p>}
              {meta}
            </div>
          </>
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
                  className={`whitespace-nowrap rounded-full border bg-bubble-in px-1.5 text-xs leading-5 shadow-sm ${mine ? "border-accent" : "border-line"}`}
                  title={names(users)}
                  onClick={() => actions.react(message, emoji, !mine)}
                >
                  {emoji} {users.length}
                </button>
              );
            })}
          </div>
        )}

        <div className="absolute right-1 top-1">
          <Menu
            label="Message actions"
            icon={<FaChevronDown size={12} />}
            alignLeft={!own}
            className={`flex h-6 w-7 items-center justify-center rounded-md text-muted opacity-0 focus-visible:opacity-100 group-hover:opacity-100 ${own ? "bg-bubble-out" : "bg-bubble-in"}`}
          >
            {!message.deleted && (
              <>
                <div className="flex justify-between px-3 py-2">
                  {REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      className="text-xl transition hover:scale-125"
                      onClick={() =>
                        actions.react(
                          message,
                          emoji,
                          !reactions.get(emoji)?.includes(me.id),
                        )
                      }
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
                <MenuItem label="Reply" onClick={() => actions.reply(message)} />
                {content.data && (
                  <>
                    <MenuItem
                      label="Forward"
                      onClick={() => actions.forward(message, content.data!)}
                    />
                    {text && (
                      <MenuItem
                        label="Copy text"
                        onClick={() => navigator.clipboard.writeText(text)}
                      />
                    )}
                  </>
                )}
                <MenuItem
                  label={message.pinned ? "Unpin" : "Pin"}
                  onClick={() => actions.pin(message)}
                />
                <MenuItem
                  label={message.starred ? "Unstar" : "Star"}
                  onClick={() => actions.star(message)}
                />
              </>
            )}
            <MenuItem
              label="Delete for me"
              danger
              onClick={() => actions.remove(message, "me")}
            />
            {!message.deleted && (own || canModerate) && (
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
