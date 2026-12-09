"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { FaFile, FaPlay } from "react-icons/fa";
import { downloadDecrypted } from "@/src/lib/media";
import type { Attachment as File, MessageType } from "@/src/types/api";
import { useSession } from "../../providers/E2EProvider";
import AudioPlayer from "./AudioPlayer";

function useBlobUrl(file: File, variant: "file" | "preview", enabled: boolean) {
  const { me } = useSession();
  const blob = useQuery({
    queryKey: ["media", file.mediaId, variant],
    queryFn: () => downloadDecrypted(me.id, file, variant),
    enabled,
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob.data) return;
    const created = URL.createObjectURL(blob.data);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- object URLs must be created and revoked together
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [blob.data]);
  return { url, failed: blob.isError };
}

/** Decrypts and previews an encrypted attachment. */
export default function Attachment({
  file,
  type,
}: {
  file: File;
  type: MessageType;
}) {
  const isImage = type === "IMAGE";
  const [play, setPlay] = useState(false);
  const playable = type === "VIDEO" || type === "AUDIO";
  const { url, failed } = useBlobUrl(
    file,
    isImage && file.previewIv ? "preview" : "file",
    isImage || (playable && (play || type === "AUDIO")),
  );

  if (failed) return <p className="text-sm text-muted">File unavailable</p>;

  // a recording made here needs no file name or download under it
  const voiceNote = type === "AUDIO" && file.name.startsWith("voice-note.");

  return (
    <div className="flex flex-col gap-1">
      {isImage &&
        (url ? (
          // eslint-disable-next-line @next/next/no-img-element -- local blob URL
          <img src={url} alt={file.name} className="max-h-72 max-w-full rounded-lg" />
        ) : (
          <Placeholder className="h-48 w-60 max-w-full" label="Picture" />
        ))}
      {type === "AUDIO" &&
        (url ? (
          <AudioPlayer src={url} />
        ) : (
          <Placeholder className="h-10 w-56 max-w-full" label="Audio" />
        ))}
      {type === "VIDEO" &&
        (url ? (
          <video
            controls
            autoPlay
            playsInline
            src={url}
            className="max-h-72 max-w-full rounded-lg"
          />
        ) : (
          <button className="btn-ghost" onClick={() => setPlay(true)}>
            {play ? (
              <span className="flex items-center justify-center gap-2" role="status">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                <span className="sr-only">Loading video</span>
              </span>
            ) : (
              <span className="flex items-center justify-center gap-2">
                <FaPlay size={11} aria-hidden /> Play video
              </span>
            )}
          </button>
        ))}
      {!voiceNote && (type === "FILE" || type === "AUDIO") && (
        <div
          className={`flex items-center gap-2 text-left text-xs text-muted ${type === "FILE" ? "min-w-[min(15rem,100%)] rounded-md bg-black/5 px-3 py-3 dark:bg-black/20" : "px-1"}`}
        >
          {type === "FILE" && <FaFile size={22} aria-hidden />}
          <span className="max-w-48 flex-1 truncate">{file.name}</span>
          <span className="shrink-0">
            {Math.max(1, Math.round(file.size / 1024))} KB
          </span>
        </div>
      )}
    </div>
  );
}

/** What stands in for a picture or recording while it is being opened. */
function Placeholder({ className, label }: { className: string; label: string }) {
  return (
    <div
      role="status"
      aria-label={`${label} loading`}
      className={`animate-pulse rounded-lg bg-black/10 dark:bg-white/10 ${className}`}
    />
  );
}
