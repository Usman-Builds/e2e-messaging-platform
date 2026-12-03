"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ChangeEvent, FormEvent, useRef, useState } from "react";
import {
  FaClock,
  FaMicrophone,
  FaPaperclip,
  FaPaperPlane,
  FaStop,
  FaTimes,
} from "react-icons/fa";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useContent } from "@/src/hooks/useChats";
import { preview } from "@/src/lib/format";
import { typeFor, uploadEncrypted } from "@/src/lib/media";
import { ChatsService } from "@/src/services/chats.service";
import type { Chat, Content, Message, MessageType } from "@/src/types/api";
import Modal from "../../ui/Modal";
import { useSession } from "../../providers/E2EProvider";
import { useRealtime } from "../../providers/RealtimeProvider";

function ReplyBar({
  chat,
  message,
  onCancel,
}: {
  chat: Chat;
  message: Message;
  onCancel: () => void;
}) {
  const content = useContent(chat.id, message);
  return (
    <div className="flex items-center gap-2 border-t border-line bg-panel px-4 py-2 text-sm">
      <div className="min-w-0 flex-1 border-l-4 border-accent pl-2">
        <p className="text-xs text-muted">Replying to</p>
        <p className="truncate">{preview(message.type, content.data)}</p>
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
  const { keyring } = useSession();
  const { sendTyping } = useRealtime();
  const client = useQueryClient();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [recorder, setRecorder] = useState<MediaRecorder>();
  const [scheduling, setScheduling] = useState(false);
  const [when, setWhen] = useState("");
  const typedAt = useRef(0);
  const picker = useRef<HTMLInputElement>(null);

  const deliver = async (
    content: Content,
    type: MessageType,
    scheduledFor?: string,
  ) => {
    const mediaIds = content.files?.map((f) => f.mediaId);
    const attempt = async () => {
      const body = {
        ...(await keyring.seal(chat.id, content)),
        type,
        mediaIds,
        replyToId: replyTo?.id,
      };
      if (scheduledFor) {
        await ChatsService.schedule(chat.id, body, scheduledFor);
      } else {
        await ChatsService.send(chat.id, body);
      }
    };
    try {
      await attempt();
    } catch (err) {
      // the key changed under us: seal again with the new one
      const status = (err as { response?: { status?: number } }).response
        ?.status;
      if (status !== 409) throw err;
      await attempt();
    }
    void client.invalidateQueries({ queryKey: ["messages", chat.id] });
    void client.invalidateQueries({ queryKey: ["chats"] });
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      onSent();
    } catch (err) {
      toast.error(errorMessage(err, "Could not send"));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    void run(async () => {
      await deliver({ text: text.trim() }, "TEXT");
      setText("");
      sendTyping(chat.id, false);
    });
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
      toast.success("Message scheduled");
    });
  };

  const sendFile = (file: Blob, name: string, type?: MessageType) =>
    run(async () => {
      const attachment = await uploadEncrypted(file, name);
      await deliver(
        { text: text.trim() || undefined, files: [attachment] },
        type ?? typeFor(attachment.mime),
      );
      setText("");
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
      next.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecorder(undefined);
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
      {replyTo && <ReplyBar chat={chat} message={replyTo} onCancel={onSent} />}
      <form
        onSubmit={submit}
        className="flex items-end gap-2 border-t border-line bg-panel px-4 py-3"
      >
        <input ref={picker} type="file" multiple hidden onChange={pickFiles} />
        <button
          type="button"
          className="icon-btn"
          title="Attach files"
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          <FaPaperclip />
        </button>
        <textarea
          rows={1}
          className="field max-h-32 resize-none"
          placeholder={recorder ? "Recording..." : "Type a message"}
          maxLength={8000}
          value={text}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) submit(e);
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
              <FaClock />
            </button>
            <button className="icon-btn text-accent" title="Send" disabled={busy}>
              <FaPaperPlane />
            </button>
          </>
        ) : (
          <button
            type="button"
            className={`icon-btn ${recorder ? "text-red-500" : "text-accent"}`}
            title={recorder ? "Stop and send" : "Record voice message"}
            disabled={busy}
            onClick={record}
          >
            {recorder ? <FaStop /> : <FaMicrophone />}
          </button>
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
