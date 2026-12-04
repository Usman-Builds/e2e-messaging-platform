"use client";

import { useRouter } from "next/navigation";
import { ReactNode, useState } from "react";
import { FaUserPlus, FaUsers } from "react-icons/fa";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useContacts } from "@/src/hooks/useChats";
import { ChatsService } from "@/src/services/chats.service";
import AddFriendModal from "../../modals/AddFriendModal";
import Avatar from "../../ui/Avatar";
import { Column } from "../../ui/Panel";
import SearchInput from "../../ui/SearchInput";

function Action({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button className="row" onClick={onClick}>
      <span className="flex h-[49px] w-[49px] items-center justify-center rounded-full bg-accent text-white">
        {icon}
      </span>
      <span>{label}</span>
    </button>
  );
}

export default function NewChat({
  onBack,
  onGroup,
}: {
  onBack: () => void;
  onGroup: () => void;
}) {
  const router = useRouter();
  const contacts = useContacts();
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const needle = search.trim().toLowerCase();
  const shown = contacts.data?.filter(
    (c) =>
      c.name.toLowerCase().includes(needle) || c.username?.includes(needle),
  );

  const open = async (userId: number) => {
    try {
      const chat = await ChatsService.open(userId);
      onBack();
      router.push(`/chats/${chat.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Column title="New chat" onBack={onBack}>
      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder="Search name or username"
      />
      <div className="scroll">
        <Action icon={<FaUsers size={20} />} label="New group" onClick={onGroup} />
        <Action
          icon={<FaUserPlus size={20} />}
          label="New contact"
          onClick={() => setAdding(true)}
        />
        <p className="px-6 py-4 text-sm text-accent">Contacts on Privy</p>
        {shown?.length === 0 && (
          <p className="px-6 text-sm text-muted">No contacts found</p>
        )}
        {shown?.map((c) => (
          <button key={c.id} className="row" onClick={() => open(c.id)}>
            <Avatar name={c.name} src={c.avatar} />
            <span className="min-w-0">
              <span className="block truncate">{c.name}</span>
              <span className="block truncate text-sm text-muted">
                {c.status || `@${c.username}`}
              </span>
            </span>
          </button>
        ))}
      </div>
      {adding && <AddFriendModal onClose={() => setAdding(false)} />}
    </Column>
  );
}
