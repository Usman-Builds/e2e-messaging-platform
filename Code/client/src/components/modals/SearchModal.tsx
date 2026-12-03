"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useContent } from "@/src/hooks/useChats";
import { chatName, preview, time } from "@/src/lib/format";
import { type Hit, searchMessages } from "@/src/lib/search";
import type { Chat } from "@/src/types/api";
import { useSession } from "../providers/E2EProvider";
import Modal from "../ui/Modal";

function Result({
  hit,
  chat,
  onOpen,
}: {
  hit: Hit;
  chat?: Chat;
  onOpen: () => void;
}) {
  const { me } = useSession();
  const content = useContent(hit.message.chatId, hit.message);
  return (
    <Link
      href={`/chats/${hit.message.chatId}`}
      onClick={onOpen}
      className="rounded-lg border border-line p-2"
    >
      <p className="text-xs text-muted">
        {chat ? chatName(chat, me.id) : "Chat"} · {time(hit.message.sentAt)}
      </p>
      <p className="truncate text-sm">
        {preview(hit.message.type, content.data ?? hit.content)}
      </p>
    </Link>
  );
}

export default function SearchModal({
  chats,
  chatId,
  onClose,
}: {
  chats: Chat[];
  /** limit the search to one chat */
  chatId?: number;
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
      const ids = chatId ? [chatId] : chats.map((c) => c.id);
      setHits(await searchMessages(keyring, ids, query));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Search messages" onClose={onClose}>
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
      <p className="text-xs text-muted">
        Messages are decrypted and searched on this device.
      </p>
      {hits?.length === 0 && <p className="text-sm text-muted">No matches</p>}
      {hits?.map((hit) => (
        <Result
          key={hit.message.id}
          hit={hit}
          chat={chats.find((c) => c.id === hit.message.chatId)}
          onOpen={onClose}
        />
      ))}
    </Modal>
  );
}
