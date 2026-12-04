"use client";

import { FormEvent, useState } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { preview, time } from "@/src/lib/format";
import { type Hit, searchMessages } from "@/src/lib/search";
import type { Chat } from "@/src/types/api";
import { useSession } from "../../providers/E2EProvider";
import { SidePanel } from "../../ui/Panel";

export default function SearchPanel({
  chat,
  onClose,
}: {
  chat: Chat;
  onClose: () => void;
}) {
  const { keyring } = useSession();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>();
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    try {
      setHits(await searchMessages(keyring, [chat.id], query));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SidePanel title="Search messages" onClose={onClose}>
      <form onSubmit={submit} className="flex gap-2">
        <input
          autoFocus
          className="field"
          placeholder="Search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="btn" disabled={busy || !query.trim()}>
          {busy ? "..." : "Go"}
        </button>
      </form>
      <p className="text-center text-xs text-muted">
        Messages are decrypted and searched on this device.
      </p>
      {hits?.length === 0 && (
        <p className="text-center text-sm text-muted">No messages found</p>
      )}
      {hits?.map(({ message, content }) => (
        <div key={message.id} className="border-b border-line pb-2">
          <p className="text-xs text-muted">{time(message.sentAt)}</p>
          <p className="break-words text-sm">
            {preview(message.type, content)}
          </p>
        </div>
      ))}
    </SidePanel>
  );
}
