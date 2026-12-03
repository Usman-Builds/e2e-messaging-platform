"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { ContactsService } from "@/src/services/contacts.service";
import Avatar from "../ui/Avatar";
import Modal from "../ui/Modal";

export default function AddFriendModal({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const results = useQuery({
    queryKey: ["contact-search", q],
    queryFn: () => ContactsService.search(q),
    enabled: q.length >= 3,
  });

  const add = async (username: string) => {
    try {
      await ContactsService.add(username);
      toast.success("Request sent");
      void client.invalidateQueries({ queryKey: ["contacts"] });
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Modal title="Add a contact" onClose={onClose}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (q) void add(q);
        }}
      >
        <input
          autoFocus
          className="field"
          placeholder="Username"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="btn" disabled={!q}>
          Add
        </button>
      </form>
      {results.data?.others.map((user) => (
        <div key={user.id} className="flex items-center gap-3">
          <Avatar name={user.name} src={user.avatar} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm">{user.name}</p>
            <p className="truncate text-xs text-muted">@{user.username}</p>
          </div>
          <button className="btn-ghost" onClick={() => add(user.username!)}>
            Add
          </button>
        </div>
      ))}
    </Modal>
  );
}
