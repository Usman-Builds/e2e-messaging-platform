import { ReactNode } from "react";

export default function IconButton({
  icon,
  onClick,
}: {
  icon: ReactNode;
  onClick?: () => void;
}) {
  return (
    <button type="button" className="icon-btn" onClick={onClick}>
      {icon}
    </button>
  );
}
