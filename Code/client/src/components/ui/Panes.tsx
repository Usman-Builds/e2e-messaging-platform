import { ReactNode } from "react";

/**
 * List on the left, content on the right. On narrow screens only one shows:
 * the content when `open`, otherwise the list.
 */
export default function Panes({
  side,
  open,
  children,
}: {
  side: ReactNode;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 overflow-hidden">
      <aside
        className={`relative h-full w-full shrink-0 overflow-hidden border-r border-line md:block md:w-[340px] lg:w-[400px] ${open ? "hidden" : ""}`}
      >
        {side}
      </aside>
      <main
        className={`min-w-0 flex-1 flex-col md:flex ${open ? "flex" : "hidden"}`}
      >
        {children}
      </main>
    </div>
  );
}
