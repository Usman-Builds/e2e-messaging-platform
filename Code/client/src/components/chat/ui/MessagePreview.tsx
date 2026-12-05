import { LuBan, LuFile, LuImage, LuMic, LuVideo } from "react-icons/lu";
import { preview } from "@/src/lib/format";
import type { Content, MessageType } from "@/src/types/api";

const icons: Partial<Record<MessageType, typeof LuFile>> = {
  IMAGE: LuImage,
  VIDEO: LuVideo,
  FILE: LuFile,
  AUDIO: LuMic,
};

const icon = "mr-1 inline-block shrink-0 align-[-0.15em]";

/** A message in one line: what kind it is, then what it says. */
export default function MessagePreview({
  type,
  content,
}: {
  type: MessageType;
  content?: Content;
}) {
  const Icon = icons[type];
  return (
    <>
      {Icon && <Icon className={icon} aria-hidden />}
      {preview(type, content)}
    </>
  );
}

export function DeletedPreview() {
  return (
    <>
      <LuBan className={icon} aria-hidden />
      This message was deleted
    </>
  );
}
