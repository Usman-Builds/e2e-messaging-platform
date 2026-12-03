"use client";

import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useContacts } from "@/src/hooks/useChats";
import { ChatsService } from "@/src/services/chats.service";
import Avatar from "../ui/Avatar";
import Modal from "../ui/Modal";

export default function NewChatModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const contacts = useContacts();

  const open = async (userId: number) => {
    try {
      const chat = await ChatsService.open(userId);
      onClose();
      router.push(`/chats/${chat.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Modal title="New chat" onClose={onClose}>
      {contacts.data?.length === 0 && (
        <p className="text-sm text-muted">Add a contact first.</p>
      )}
      {contacts.data?.map((c) => (
        <button key={c.id} className="row rounded-lg" onClick={() => open(c.id)}>
          <Avatar name={c.name} src={c.avatar} online={c.online} />
          <span className="truncate">{c.name}</span>
        </button>
      ))}
    </Modal>
  );
}
