"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  FaChevronLeft,
  FaChevronRight,
  FaEye,
  FaPaperPlane,
  FaTimes,
  FaTrash,
} from "react-icons/fa";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { STATUS_QUOTE, time } from "@/src/lib/format";
import { typeFor } from "@/src/lib/media";
import { openStory, type StoryContent } from "@/src/lib/messaging/stories";
import { ChatsService } from "@/src/services/chats.service";
import { StatusService } from "@/src/services/misc.service";
import type { Story } from "@/src/types/api";
import { useSession } from "../providers/E2EProvider";
import Avatar from "../ui/Avatar";
import { ask } from "../ui/Confirm";
import Heart from "../ui/Heart";
import { background } from "./colors";
import StoryActivity from "./StoryActivity";
import StoryMedia from "./StoryMedia";

/** What a reply shows of the status it answers. */
function excerpt(content: StoryContent) {
  if (content.text) return content.text.slice(0, 300);
  const kind = content.file && typeFor(content.file.mime);
  return kind === "VIDEO" ? "Video" : "Photo";
}

/** The reply box and like button under someone else's status. */
function Respond({
  story,
  content,
}: {
  story: Story;
  content: StoryContent | undefined;
}) {
  const { messenger } = useSession();
  const client = useQueryClient();
  const [text, setText] = useState("");

  const reply = async (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || !content) return;
    setText("");
    try {
      const chat = await ChatsService.open(story.userId);
      void client.invalidateQueries({ queryKey: ["chats"] });
      await messenger.send(chat.id, {
        type: "TEXT",
        content: { text: body },
        quoted: {
          id: `${STATUS_QUOTE}${story.id}`,
          senderId: story.userId,
          type: "TEXT",
          content: { text: excerpt(content) },
        },
      });
      toast.success("Reply sent");
    } catch (err) {
      setText((typed) => typed || body);
      toast.error(errorMessage(err, "Could not send the reply"));
    }
  };

  const like = async () => {
    const liked = !story.liked;
    const set = (value: boolean) =>
      client.setQueryData<Story[]>(["status"], (all) =>
        all?.map((s) => (s.id === story.id ? { ...s, liked: value } : s)),
      );
    await client.cancelQueries({ queryKey: ["status"] });
    set(liked);
    try {
      await StatusService.like(story.id, liked);
    } catch (err) {
      set(!liked);
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="flex w-full max-w-xl items-center gap-2">
      <form onSubmit={reply} className="flex min-w-0 flex-1 items-center gap-1">
        <input
          className="min-w-0 flex-1 rounded-full bg-input px-4 py-2.5 text-sm outline-none placeholder:text-muted focus:ring-2 focus:ring-accent"
          placeholder={`Reply to ${story.user.name}`}
          aria-label="Reply to this status"
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {text.trim() && (
          <button
            className="icon-btn"
            title="Send reply"
            aria-label="Send reply"
            disabled={!content}
            onMouseDown={(e) => e.preventDefault()}
          >
            <FaPaperPlane size={18} />
          </button>
        )}
      </form>
      <button
        className="icon-btn !h-11 !w-11"
        aria-label={story.liked ? "Remove like" : "Like"}
        aria-pressed={story.liked}
        title={story.liked ? "Remove like" : "Like"}
        onClick={like}
      >
        <Heart
          filled={story.liked}
          size={28}
          className={story.liked ? "reaction" : ""}
        />
      </button>
    </div>
  );
}

/**
 * Full-screen status viewer, stepping through one person's statuses. For your
 * own, who has seen and liked each is listed beside it, or on a phone in a
 * sheet that slides up.
 */
