"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FormEvent, useEffect, useState } from "react";
import {
  FaCircleNotch,
  FaImage,
  FaPlus,
  FaTimes,
  FaTrash,
} from "react-icons/fa";
import toast from "react-hot-toast";
import Attachment from "@/src/components/chat/ui/Attachment";
import { useSession } from "@/src/components/providers/E2EProvider";
import Avatar from "@/src/components/ui/Avatar";
import EmptyState from "@/src/components/ui/EmptyState";
import Modal from "@/src/components/ui/Modal";
import Panes from "@/src/components/ui/Panes";
import { Column } from "@/src/components/ui/Panel";
import { errorMessage } from "@/src/endpoints/api";
import { useContacts } from "@/src/hooks/useChats";
import { time } from "@/src/lib/format";
import { typeFor, uploadEncrypted } from "@/src/lib/media";
import { openStory, sealStory } from "@/src/lib/messaging/stories";
import { StatusService } from "@/src/services/misc.service";
import type { Story } from "@/src/types/api";

/** Full-screen story viewer. */
function Viewer({ story, onClose }: { story: Story; onClose: () => void }) {
  const { me, messenger } = useSession();
  const client = useQueryClient();
  const contacts = useContacts();
  const content = useQuery({
    queryKey: ["story", story.id],
    queryFn: () =>
      openStory(messenger.device.account, me.id, messenger.trust, {
        ...story,
        authorKey: story.user.identityKey,
        wrappedKey: story.key.wrappedKey,
      }),
    retry: false,
  });
  const own = story.userId === me.id;
  const name = own ? "My status" : story.user.name;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const remove = async () => {
    try {
      await StatusService.remove(story.id);
      await client.invalidateQueries({ queryKey: ["status"] });
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={name}
      className="dark fixed inset-0 z-50 flex flex-col items-center bg-[#0b141a] p-4 text-[#e9edef]"
    >
      <div className="flex w-full max-w-xl items-center gap-3">
        <Avatar size="sm" name={story.user.name} src={story.user.avatar} />
        <div className="flex-1">
          <p>{name}</p>
          <p className="text-xs text-muted">{time(story.createdAt)}</p>
        </div>
        {own && (
          <button className="icon-btn" title="Delete status" onClick={remove}>
            <FaTrash />
          </button>
        )}
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <FaTimes />
        </button>
      </div>
      <div className="flex min-h-0 w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 text-center">
        {content.isError && (
          <p className="text-muted">{errorMessage(content.error)}</p>
        )}
        {content.data?.file && (
          <Attachment
            file={content.data.file}
            type={typeFor(content.data.file.mime)}
          />
        )}
        <p className="whitespace-pre-wrap text-2xl">{content.data?.text}</p>
      </div>
      {own && (
        <p className="text-sm text-muted">
          Seen by{" "}
          {story.views
            .map((v) => contacts.data?.find((c) => c.id === v.userId)?.name)
            .filter(Boolean)
            .join(", ") || "nobody yet"}
        </p>
      )}
    </div>
  );
}

function Composer({ onClose }: { onClose: () => void }) {
  const { me, messenger } = useSession();
  const client = useQueryClient();
  const contacts = useContacts();
  const [text, setText] = useState("");
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);

  const post = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await StatusService.create(
        await sealStory(
          messenger.device.account,
          me.id,
          messenger.trust,
          contacts.data ?? [],
          {
            text: text.trim() || undefined,
            file: file ? await uploadEncrypted(file, file.name) : undefined,
          },
        ),
      );
      await client.invalidateQueries({ queryKey: ["status"] });
      toast.success("Status posted");
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="New status" onClose={onClose}>
      <form onSubmit={post} className="flex flex-col gap-3">
        <textarea
          autoFocus
          rows={4}
          className="field"
          placeholder="Share an update. It disappears after 24 hours."
          maxLength={1000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {file ? (
          <div className="flex items-center gap-3 rounded-lg bg-bg px-3 py-2 text-sm">
            <FaImage className="shrink-0 text-accent" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
            <button
              type="button"
              className="icon-btn !h-7 !w-7"
              title="Remove attachment"
              aria-label="Remove attachment"
              onClick={() => setFile(undefined)}
            >
              <FaTimes />
            </button>
          </div>
        ) : (
          <label className="btn-ghost flex cursor-pointer items-center justify-center gap-2 focus-within:ring-2 focus-within:ring-accent">
            <FaImage aria-hidden /> Add a photo or video
            <input
              type="file"
              accept="image/*,video/*"
              className="sr-only"
              onChange={(e) => setFile(e.target.files?.[0])}
            />
          </label>
        )}
        <button
          className="btn self-end"
          disabled={busy || !contacts.data || (!text.trim() && !file)}
        >
          {busy ? "Posting..." : "Post"}
        </button>
      </form>
    </Modal>
  );
}

export default function StatusPage() {
  const { me } = useSession();
  const client = useQueryClient();
  const stories = useQuery({
    queryKey: ["status"],
    queryFn: StatusService.list,
  });
  const [composing, setComposing] = useState(false);
  const [viewing, setViewing] = useState<Story>();
  const all = stories.data ?? [];
  const mine = all.filter((s) => s.userId === me.id);
  const others = all.filter((s) => s.userId !== me.id);

  const open = (story: Story) => {
    setViewing(story);
    if (!story.viewed && story.userId !== me.id) {
      void StatusService.view(story.id).then(() =>
        client.invalidateQueries({ queryKey: ["status"] }),
      );
    }
  };

  const row = (story: Story, label: string) => (
    <button key={story.id} onClick={() => open(story)} className="row !px-5">
      <span
        className={`rounded-full border-2 p-0.5 ${story.viewed || story.userId === me.id ? "border-muted/50" : "border-accent"}`}
      >
        <Avatar name={story.user.name} src={story.user.avatar} />
      </span>
      <span>
        <span className="block">{label}</span>
        <span className="text-sm text-muted">{time(story.createdAt)}</span>
      </span>
    </button>
  );

  const section = (title: string, items: Story[]) =>
    items.length > 0 && (
      <>
        <p className="px-6 py-3 text-sm text-accent">{title}</p>
        {items.map((s) => row(s, s.user.name))}
      </>
    );

  const list = (
    <Column
      title="Status"
      actions={
        <button
          className="icon-btn"
          title="New status"
          onClick={() => setComposing(true)}
        >
          <FaPlus size={18} />
        </button>
      }
    >
      <div className="scroll">
        {mine.length === 0 ? (
          <button className="row !px-5" onClick={() => setComposing(true)}>
            <Avatar name={me.name} src={me.avatar} />
            <span>
              <span className="block">Add status</span>
              <span className="text-sm text-muted">
                Disappears after 24 hours
              </span>
            </span>
          </button>
        ) : (
          mine.map((s) => row(s, "My status"))
        )}
        {section(
          "Recent updates",
          others.filter((s) => !s.viewed),
        )}
        {section(
          "Viewed updates",
          others.filter((s) => s.viewed),
        )}
      </div>
    </Column>
  );

  return (
    <>
      <Panes side={list}>
        <EmptyState
          icon={<FaCircleNotch size={90} />}
          title="Status"
          text="Share photos, videos and text that disappear after 24 hours. Only your contacts can see them."
        />
      </Panes>
      {composing && <Composer onClose={() => setComposing(false)} />}
      {viewing && (
        <Viewer story={viewing} onClose={() => setViewing(undefined)} />
      )}
    </>
  );
}
