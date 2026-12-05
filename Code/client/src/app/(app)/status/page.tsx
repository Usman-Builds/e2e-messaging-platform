"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FormEvent, ReactNode, useCallback, useState } from "react";
import {
  FaCircleNotch,
  FaEye,
  FaHeart,
  FaImage,
  FaPlus,
  FaTimes,
} from "react-icons/fa";
import toast from "react-hot-toast";
import StoryViewer from "@/src/components/status/StoryViewer";
import { useSession } from "@/src/components/providers/E2EProvider";
import Avatar from "@/src/components/ui/Avatar";
import EmptyState from "@/src/components/ui/EmptyState";
import Modal from "@/src/components/ui/Modal";
import Panes from "@/src/components/ui/Panes";
import { Column } from "@/src/components/ui/Panel";
import { errorMessage } from "@/src/endpoints/api";
import { useContacts } from "@/src/hooks/useChats";
import { time } from "@/src/lib/format";
import { uploadEncrypted } from "@/src/lib/media";
import { sealStory } from "@/src/lib/messaging/stories";
import { StatusService } from "@/src/services/misc.service";
import type { Story } from "@/src/types/api";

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
  const stories = useQuery({
    queryKey: ["status"],
    queryFn: StatusService.list,
  });
  const [composing, setComposing] = useState(false);
  const [viewing, setViewing] = useState<{ userId: number; start: number }>();
  const close = useCallback(() => setViewing(undefined), []);
  const all = stories.data ?? [];
  const mine = all.filter((s) => s.userId === me.id);
  // one row per person, with whoever posted last at the top
  const byPerson = new Map<number, Story[]>();
  for (const story of all) {
    if (story.userId === me.id) continue;
    byPerson.set(story.userId, [...(byPerson.get(story.userId) ?? []), story]);
  }
  const people = [...byPerson.values()].sort((a, b) =>
    b.at(-1)!.createdAt.localeCompare(a.at(-1)!.createdAt),
  );

  const row = (
    story: Story,
    label: string,
    detail: ReactNode,
    fresh: boolean,
    start = story.id,
  ) => (
    <button
      key={story.id}
      onClick={() => setViewing({ userId: story.userId, start })}
      className="row !px-5"
    >
      <span
        className={`rounded-full border-2 p-0.5 ${fresh ? "border-accent" : "border-muted/50"}`}
      >
        <Avatar name={story.user.name} src={story.user.avatar} />
      </span>
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        <span className="flex items-center gap-1.5 text-sm text-muted">
          {detail}
        </span>
      </span>
    </button>
  );

  const own = (story: Story) =>
    row(
      story,
      time(story.createdAt),
      <>
        <FaEye aria-hidden /> {story.views.length}{" "}
        {story.views.length === 1 ? "view" : "views"}
        <FaHeart className="ml-2 text-red-500" aria-hidden />
        {story.views.filter((v) => v.likedAt).length}
        <span className="sr-only">likes</span>
      </>,
      false,
    );

  const section = (title: string, fresh: boolean) => {
    const items = people.filter((list) => list.some((s) => !s.viewed) === fresh);
    return (
      items.length > 0 && (
        <>
          <p className="px-6 py-3 text-sm text-accent">{title}</p>
          {items.map((list) => {
            const latest = list.at(-1)!;
            return row(
              latest,
              latest.user.name,
              `${time(latest.createdAt)}${list.length > 1 ? ` · ${list.length} updates` : ""}`,
              fresh,
              (list.find((s) => !s.viewed) ?? list[0]).id,
            );
          })}
        </>
      )
    );
  };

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
          <>
            <p className="px-6 py-3 text-sm text-accent">My status</p>
            {[...mine].reverse().map(own)}
          </>
        )}
        {section("Recent updates", true)}
        {section("Viewed updates", false)}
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
        <StoryViewer
          key={viewing.userId}
          stories={all.filter((s) => s.userId === viewing.userId)}
          start={viewing.start}
          onClose={close}
        />
      )}
    </>
  );
}
