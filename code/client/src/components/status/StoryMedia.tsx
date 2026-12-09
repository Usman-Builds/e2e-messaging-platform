"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { downloadDecrypted, typeFor } from "@/src/lib/media";
import type { Attachment } from "@/src/types/api";
import { useSession } from "../providers/E2EProvider";

/**
 * A status's picture or video, from the full file rather than its thumbnail,
 * filling the space with all of it visible and black bars where it falls short.
 */
export default function StoryMedia({ file }: { file: Attachment }) {
  const { me } = useSession();
  const blob = useQuery({
    queryKey: ["media", file.mediaId, "file"],
    queryFn: () => downloadDecrypted(me.id, file),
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

  if (blob.isError) {
    return <p className="m-auto text-muted">File unavailable</p>;
  }
  if (!url) {
    return (
      <div role="status" aria-label="Loading" className="m-auto">
        <span className="block h-8 w-8 animate-spin rounded-full border-2 border-white/30 border-t-white" />
      </div>
    );
  }
  const fit = "absolute inset-0 h-full w-full object-contain";
  return typeFor(file.mime) === "VIDEO" ? (
    <video controls autoPlay playsInline src={url} className={fit} />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element -- local blob URL
    <img src={url} alt="Status picture" className={fit} />
  );
}
