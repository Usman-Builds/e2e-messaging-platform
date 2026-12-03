"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { FaDownload, FaFile } from "react-icons/fa";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { downloadDecrypted, saveBlob } from "@/src/lib/media";
import type { Attachment as File, MessageType } from "@/src/types/api";

function useBlobUrl(file: File, variant: "file" | "preview", enabled: boolean) {
  const blob = useQuery({
    queryKey: ["media", file.mediaId, variant],
    queryFn: () => downloadDecrypted(file, variant),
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

  const download = async () => {
    try {
      saveBlob(await downloadDecrypted(file), file.name);
    } catch (err) {
      toast.error(errorMessage(err, "Could not download"));
    }
  };

  if (failed) return <p className="text-sm text-muted">File unavailable</p>;

  return (
    <div className="flex flex-col gap-1">
      {isImage &&
        (url ? (
          // eslint-disable-next-line @next/next/no-img-element -- local blob URL
          <img src={url} alt={file.name} className="max-h-72 rounded-lg" />
        ) : (
          <p className="text-sm text-muted">Decrypting image...</p>
        ))}
      {type === "AUDIO" && url && <audio controls src={url} />}
      {type === "VIDEO" &&
        (url ? (
          <video controls autoPlay src={url} className="max-h-72 rounded-lg" />
        ) : (
          <button className="btn-ghost" onClick={() => setPlay(true)}>
            {play ? "Decrypting..." : "▶ Play video"}
          </button>
        ))}
      <button
        className="flex items-center gap-2 text-left text-xs text-muted"
        onClick={download}
      >
        {type === "FILE" && <FaFile />}
        <span className="max-w-60 truncate">{file.name}</span>
        <span>{Math.max(1, Math.round(file.size / 1024))} KB</span>
        <FaDownload />
      </button>
    </div>
  );
}
