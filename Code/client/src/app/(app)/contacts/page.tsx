"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FaComment, FaStar, FaThumbtack, FaUserPlus } from "react-icons/fa";
import toast from "react-hot-toast";
import AddFriendModal from "@/src/components/modals/AddFriendModal";
import FriendRequestsModal from "@/src/components/modals/FriendRequestsModal";
import Avatar from "@/src/components/ui/Avatar";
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

  return (
    <main className="flex-1 overflow-y-auto bg-panel">
      <div className="mx-auto flex max-w-2xl flex-col gap-3 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">Contacts</h1>
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={() => setDialog("requests")}>
              Requests{requests.data?.length ? ` (${requests.data.length})` : ""}
            </button>
            <button
              className="btn flex items-center gap-2"
              onClick={() => setDialog("add")}
            >
              <FaUserPlus /> Add
            </button>
          </div>
        </div>
        <input
          className="field"
          placeholder="Search contacts"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {shown?.length === 0 && (
          <p className="text-sm text-muted">No contacts found</p>
        )}
        {shown?.map((c) => (
          <div
            key={c.id}
            className="flex items-center gap-3 rounded-lg border border-line p-3"
          >
            <Avatar name={c.name} src={c.avatar} online={c.online} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{c.name}</p>
              <p className="truncate text-xs text-muted">
                @{c.username} {c.status ? `· ${c.status}` : ""}
              </p>
              <p className="text-xs text-muted">{presence(c)}</p>
            </div>
            <button
              className={`icon-btn ${c.pinned ? "text-accent" : "text-muted"}`}
              title={c.pinned ? "Unpin" : "Pin"}
              onClick={() =>
                act(() =>
                  ContactsService.setPreference(c.id, { pinned: !c.pinned }),
                )
              }
            >
              <FaThumbtack />
            </button>
            <button
              className={`icon-btn ${c.favorite ? "text-yellow-500" : "text-muted"}`}
              title={c.favorite ? "Remove favourite" : "Favourite"}
              onClick={() =>
                act(() =>
                  ContactsService.setPreference(c.id, {
                    favorite: !c.favorite,
                  }),
                )
              }
            >
              <FaStar />
            </button>
            <button
              className="icon-btn"
              title="Message"
              onClick={() =>
                act(async () => {
                  const chat = await ChatsService.open(c.id);
                  router.push(`/chats/${chat.id}`);
                })
              }
            >
              <FaComment />
            </button>
            <button
              className="text-xs text-red-500 underline"
              onClick={() =>
                confirm(`Remove ${c.name}?`) &&
                act(() => ContactsService.remove(c.id))
              }
            >
              Remove
            </button>
            <button
              className="text-xs text-red-500 underline"
              onClick={() =>
                confirm(`Block ${c.name}?`) &&
                act(() => ContactsService.block(c.id))
              }
            >
              Block
            </button>
          </div>
        ))}

        {!!blocked.data?.length && (
          <>
            <h2 className="mt-4 font-semibold">Blocked</h2>
            {blocked.data.map((u) => (
              <div key={u.id} className="flex items-center gap-3">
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
      {dialog === "add" && <AddFriendModal onClose={() => setDialog(undefined)} />}
      {dialog === "requests" && (
        <FriendRequestsModal onClose={() => setDialog(undefined)} />
      )}
    </main>
  );
}
