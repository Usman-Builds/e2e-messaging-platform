import { ReactNode } from "react";
import { FaArrowLeft, FaTimes } from "react-icons/fa";

/** The left column: a title bar over scrolling content. */
export function Column({
  title,
  actions,
  onBack,
  children,
}: {
  title: string;
  actions?: ReactNode;
  onBack?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <header className="flex h-[60px] shrink-0 items-center gap-2 px-4">
        {onBack && (
          <button className="icon-btn -ml-2" onClick={onBack} aria-label="Back">
            <FaArrowLeft />
          </button>
        )}
        <h1 className={`flex-1 font-bold ${onBack ? "text-lg" : "text-[22px]"}`}>
          {title}
        </h1>
        {actions}
      </header>
      {children}
    </div>
  );
}

/** A drawer on the right of a conversation. */
export function SidePanel({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={title}
      // beside the conversation only where that leaves the conversation room
      className="absolute inset-0 z-20 flex flex-col border-l border-line bg-panel min-[1180px]:static min-[1180px]:w-[380px] min-[1180px]:shrink-0"
    >
      <header className="flex h-[60px] shrink-0 items-center gap-3 bg-header px-3">
        <button className="icon-btn" onClick={onClose} aria-label="Close panel">
          <FaTimes />
        </button>
        <h2>{title}</h2>
      </header>
      <div className="scroll flex flex-col gap-3 p-4">{children}</div>
    </aside>
  );
}
