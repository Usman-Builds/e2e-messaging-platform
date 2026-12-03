"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useContacts } from "@/src/hooks/useChats";
import { ChatsService } from "@/src/services/chats.service";
import Avatar from "../ui/Avatar";
import Modal from "../ui/Modal";

export default function NewGroupModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const client = useQueryClient();
  const contacts = useContacts();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [members, setMembers] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const group = await ChatsService.createGroup({
        name: name.trim(),
        description: description.trim() || undefined,
        memberIds: members,
      });
      void client.invalidateQueries({ queryKey: ["chats"] });
      onClose();
      router.push(`/chats/${group.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="New group" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <input
          autoFocus
          className="field"
          placeholder="Group name"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="field"
          placeholder="Description (optional)"
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="max-h-60 overflow-y-auto">
          {contacts.data?.map((c) => (
            <label key={c.id} className="row cursor-pointer rounded-lg">
              <input
                type="checkbox"
                checked={members.includes(c.id)}
                onChange={(e) =>
                  setMembers(
                    e.target.checked
                      ? [...members, c.id]
                      : members.filter((id) => id !== c.id),
                  )
                }
              />
              <Avatar name={c.name} src={c.avatar} size="sm" />
              <span className="truncate">{c.name}</span>
            </label>
          ))}
        </div>
        <button className="btn" disabled={busy || !name.trim()}>
          Create group
        </button>
      </form>
    </Modal>
  );
}
