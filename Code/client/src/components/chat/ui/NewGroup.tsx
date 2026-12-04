"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { FaCheck } from "react-icons/fa";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useContacts } from "@/src/hooks/useChats";
import { ChatsService } from "@/src/services/chats.service";
import { useSession } from "../../providers/E2EProvider";
import Avatar from "../../ui/Avatar";
import { Column } from "../../ui/Panel";

export default function NewGroup({
  onBack,
  onDone,
}: {
  onBack: () => void;
  /** the group exists; show the chat list again */
  onDone: () => void;
}) {
  const router = useRouter();
  const { messenger } = useSession();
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
      const group = await ChatsService.createGroup(members);
      // set up the encrypted conversation with exactly the people chosen, then
      // tell them what it is called: the server never learns that
      await messenger
        .establish(group.id, members)
        .then(() =>
          messenger.setDetails(group.id, {
            name: name.trim(),
            description: description.trim(),
          }),
        )
        .catch((error) => toast.error(errorMessage(error)));
      void client.invalidateQueries({ queryKey: ["chats"] });
      onDone();
      router.push(`/chats/${group.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Column title="New group" onBack={onBack}>
      {/* with little height the whole form scrolls, not just the member list */}
      <form
        onSubmit={submit}
        className="flex min-h-0 flex-1 flex-col short:overflow-y-auto"
      >
        <div className="flex flex-col gap-3 px-6 py-3">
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
        </div>
        <p className="px-6 py-2 text-sm text-accent">Add group members</p>
        <div className="scroll short:flex-none short:overflow-visible">
          {contacts.data?.map((c) => (
            <label key={c.id} className="row cursor-pointer">
              <input
                type="checkbox"
                className="check"
                checked={members.includes(c.id)}
                onChange={(e) =>
                  setMembers(
                    e.target.checked
                      ? [...members, c.id]
                      : members.filter((id) => id !== c.id),
                  )
                }
              />
              <Avatar name={c.name} src={c.avatar} />
              <span className="truncate">{c.name}</span>
            </label>
          ))}
        </div>
        <div className="flex justify-center p-4 short:sticky short:bottom-0 short:bg-panel short:p-2">
          <button
            className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-white disabled:opacity-40"
            aria-label="Create group"
            title="Create group"
            disabled={busy || !name.trim()}
          >
            <FaCheck size={20} />
          </button>
        </div>
      </form>
    </Column>
  );
}
