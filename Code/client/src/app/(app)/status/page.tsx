"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FormEvent, useRef, useState } from "react";
import toast from "react-hot-toast";
import Attachment from "@/src/components/chat/ui/Attachment";
import { useSession } from "@/src/components/providers/E2EProvider";
import Avatar from "@/src/components/ui/Avatar";
import Modal from "@/src/components/ui/Modal";
import { errorMessage } from "@/src/endpoints/api";
import { useContacts } from "@/src/hooks/useChats";
import { time } from "@/src/lib/format";
import { typeFor, uploadEncrypted } from "@/src/lib/media";
import { openStory, postStory } from "@/src/lib/stories";
import { StatusService } from "@/src/services/misc.service";
import type { Story } from "@/src/types/api";

function Viewer({ story, onClose }: { story: Story; onClose: () => void }) {
  const { me, keyring } = useSession();
  const client = useQueryClient();
  const contacts = useContacts();
  const content = useQuery({
    queryKey: ["story", story.id],
    queryFn: () => openStory(keyring, story),
    retry: false,
  });
  const own = story.userId === me.id;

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
    <Modal title={own ? "My status" : story.user.name} onClose={onClose}>
      <p className="text-xs text-muted">{time(story.createdAt)}</p>
      {content.isError && <p className="text-muted">Cannot decrypt</p>}
      {content.data?.file && (
        <Attachment
          file={content.data.file}
          type={typeFor(content.data.file.mime)}
        />
      )}
      <p className="whitespace-pre-wrap text-lg">{content.data?.text}</p>
      {own && (
        <>
          <p className="text-sm text-muted">
            Seen by{" "}
            {story.views
              .map((v) => contacts.data?.find((c) => c.id === v.userId)?.name)
              .filter(Boolean)
              .join(", ") || "nobody yet"}
          </p>
          <button className="btn-danger" onClick={remove}>
            Delete
          </button>
        </>
      )}
    </Modal>
  );
}

export default function StatusPage() {
  const { me, keyring } = useSession();
  const client = useQueryClient();
  const contacts = useContacts();
  const stories = useQuery({ queryKey: ["status"], queryFn: StatusService.list });
  const [text, setText] = useState("");
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<Story>();
  const picker = useRef<HTMLInputElement>(null);

  const post = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await postStory(keyring, contacts.data ?? [], {
        text: text.trim() || undefined,
        file: file ? await uploadEncrypted(file, file.name) : undefined,
      });
      setText("");
      setFile(undefined);
      if (picker.current) picker.current.value = "";
      await client.invalidateQueries({ queryKey: ["status"] });
      toast.success("Status posted");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const open = (story: Story) => {
    setViewing(story);
    if (!story.viewed) {
      void StatusService.view(story.id).then(() =>
        client.invalidateQueries({ queryKey: ["status"] }),
      );
    }
  };

  return (
    <main className="flex-1 overflow-y-auto bg-panel">
      <div className="mx-auto flex max-w-2xl flex-col gap-3 p-6">
        <h1 className="text-xl font-semibold">Status</h1>
        <form
          onSubmit={post}
          className="flex flex-col gap-2 rounded-lg border border-line p-3"
        >
          <textarea
            className="field"
            placeholder="Share an update. It disappears after 24 hours."
            maxLength={1000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <input
            ref={picker}
            type="file"
            accept="image/*,video/*"
            className="text-sm"
            onChange={(e) => setFile(e.target.files?.[0])}
          />
          <button
            className="btn self-end"
            disabled={busy || !contacts.data || (!text.trim() && !file)}
          >
            {busy ? "Posting..." : "Post"}
          </button>
        </form>
        {stories.data?.length === 0 && (
          <p className="text-sm text-muted">No status updates right now</p>
        )}
        {stories.data?.map((story) => (
          <button
            key={story.id}
            onClick={() => open(story)}
            className="flex items-center gap-3 rounded-lg border border-line p-3 text-left"
          >
            <span
              className={`rounded-full border-2 p-0.5 ${story.viewed || story.userId === me.id ? "border-line" : "border-accent"}`}
            >
              <Avatar name={story.user.name} src={story.user.avatar} />
            </span>
            <span>
              <span className="block font-medium">
                {story.userId === me.id ? "My status" : story.user.name}
              </span>
              <span className="text-xs text-muted">
                {time(story.createdAt)}
              </span>
            </span>
          </button>
        ))}
      </div>
      {viewing && (
        <Viewer story={viewing} onClose={() => setViewing(undefined)} />
      )}
    </main>
  );
}
