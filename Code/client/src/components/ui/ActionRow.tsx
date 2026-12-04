import { ReactNode } from "react";

/** A full-width choice in a details panel: an icon and what it does. */
export default function ActionRow({
  icon,
  label,
  onClick,
  danger,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      className={`row !gap-5 !px-6 text-[15px] ${danger ? "text-red-500" : ""}`}
      onClick={onClick}
    >
      <span
        className={`flex w-5 justify-center ${danger ? "" : "text-muted"}`}
        aria-hidden
      >
        {icon}
      </span>
      {label}
    </button>
  );
}
