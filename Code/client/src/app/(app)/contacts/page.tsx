"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  FaAddressBook,
  FaEllipsisV,
  FaStar,
  FaThumbtack,
  FaUserFriends,
  FaUserPlus,
} from "react-icons/fa";
import toast from "react-hot-toast";
import AddFriendModal from "@/src/components/modals/AddFriendModal";
import FriendRequestsModal from "@/src/components/modals/FriendRequestsModal";
import Avatar from "@/src/components/ui/Avatar";
import { ask } from "@/src/components/ui/Confirm";
import EmptyState from "@/src/components/ui/EmptyState";
import Menu, { MenuItem } from "@/src/components/ui/Menu";
import Panes from "@/src/components/ui/Panes";
import { Column } from "@/src/components/ui/Panel";
import SearchInput from "@/src/components/ui/SearchInput";
import { errorMessage } from "@/src/endpoints/api";
import { useContacts } from "@/src/hooks/useChats";
import { presence } from "@/src/lib/format";
import { ChatsService } from "@/src/services/chats.service";
import { ContactsService } from "@/src/services/contacts.service";

export default function ContactsPage() {
  const router = useRouter();
  const client = useQueryClient();
  const contacts = useContacts();
  const blocked = useQuery({
    queryKey: ["blocked"],
    queryFn: ContactsService.blocked,
  });
  const requests = useQuery({
    queryKey: ["friend-requests"],
    queryFn: ContactsService.incomingRequests,
  });
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<"add" | "requests">();

  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
      for (const key of ["contacts", "blocked", "chats"]) {
        await client.invalidateQueries({ queryKey: [key] });
      }
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const needle = search.trim().toLowerCase();
  const shown = contacts.data?.filter(
    (c) =>
      c.name.toLowerCase().includes(needle) || c.username?.includes(needle),
  );

  const list = (
    <Column
      title="Contacts"
      actions={
        <button
          className="icon-btn"
          title="Add a contact"
          onClick={() => setDialog("add")}
        >
          <FaUserPlus size={19} />
        </button>
      }
    >
      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder="Search contacts"
      />
      <div className="scroll pb-2">
        <button className="row !px-5" onClick={() => setDialog("requests")}>
          <span className="flex w-[49px] justify-center text-accent">
            <FaUserFriends size={20} />
          </span>
          <span className="flex-1">Friend requests</span>
          {!!requests.data?.length && (
            <span className="min-w-5 rounded-full bg-badge px-1.5 text-center text-xs font-semibold leading-5 text-white">
              {requests.data.length}
            </span>
          )}
        </button>
        {shown?.length === 0 && (
          <p className="px-6 py-3 text-sm text-muted">No contacts found</p>
        )}
        {shown?.map((c) => (
          <div
            key={c.id}
            data-contact={c.username}
            className="mx-2 flex items-center rounded-xl pr-1 hover:bg-hover"
          >
            <button
              className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left"
              title="Message"
              onClick={() =>
                act(async () => {
                  const chat = await ChatsService.open(c.id);
                  router.push(`/chats/${chat.id}`);
                })
              }
            >
              <Avatar name={c.name} src={c.avatar} online={c.online} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{c.name}</span>
                <span className="block truncate text-sm text-muted">
                  {c.status || `@${c.username}`}
                </span>
                <span className="block truncate text-xs text-muted">
                  {presence(c)}
                </span>
              </span>
              {c.pinned && (
                <FaThumbtack className="text-muted" title="Pinned" />
              )}
              {c.favorite && (
                <FaStar className="text-[#ffb938]" title="Favorite" />
              )}
            </button>
            <Menu label={`Manage ${c.name}`} icon={<FaEllipsisV />}>
              <MenuItem
                label={c.pinned ? "Unpin" : "Pin"}
                onClick={() =>
                  act(() =>
                    ContactsService.setPreference(c.id, { pinned: !c.pinned }),
                  )
                }
              />
              <MenuItem
                label={c.favorite ? "Remove favorite" : "Add to favorites"}
                onClick={() =>
                  act(() =>
                    ContactsService.setPreference(c.id, {
                      favorite: !c.favorite,
                    }),
                  )
                }
              />
              <MenuItem
                label="Remove"
                danger
                onClick={async () => {
                  const sure = await ask({
                    title: `Remove ${c.name}?`,
                    message: "They are removed from your contacts.",
                    action: "Remove",
                    danger: true,
                  });
                  if (sure) await act(() => ContactsService.remove(c.id));
                }}
              />
              <MenuItem
                label="Block"
                danger
                onClick={async () => {
                  const sure = await ask({
                    title: `Block ${c.name}?`,
                    message:
                      "You will not be able to message or call each other.",
                    action: "Block",
                    danger: true,
                  });
                  if (sure) await act(() => ContactsService.block(c.id));
                }}
              />
            </Menu>
          </div>
        ))}

        {!!blocked.data?.length && (
          <>
            <h2 className="px-6 py-3 text-sm text-accent">Blocked</h2>
            {blocked.data.map((u) => (
              <div key={u.id} className="flex items-center gap-3 px-5 py-2">
                <Avatar name={u.name} size="sm" />
                <span className="flex-1 truncate">{u.name}</span>
                <button
                  className="btn-ghost"
                  onClick={() => act(() => ContactsService.unblock(u.id))}
                >
                  Unblock
                </button>
              </div>
            ))}
          </>
        )}
      </div>
      {dialog === "add" && (
        <AddFriendModal onClose={() => setDialog(undefined)} />
      )}
      {dialog === "requests" && (
        <FriendRequestsModal onClose={() => setDialog(undefined)} />
      )}
    </Column>
  );

  return (
    <Panes side={list}>
      <EmptyState
        icon={<FaAddressBook size={90} />}
        title="Contacts"
        text="Select a contact to open your chat, or add someone by their username."
      />
    </Panes>
  );
}
