import { RefObject, useEffect, useRef } from "react";

const HOLD_MS = 450;
const SLOP = 10;

/**
 * Press and hold, the way a touch screen opens a context menu: there is no
 * pointer to hover with. Does nothing for a mouse.
 */
export function useLongPress(
  target: RefObject<HTMLElement | null> | undefined,
  onHold: () => void,
  /** presses inside this are ignored */
  except?: RefObject<HTMLElement | null>,
) {
  const hold = useRef(onHold);
  useEffect(() => {
    hold.current = onHold;
  });

  useEffect(() => {
    const element = target?.current;
    if (!element || !window.matchMedia("(hover: none)").matches) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let held = false;
    let from = { x: 0, y: 0 };

    const cancel = () => clearTimeout(timer);
    const fire = () => {
      cancel();
      if (held) return;
      held = true;
      navigator.vibrate?.(10);
      hold.current();
    };
    const start = (e: TouchEvent) => {
      cancel();
      held = false;
      const node = e.target as Element;
      if (e.touches.length !== 1 || node.closest("input")) return;
      if (except?.current?.contains(node)) return;
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      timer = setTimeout(fire, HOLD_MS);
    };
    const move = (e: TouchEvent) => {
      const { clientX, clientY } = e.touches[0];
      if (Math.hypot(clientX - from.x, clientY - from.y) > SLOP) cancel();
    };
    const end = (e: TouchEvent) => {
      cancel();
      // otherwise lifting the finger would also follow the link or press play
      if (held && e.cancelable) e.preventDefault();
    };
    // some browsers announce a long press themselves, and would show their menu
    const context = (e: Event) => {
      e.preventDefault();
      fire();
    };

    element.addEventListener("touchstart", start, { passive: true });
    element.addEventListener("touchmove", move, { passive: true });
    element.addEventListener("touchend", end, { passive: false });
    element.addEventListener("touchcancel", cancel);
    element.addEventListener("contextmenu", context);
    return () => {
      cancel();
      element.removeEventListener("touchstart", start);
      element.removeEventListener("touchmove", move);
      element.removeEventListener("touchend", end);
      element.removeEventListener("touchcancel", cancel);
      element.removeEventListener("contextmenu", context);
    };
  }, [target, except]);
}
