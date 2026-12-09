"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { chatAvatar, chatName } from "@/src/lib/format";
import type { Chat, Message } from "@/src/types/api";
import { useSession } from "../providers/E2EProvider";
import Avatar from "../ui/Avatar";
import Modal from "../ui/Modal";

export default function ForwardModal({
  message,
  chats,
  onClose,
}: {
  message: Message;
  chats: Chat[];
  onClose: () => void;
}) {
  const { me, messenger } = useSession();
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  const forward = async () => {
    setBusy(true);
    try {
      // encrypted again for each conversation it goes to
      for (const chatId of selected) {
        await messenger.send(chatId, {
          type: message.type,
          content: message.content,
          forwarded: true,
        });
      }
      toast.success("Forwarded");
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="Forward to" onClose={onClose}>
      <div className="max-h-72 overflow-y-auto">
        {chats.map((chat) => (
          <label key={chat.id} className="row cursor-pointer rounded-lg">
            <input
              type="checkbox"
              className="check"
              checked={selected.includes(chat.id)}
              onChange={(e) =>
                setSelected(
                  e.target.checked
                    ? [...selected, chat.id]
                    : selected.filter((id) => id !== chat.id),
                )
              }
            />
            <Avatar
              size="sm"
              name={chatName(chat, me.id)}
              src={chatAvatar(chat, me.id)}
            />
            <span className="truncate">{chatName(chat, me.id)}</span>
          </label>
        ))}
      </div>
      <button
        className="btn"
        disabled={busy || selected.length === 0}
        onClick={forward}
      >
        Forward
      </button>
    </Modal>
  );
}
