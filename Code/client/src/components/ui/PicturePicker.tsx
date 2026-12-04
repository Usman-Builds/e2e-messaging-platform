"use client";

import { FaCamera } from "react-icons/fa";
import Avatar from "./Avatar";

/** A large picture with a camera button to replace it. */
export default function PicturePicker({
  name,
  src,
  group,
  busy,
  onPick,
}: {
  name: string;
  src?: string | null;
  group?: boolean;
  busy?: boolean;
  onPick: (file: File) => void;
}) {
  return (
    <div className="relative h-[200px] w-[200px]">
      <Avatar name={name} src={src} size="xl" group={group} />
      <label
        title="Change picture"
        className="absolute bottom-2 right-2 cursor-pointer rounded-full bg-accent p-3.5 text-white shadow transition focus-within:ring-2 focus-within:ring-white hover:brightness-110"
      >
        <input
          type="file"
          accept="image/*"
          aria-label="Change picture"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            // choosing the same file again must count
            e.target.value = "";
            if (file) onPick(file);
          }}
        />
        <FaCamera size={18} aria-hidden />
      </label>
      {busy && (
        <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/60 text-xs text-white">
          Uploading...
        </div>
      )}
    </div>
  );
}
