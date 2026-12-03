"use client";

import {
  FaCheck,
  FaCheckDouble,
  FaChevronDown,
  FaClock,
  FaShare,
  FaStar,
  FaThumbtack,
} from "react-icons/fa";
import { useContent } from "@/src/hooks/useChats";
import { preview, time } from "@/src/lib/format";
import type { Chat, Content, Message } from "@/src/types/api";
import { useSession } from "../../providers/E2EProvider";
import Menu, { MenuItem } from "../../ui/Menu";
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

function Ticks({ message, chat }: { message: Message; chat: Chat }) {
  const others = chat.participants.length - 1;
  const read = message.receipts.filter((r) => r.readAt).length;
  const delivered = message.receipts.filter((r) => r.deliveredAt).length;
  if (others > 0 && read >= others) {
    return <FaCheckDouble className="text-sky-400" title="Read" />;
  }
  if (others > 0 && delivered >= others) {
    return <FaCheckDouble title="Delivered" />;
  }
  return <FaCheck title="Sent" />;
}

function Quote({ chat, message }: { chat: Chat; message: Message }) {
  const quoted = message.replyTo!;
  const content = useContent(chat.id, quoted);
  const author = chat.participants.find((p) => p.user.id === quoted.senderId);
  return (
    <blockquote className="mb-1 rounded border-l-4 border-accent bg-black/5 px-2 py-1 text-xs dark:bg-white/10">
      <p className="font-medium">{author?.user.name ?? "Former member"}</p>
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
  actions,
}: {
  chat: Chat;
  message: Message;
  actions: MessageActions;
}) {
  const { me } = useSession();
  const own = message.senderId === me.id;
  const content = useContent(chat.id, message);
  const sender = chat.participants.find((p) => p.user.id === message.senderId);
  const canModerate = chat.type === "GROUP" && chat.me.role !== "MEMBER";

  const reactions = new Map<string, number[]>();
  for (const r of message.reactions) {
    reactions.set(r.emoji, [...(reactions.get(r.emoji) ?? []), r.userId]);
  }

  return (
    <div className={`group flex gap-1 ${own ? "flex-row-reverse" : ""}`}>
      <div
        className={`w-fit max-w-[70%] break-words rounded-2xl px-3 py-2 shadow ${own ? "rounded-br-sm bg-bubble-out" : "rounded-bl-sm bg-bubble-in"}`}
      >
        {chat.type === "GROUP" && !own && (
          <p className="text-xs font-semibold text-accent">
            {sender?.user.name ?? "Former member"}
          </p>
        )}
        {message.forwarded && (
          <p className="flex items-center gap-1 text-xs italic text-muted">
            <FaShare /> Forwarded
          </p>
        )}
        {message.replyTo && !message.deleted && (
          <Quote chat={chat} message={message} />
        )}
        {message.deleted ? (
          <p className="text-sm italic text-muted">This message was deleted</p>
        ) : content.isError ? (
          <p className="text-sm italic text-muted">
            This message cannot be decrypted with your key
          </p>
        ) : (
          <>
            {content.data?.files?.map((file) => (
              <Attachment key={file.mediaId} file={file} type={message.type} />
            ))}
            {content.data?.text && (
              <p className="whitespace-pre-wrap text-sm">{content.data.text}</p>
            )}
          </>
        )}
        <div className="mt-1 flex items-center justify-end gap-1 text-[11px] text-muted">
          {message.expiresAt && <FaClock title="Disappearing message" />}
          {message.pinned && <FaThumbtack title="Pinned" />}
          {message.starred && <FaStar title="Starred" />}
          <span>{time(message.sentAt)}</span>
          {own && !message.deleted && <Ticks message={message} chat={chat} />}
        </div>
        {reactions.size > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {[...reactions].map(([emoji, users]) => {
              const mine = users.includes(me.id);
              return (
                <button
                  key={emoji}
                  className={`rounded-full border px-2 text-xs ${mine ? "border-accent" : "border-line"}`}
                  title={users
                    .map(
                      (id) =>
                        chat.participants.find((p) => p.user.id === id)?.user
                          .name ?? "Former member",
                    )
                    .join(", ")}
                  onClick={() => actions.react(message, emoji, !mine)}
                >
                  {emoji} {users.length}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="self-start opacity-0 transition focus-within:opacity-100 group-hover:opacity-100">
        <Menu label="Message actions" icon={<FaChevronDown size={12} />}>
          {!message.deleted && (
            <>
              <div className="flex justify-between p-2">
                {REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    className="text-lg"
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
                  {content.data.text && (
                    <MenuItem
                      label="Copy text"
                      onClick={() =>
                        navigator.clipboard.writeText(content.data!.text!)
                      }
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
  );
}
