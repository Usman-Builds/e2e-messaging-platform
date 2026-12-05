import { RefObject, useEffect, useRef } from "react";

/** how far a finger has to travel for letting go to count */
const TRIGGER = 56;
const FURTHEST = 80;
const SLOP = 12;

/**
 * Drag a message to the right to reply to it. Only touches count, and only
 * ones that set off sideways: up and down still scrolls. The element needs
 * `touch-action: pan-y`, and gets the distance as `--swipe`, from 0 to 1.
 */
export function useSwipeReply(
  row: RefObject<HTMLElement | null>,
  target: RefObject<HTMLElement | null>,
  /** undefined when this cannot be replied to */
  onReply: (() => void) | undefined,
) {
  const reply = useRef(onReply);
  useEffect(() => {
    reply.current = onReply;
  });
  const enabled = !!onReply;

  useEffect(() => {
    const element = row.current;
    const moved = target.current;
    if (!element || !moved || !enabled) return;
    let from: { x: number; y: number } | undefined;
    let dragging = false;
    let distance = 0;

    const show = (x: number) => {
      distance = x;
      moved.style.transform = x ? `translateX(${x}px)` : "";
      element.style.setProperty("--swipe", String(Math.min(1, x / TRIGGER)));
    };
    const rest = () => {
      from = undefined;
      dragging = false;
      moved.style.transition = "transform 0.18s ease-out";
      show(0);
    };
    const start = (e: TouchEvent) => {
      rest();
      const node = e.target as Element;
      // the seek bar of a voice note is dragged in its own right
      if (e.touches.length !== 1 || node.closest("input")) return;
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const dx = e.touches[0].clientX - from.x;
      const dy = e.touches[0].clientY - from.y;
      if (!dragging) {
        if (Math.abs(dy) > SLOP || dx < -SLOP) from = undefined;
        else if (dx > SLOP && dx > Math.abs(dy) * 1.5) {
          dragging = true;
          moved.style.transition = "none";
        }
        if (!dragging) return;
      }
      if (e.cancelable) e.preventDefault();
      const next = Math.max(0, Math.min(FURTHEST, dx - SLOP));
      if (next >= TRIGGER && distance < TRIGGER) navigator.vibrate?.(10);
      show(next);
    };
    const end = (e: TouchEvent) => {
      if (!dragging) return rest();
      // otherwise lifting the finger would also press what is under it
      if (e.cancelable) e.preventDefault();
      const far = distance >= TRIGGER;
      rest();
      if (far) reply.current?.();
    };

    element.addEventListener("touchstart", start, { passive: true });
    element.addEventListener("touchmove", move, { passive: false });
    element.addEventListener("touchend", end, { passive: false });
    element.addEventListener("touchcancel", rest);
    return () => {
      rest();
      element.removeEventListener("touchstart", start);
      element.removeEventListener("touchmove", move);
      element.removeEventListener("touchend", end);
      element.removeEventListener("touchcancel", rest);
    };
  }, [row, target, enabled]);
}
