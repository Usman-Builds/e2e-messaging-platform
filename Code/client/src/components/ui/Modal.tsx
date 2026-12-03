"use client";

import { ReactNode, useEffect } from "react";
import { FaTimes } from "react-icons/fa";

export default function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-panel text-fg shadow-2xl"
      >
        <div className="flex items-center gap-3 px-3 py-3">
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <FaTimes />
          </button>
          <h2 className="text-lg">{title}</h2>
        </div>
        <div className="flex flex-col gap-3 overflow-y-auto px-5 pb-5">
          {children}
        </div>
      </div>
    </div>
  );
}
