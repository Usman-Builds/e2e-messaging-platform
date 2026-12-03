"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { chatAvatar, chatName } from "@/src/lib/format";
import { ChatsService } from "@/src/services/chats.service";
import type { Chat, Content, Message } from "@/src/types/api";
import { useSession } from "../providers/E2EProvider";
import Avatar from "../ui/Avatar";
import Modal from "../ui/Modal";

export default function ForwardModal({
  message,
  content,
  chats,
  onClose,
}: {
  message: Message;
  content: Content;
  chats: Chat[];
  onClose: () => void;
}) {
  const { me, keyring } = useSession();
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  const forward = async () => {
    setBusy(true);
    try {
      // re-encrypted separately under each target chat's key
      const targets = [];
      for (const chatId of selected) {
        targets.push({
          chatId,
          ...(await keyring.seal(chatId, content)),
          mediaIds: content.files?.map((f) => f.mediaId),
        });
      }
      await ChatsService.forward(message.chatId, message.id, targets);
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