export default function StoryViewer({
  stories,
  start,
  onClose,
}: {
  /** one author's, oldest first, as the server last described them */
  stories: Story[];
  start: number;
  onClose: () => void;
}) {
  const { me, messenger } = useSession();
  const client = useQueryClient();
  const [current, setCurrent] = useState(start);
  const [sheet, setSheet] = useState(false);
  const found = stories.findIndex((s) => s.id === current);
  const index = Math.max(0, found);
  const story = stories[index];
  const own = story?.userId === me.id;

  const content = useQuery({
    queryKey: ["story", story?.id],
    queryFn: () =>
      openStory(messenger.device.account, me.id, messenger.trust, {
        ...story,
        authorKey: story.user.identityKey,
        wrappedKey: story.key.wrappedKey,
      }),
    enabled: !!story,
    retry: false,
    staleTime: Infinity,
  });

  const step = useCallback(
    (by: number) => {
      const next = stories[index + by];
      if (next) setCurrent(next.id);
      else if (by > 0) onClose();
    },
    [stories, index, onClose],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if ((e.target as Element).closest("input, textarea")) return;
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, step]);

  const unseen = !!story && !own && !story.viewed;
  const id = story?.id;
  useEffect(() => {
    if (!unseen) return;
    void StatusService.view(id!)
      .then(() => client.invalidateQueries({ queryKey: ["status"] }))
      .catch(() => undefined);
  }, [id, unseen, client]);

  // the last of them was deleted or expired
  useEffect(() => {
    if (!story) onClose();
  }, [story, onClose]);
  if (!story) return null;

  const name = own ? "My status" : story.user.name;
  const likes = story.views.filter((v) => v.likedAt).length;

  const remove = async () => {
    const question = { title: "Delete this status?", action: "Delete", danger: true };
    if (!(await ask(question))) return;
    try {
      const next = stories[index + 1] ?? stories[index - 1];
      await StatusService.remove(story.id);
      if (next) setCurrent(next.id);
      await client.invalidateQueries({ queryKey: ["status"] });
      if (!next) onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const arrow = (by: number, label: string, icon: React.ReactNode) => (
    <button
      className={`icon-btn absolute top-1/2 z-10 -translate-y-1/2 bg-black/30 ${by < 0 ? "left-0" : "right-0"}`}
      aria-label={label}
      onClick={() => step(by)}
    >
      {icon}
    </button>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={name}
      className="dark fixed inset-0 z-[45] flex bg-black text-[#e9edef]"
    >
      <div className="flex min-w-0 flex-1 flex-col items-center gap-3 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(0.75rem+env(safe-area-inset-top))] short:gap-1 short:pt-2">
        <div className="flex w-full max-w-xl gap-1" aria-hidden>
          {stories.map((s, i) => (
            <span
              key={s.id}
              className={`h-0.5 flex-1 rounded-full ${i <= index ? "bg-white" : "bg-white/30"}`}
            />
          ))}
        </div>
        <div className="flex w-full max-w-xl items-center gap-3">
          <Avatar size="sm" name={story.user.name} src={story.user.avatar} />
          <div className="min-w-0 flex-1">
            <p className="truncate">{name}</p>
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
        {/* as wide as the screen allows: the picture is shown whole within it */}
        <div className="relative -mx-4 flex min-h-0 flex-1 flex-col self-stretch">
          {content.isPending && <p className="m-auto text-muted">Decrypting...</p>}
          {content.isError && (
            <p className="m-auto px-6 text-center text-muted">
              {errorMessage(content.error)}
            </p>
          )}
          {content.data?.file && (
            <>
              <div className="relative flex min-h-0 flex-1 bg-black">
                <StoryMedia
                  key={content.data.file.mediaId}
                  file={content.data.file}
                />
              </div>
              {content.data.text && (
                <p className="max-h-[22dvh] shrink-0 overflow-y-auto whitespace-pre-wrap break-words px-6 pt-2 text-center short:text-sm">
                  {content.data.text}
                </p>
              )}
            </>
          )}
          {content.data && !content.data.file && (
            <div
              className="scroll mx-auto flex w-full max-w-3xl flex-col px-12 py-4 text-center text-white sm:rounded-2xl"
              style={{ background: background(content.data.background) }}
            >
              {/* centred while it fits, scrollable once it does not */}
              <p className="my-auto whitespace-pre-wrap break-words text-3xl short:text-xl">
                {content.data.text}
              </p>
            </div>
          )}
          {index > 0 && arrow(-1, "Previous status", <FaChevronLeft />)}
          {index < stories.length - 1 &&
            arrow(1, "Next status", <FaChevronRight />)}
        </div>
        {own ? (
          <button
            className="btn-ghost flex items-center gap-4 md:hidden"
            onClick={() => setSheet(true)}
          >
            <span className="flex items-center gap-1.5">
              <FaEye aria-hidden /> {story.views.length}
              <span className="sr-only">views</span>
            </span>
            <span className="flex items-center gap-1.5">
              <Heart filled /> {likes}
              <span className="sr-only">likes</span>
            </span>
          </button>
        ) : (
          <Respond key={story.id} story={story} content={content.data} />
        )}
      </div>
      {own && (
        <aside
          aria-label="Views and likes"
          className="hidden w-[300px] shrink-0 flex-col border-l border-line bg-panel md:flex lg:w-[360px]"
        >
          <StoryActivity views={story.views} />
        </aside>
      )}
      {own && sheet && (
        <div
          className="absolute inset-0 z-20 flex items-end bg-black/50 md:hidden"
          onClick={() => setSheet(false)}
        >
          <div
            role="group"
            aria-label="Views and likes"
            className="flex max-h-[75dvh] min-h-[40dvh] w-full flex-col rounded-t-2xl bg-panel pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            <StoryActivity views={story.views} />
            <button className="btn-ghost m-3" onClick={() => setSheet(false)}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
