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
      type="button"
      className={`row !py-2.5 text-sm ${danger ? "text-red-500" : ""}`}
      onClick={onClick}
    >
      {icon && <span className="text-muted">{icon}</span>}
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
  alignLeft,
  className = "icon-btn",
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
  /** open above the button */
  up?: boolean;
  /** grow rightwards from the button */
  alignLeft?: boolean;
  className?: string;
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
        className={`${className} ${open ? "!opacity-100" : ""}`}
        title={label}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {icon}
      </button>
      {open && (
        <div
          className={`absolute z-40 w-56 overflow-hidden rounded-lg bg-panel py-1 text-fg shadow-[0_2px_16px_rgba(0,0,0,0.35)] dark:bg-header ${up ? "bottom-full mb-1" : "top-full mt-1"} ${alignLeft ? "left-0" : "right-0"}`}
          onClick={() => setOpen(false)}
        >
          {children}
        </div>
      )}
    </div>
  );
}
