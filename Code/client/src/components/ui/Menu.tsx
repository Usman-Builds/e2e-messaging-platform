"use client";

import { ReactNode, useEffect, useRef, useState } from "react";

export function MenuItem({
  icon,
  label,
  onClick,
  danger,
}: {
  icon?: ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      className={`row text-sm ${danger ? "text-red-500" : ""}`}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

/** A dropdown that closes after any click inside or outside it. */
export default function Menu({
  icon,
  label,
  children,
  up,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
  up?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const outside = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className="icon-btn"
        title={label}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {icon}
      </button>
      {open && (
        <div
          className={`absolute right-0 z-30 w-56 overflow-hidden rounded-lg border border-line bg-panel text-fg shadow-lg ${up ? "bottom-10" : "top-10"}`}
          onClick={() => setOpen(false)}
        >
          {children}
        </div>
      )}
    </div>
  );
}
