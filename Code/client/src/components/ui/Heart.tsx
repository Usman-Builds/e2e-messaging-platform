import { LuHeart } from "react-icons/lu";

/** The app's one heart: a drawn outline, filled in once liked. */
export default function Heart({
  filled,
  size = "1em",
  className = "",
  title,
}: {
  filled?: boolean;
  size?: number | string;
  className?: string;
  title?: string;
}) {
  return (
    <LuHeart
      size={size}
      title={title}
      aria-hidden={title ? undefined : true}
      className={`${filled ? "fill-current text-[#ff3b5c]" : ""} ${className}`}
    />
  );
}
