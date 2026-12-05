"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ChangeEvent, useEffect, useState } from "react";
import { LuImage, LuSend, LuTrash2, LuX } from "react-icons/lu";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useContacts } from "@/src/hooks/useChats";
import { MAX_FILE_BYTES, uploadEncrypted } from "@/src/lib/media";
import { sealStory } from "@/src/lib/messaging/stories";
import { type Edits, isEdited, loadImage, render, untouched } from "@/src/lib/photo";
import { StatusService } from "@/src/services/misc.service";
import { useSession } from "../providers/E2EProvider";
import { ask } from "../ui/Confirm";
import { BACKGROUNDS } from "./colors";
import PhotoEditor from "./PhotoEditor";

type Media =
  | { kind: "photo"; file: File; image: HTMLImageElement }
  | { kind: "video"; file: File; url: string };

/**
 * Full-screen editor for a new status: words on a colour, a picture that can be
 * written and drawn on, or a video.
 */
export default function StoryComposer({ onClose }: { onClose: () => void }) {
  const { me, messenger } = useSession();
  const client = useQueryClient();
  const contacts = useContacts();
  const [text, setText] = useState("");
  const [color, setColor] = useState(BACKGROUNDS[0]);
  const [media, setMedia] = useState<Media>();
  const [edits, setEdits] = useState<Edits>(untouched);
  const [busy, setBusy] = useState(false);

  const video = media?.kind === "video" ? media.url : undefined;
  useEffect(() => () => void (video && URL.revokeObjectURL(video)), [video]);

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const next: Media = file.type.startsWith("video/")
        ? { kind: "video", file, url: URL.createObjectURL(file) }
        : { kind: "photo", file, image: await loadImage(file) };
      setEdits(untouched);
      setMedia(next);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const close = async () => {
    const begun = !!text.trim() || !!media;
    const question = { title: "Discard this status?", action: "Discard", danger: true };
    if (!busy && (!begun || (await ask(question)))) onClose();
  };

  /** What is uploaded for the chosen picture or video. */
  const attachment = async () => {
    if (!media) return undefined;
    if (media.kind === "video") {
      return uploadEncrypted(media.file, media.file.name);
    }
    // redrawing would stop an animation, so an untouched one goes as it is
    if (media.file.type === "image/gif" && !isEdited(edits)) {
      return uploadEncrypted(media.file, media.file.name);
    }
    // redrawn even when untouched, which leaves behind where it was taken
    const picture = await render(media.image, edits, MAX_FILE_BYTES);
    return uploadEncrypted(
      new File([picture], "status.jpg", { type: "image/jpeg" }),
      "status.jpg",
    );
  };

  const post = async () => {
    setBusy(true);
    try {
      const file = await attachment();
      await StatusService.create(
        await sealStory(
          messenger.device.account,
          me.id,
          messenger.trust,
          contacts.data ?? [],
          {
            text: text.trim() || undefined,
            file,
            background: file ? undefined : color,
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

  const picker = (label: string) => (
    <label className="flex h-11 cursor-pointer items-center gap-2 rounded-full bg-white/10 px-4 text-sm focus-within:ring-2 focus-within:ring-accent hover:bg-white/20">
      <LuImage size={18} aria-hidden /> {label}
      <input
        type="file"
        accept="image/*,video/*"
        className="sr-only"
        onChange={choose}
      />
    </label>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New status"
      className="dark fixed inset-0 z-[45] flex flex-col items-center gap-2 bg-black px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-[calc(0.5rem+env(safe-area-inset-top))] text-[#e9edef] short:gap-1 short:pb-1"
    >
      <div className="flex w-full max-w-3xl items-center gap-2">
        <button className="icon-btn" aria-label="Close" onClick={close}>
          <LuX size={22} />
        </button>
        <h2 className="flex-1">New status</h2>
        {media && (
          <>
            {picker("Replace")}
            <button
              className="icon-btn"
              aria-label="Remove attachment"
              title="Remove attachment"
              onClick={() => setMedia(undefined)}
            >
              <LuTrash2 size={19} />
            </button>
          </>
        )}
      </div>

      {media?.kind === "photo" && (
        <div className="flex min-h-0 w-full max-w-3xl flex-1">
          <PhotoEditor
            key={media.image.src}
            image={media.image}
            edits={edits}
            onChange={setEdits}
          />
        </div>
      )}
      {media?.kind === "video" && (
        <div className="relative min-h-0 w-full max-w-3xl flex-1">
          <video
            controls
            playsInline
            src={media.url}
            className="absolute inset-0 h-full w-full bg-black object-contain"
          />
        </div>
      )}

      {!media && (
        <div className="flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-2">
          <div
            className="flex min-h-0 flex-1 items-center justify-center rounded-2xl p-4"
            style={{ background: color }}
          >
            <textarea
              autoFocus
              rows={1}
              className="max-h-full w-full resize-none bg-transparent text-center text-2xl text-white outline-none [field-sizing:content] placeholder:text-white/60 short:text-lg"
              placeholder="Share an update. It disappears after 24 hours."
              aria-label="Status text"
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {BACKGROUNDS.map((option) => (
              <button
                key={option}
                type="button"
                aria-label={`Background ${option}`}
                aria-pressed={color === option}
                className="h-8 w-8 rounded-full border-2 border-white/30 aria-pressed:scale-110 aria-pressed:border-white"
                style={{ background: option }}
                onClick={() => setColor(option)}
              />
            ))}
            {picker("Photo or video")}
          </div>
        </div>
      )}

      <div className="flex w-full max-w-3xl items-end gap-2">
        {media ? (
          <textarea
            rows={1}
            className="max-h-24 min-w-0 flex-1 resize-none rounded-3xl bg-white/10 px-4 py-2.5 text-sm outline-none [field-sizing:content] focus:ring-2 focus:ring-accent"
            placeholder="Add a caption"
            aria-label="Caption"
            maxLength={1000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        ) : (
          <span className="flex-1" />
        )}
        <button
          className="btn flex shrink-0 items-center gap-2"
          disabled={busy || !contacts.data || (!text.trim() && !media)}
          onClick={post}
        >
          <LuSend size={16} aria-hidden /> {busy ? "Posting..." : "Post"}
        </button>
      </div>
    </div>
  );
}
