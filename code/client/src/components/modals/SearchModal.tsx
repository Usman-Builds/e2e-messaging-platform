"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { chatName, time } from "@/src/lib/format";
import MessagePreview from "@/src/components/chat/ui/MessagePreview";
import type { Chat, Message } from "@/src/types/api";
import { useSession } from "../providers/E2EProvider";
import Modal from "../ui/Modal";

function Result({
  hit,
  chat,
  onOpen,
}: {
  hit: Message;
  chat?: Chat;
  onOpen: () => void;
}) {
  const { me } = useSession();
  return (
    <Link
      href={`/chats/${hit.chatId}`}
      onClick={onOpen}
      className="rounded-lg border border-line p-2"
    >
      <p className="text-xs text-muted">
        {chat ? chatName(chat, me.id) : "Chat"} · {time(hit.sentAt)}
      </p>
      <p className="truncate text-sm"><MessagePreview type={hit.type} content={hit.content} /></p>
    </Link>
  );
}

export default function SearchModal({
  chats,
  onClose,
}: {
  chats: Chat[];
  onClose: () => void;
}) {
  const { messenger } = useSession();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Message[]>();
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    try {
      const ids = chats.map((c) => c.id);
      setHits(await messenger.search(ids, query));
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
        Searches the messages kept on this device.
      </p>
      {hits?.length === 0 && <p className="text-sm text-muted">No matches</p>}
      {hits?.map((hit) => (
        <Result
          key={`${hit.chatId}:${hit.id}`}
          hit={hit}
          chat={chats.find((c) => c.id === hit.chatId)}
          onOpen={onClose}
        />
      ))}
    </Modal>
  );
}
