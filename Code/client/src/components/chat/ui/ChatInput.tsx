"use client";

import { ChangeEvent, FormEvent, useRef, useState } from "react";
import {
  FaClock,
  FaFileAlt,
  FaImages,
  FaMicrophone,
  FaPaperPlane,
  FaPlus,
  FaTimes,
  FaTrash,
} from "react-icons/fa";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { preview } from "@/src/lib/format";
import { typeFor, uploadEncrypted } from "@/src/lib/media";
import type { Chat, Content, Message, MessageType } from "@/src/types/api";
import Menu, { MenuItem } from "../../ui/Menu";
import Modal from "../../ui/Modal";
import { useSession } from "../../providers/E2EProvider";
import { useRealtime } from "../../providers/RealtimeProvider";
import EmojiPicker from "./EmojiPicker";

function ReplyBar({
  message,
  onCancel,
}: {
  message: Message;
  onCancel: () => void;
}) {
  return (
    <div className="flex items-center gap-2 bg-header px-4 pt-2 text-sm">
      <div className="min-w-0 flex-1 rounded-lg border-l-4 border-accent bg-input px-3 py-2">
        <p className="text-xs text-accent">Replying to</p>
        <p className="truncate">{preview(message.type, message.content)}</p>
      </div>
      <button className="icon-btn" onClick={onCancel} aria-label="Cancel reply">
        <FaTimes />
      </button>
    </div>
  );
}

export default function ChatInput({
  chat,
  replyTo,
  onSent,
}: {
  chat: Chat;
  replyTo?: Message;
  onSent: () => void;
}) {
  const { messenger } = useSession();
  const { sendTyping } = useRealtime();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [recorder, setRecorder] = useState<MediaRecorder>();
  const [scheduling, setScheduling] = useState(false);
  const [when, setWhen] = useState("");
  const typedAt = useRef(0);
  const media = useRef<HTMLInputElement>(null);
  const documents = useRef<HTMLInputElement>(null);
  const discard = useRef(false);

  /** The message appears at once; a failure leaves it marked for a retry. */
  const deliver = async (
    content: Content,
    type: MessageType,
    scheduledFor?: string,
  ) => {
    const replying = replyTo?.id;
    onSent();
    await messenger.send(chat.id, {
      type,
      content,
      replyTo: replying,
      scheduledFor,
    });
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      toast.error(errorMessage(err, "Could not send"));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    const body = text.trim();
    setText("");
    sendTyping(chat.id, false);
    void run(() => deliver({ text: body }, "TEXT"));
  };

  const schedule = () => {
    const date = new Date(when);
    if (!(date.getTime() > Date.now())) {
      return toast.error("Pick a time in the future");
    }
    setScheduling(false);
    void run(async () => {
      await deliver({ text: text.trim() }, "TEXT", date.toISOString());
      setText("");
      toast.success("Scheduled. It is sent while Privy is open.");
    });
  };

  const sendFile = (file: Blob, name: string, type?: MessageType) =>
    run(async () => {
      const attachment = await uploadEncrypted(file, name);
      const caption = text.trim() || undefined;
      setText("");
      await deliver(
        { text: caption, files: [attachment] },
        type ?? typeFor(attachment.mime),
      );
    });

  const pickFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    for (const file of files) await sendFile(file, file.name);
  };

  const record = async () => {
    if (recorder) return recorder.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const next = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      next.ondataavailable = (e) => chunks.push(e.data);
      discard.current = false;
      next.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecorder(undefined);
        if (discard.current) return;
        const blob = new Blob(chunks, { type: next.mimeType });
        void sendFile(blob, "voice-note.webm", "AUDIO");
      };
      next.start();
      setRecorder(next);
    } catch {
      toast.error("Microphone is not available");
    }
  };

  const type = (value: string) => {
    setText(value);
    if (Date.now() - typedAt.current > 2000) {
      typedAt.current = Date.now();
      sendTyping(chat.id, true);
    }
  };

  return (
    <>
      {replyTo && <ReplyBar message={replyTo} onCancel={onSent} />}
      <form
        onSubmit={submit}
        className="flex shrink-0 items-end gap-1 bg-header px-2 pb-[calc(0.625rem+env(safe-area-inset-bottom))] pt-2.5 md:px-4"
      >
        <input
          ref={media}
          type="file"
          accept="image/*,video/*"
          multiple
          hidden
          onChange={pickFiles}
        />
        <input ref={documents} type="file" multiple hidden onChange={pickFiles} />
        {recorder ? (
          <>
            <p className="flex h-10 flex-1 items-center justify-end gap-2 pr-3 text-sm text-muted">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
              Recording voice message...
            </p>
            <button
              type="button"
              className="icon-btn"
              title="Discard recording"
              onClick={() => {
                discard.current = true;
                recorder.stop();
              }}
            >
              <FaTrash />
            </button>
            <button
              type="button"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-white"
              title="Stop and send"
              onClick={record}
            >
              <FaPaperPlane />
            </button>
          </>
        ) : (
          <>
            <EmojiPicker onPick={(emoji) => setText((t) => t + emoji)} />
            <Menu up alignLeft label="Attach" icon={<FaPlus size={20} />}>
              <MenuItem
                icon={<FaImages className="text-[#007bfc]" />}
                label="Photos & videos"
                onClick={() => media.current?.click()}
              />
              <MenuItem
                icon={<FaFileAlt className="text-[#7f66ff]" />}
                label="Document"
                onClick={() => documents.current?.click()}
              />
            </Menu>
            <textarea
              rows={1}
              className="mx-1 max-h-32 min-h-10 min-w-0 flex-1 resize-none rounded-lg bg-input px-3 py-2.5 text-[15px] leading-5 outline-none placeholder:text-muted [field-sizing:content]"
              placeholder="Type a message"
              maxLength={8000}
              value={text}
              onChange={(e) => type(e.target.value)}
              onKeyDown={(e) => {
                // an on-screen keyboard has no Shift+Enter, and has the button
                if (e.key !== "Enter" || e.shiftKey) return;
                if (!window.matchMedia("(pointer: coarse)").matches) submit(e);
              }}
            />
            {text.trim() ? (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  title="Schedule"
                  disabled={busy}
                  onClick={() => setScheduling(true)}
                >
                  <FaClock size={18} />
                </button>
                <button
                  className="icon-btn"
                  title="Send"
                  disabled={busy}
                  // keeps the keyboard up for the next message
                  onMouseDown={(e) => e.preventDefault()}
                >
                  <FaPaperPlane size={20} />
                </button>
              </>
            ) : (
              <button
                type="button"
                className="icon-btn"
                title="Record voice message"
                disabled={busy}
                onClick={record}
              >
                <FaMicrophone size={20} />
              </button>
            )}
          </>
        )}
      </form>
      {scheduling && (
        <Modal title="Schedule message" onClose={() => setScheduling(false)}>
          <input
            type="datetime-local"
            className="field"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
          />
          <button className="btn" disabled={!when} onClick={schedule}>
            Schedule
          </button>
        </Modal>
      )}
    </>
  );
}
