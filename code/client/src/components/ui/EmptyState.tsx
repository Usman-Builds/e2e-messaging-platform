import { ReactNode } from "react";
import { FaLock } from "react-icons/fa";

/** Fills the main area when nothing is open. */
export default function EmptyState({
  icon,
  title,
  text,
}: {
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 border-b-[6px] border-accent bg-header p-8 text-center">
      <div className="text-muted opacity-60">{icon}</div>
      <h2 className="text-3xl font-light">{title}</h2>
      <p className="max-w-md text-sm text-muted">{text}</p>
      <p className="mt-16 flex items-center gap-2 text-sm text-muted">
        <FaLock size={11} /> Your personal messages are end-to-end encrypted
      </p>
    </div>
  );
}
