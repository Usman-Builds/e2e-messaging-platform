"use client";

import {
  ReactNode,
  RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useLongPress } from "@/src/hooks/useLongPress";

/** Phones, either way up, have no room for a dropdown beside its button. */
const SMALL_SCREEN = "(max-width: 767px), (max-height: 500px)";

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

/**
 * A dropdown that closes after any click inside or outside it. On a small screen
 * it is a sheet along the bottom instead.
 */
export default function Menu({
  icon,
  label,
  children,
  up,
  alignLeft,
  holdRef,
  className = "icon-btn",
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
  /** open above the button */
  up?: boolean;
  /** grow rightwards from the button */
  alignLeft?: boolean;
  /** on a touch screen, pressing and holding this also opens the menu */
  holdRef?: RefObject<HTMLElement | null>;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // only ever read after a tap, so there is a window to ask
  const sheet = open && window.matchMedia(SMALL_SCREEN).matches;

  useLongPress(holdRef, () => setOpen(true), list);

  // one that would run off the window opens the other way, or is nudged back
  useLayoutEffect(() => {
    const element = list.current;
    if (!open || sheet || !element) return;
    const box = element.getBoundingClientRect();
    const anchor = ref.current!.getBoundingClientRect();
    if (!up && box.bottom > window.innerHeight) {
      if (anchor.top >= box.height) {
        element.style.top = "auto";
        element.style.bottom = "100%";
      } else {
        // no room either way: stay put and scroll
        element.style.maxHeight = `${window.innerHeight - box.top - 8}px`;
        element.style.overflowY = "auto";
      }
    }
    const over = box.right - (window.innerWidth - 8);
    if (over > 0) element.style.transform = `translateX(${-over}px)`;
    else if (box.left < 8) {
      element.style.transform = `translateX(${8 - box.left}px)`;
    }
  }, [open, sheet, up]);

  useEffect(() => {
    if (!open) return;
    // the sheet's backdrop closes it on click, so that the tap goes nowhere else
    const outside = (e: MouseEvent) => {
      if (!sheet && !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, sheet]);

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
      {open && !sheet && (
        <div
          ref={list}
          className={`absolute z-40 w-56 overflow-hidden rounded-lg bg-panel py-1 text-fg shadow-[0_2px_16px_rgba(0,0,0,0.35)] dark:bg-header ${up ? "bottom-full mb-1" : "top-full mt-1"} ${alignLeft ? "left-0" : "right-0"}`}
          onClick={() => setOpen(false)}
        >
          {children}
        </div>
      )}
      {sheet &&
        createPortal(
          <div
            data-overlay
            className="fixed inset-0 z-[55] flex items-end justify-center bg-black/50"
            onClick={() => setOpen(false)}
          >
            <div
              ref={list}
              role="group"
              aria-label={label}
              className="max-h-[80dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-2xl bg-panel pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2 text-fg shadow-[0_-2px_16px_rgba(0,0,0,0.35)] dark:bg-header [&_.row]:!py-3.5 [&_.row]:!text-base"
            >
              {children}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
