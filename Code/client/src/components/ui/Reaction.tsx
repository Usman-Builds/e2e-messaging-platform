import {
  FaHandsPraying,
  FaRegFaceLaughSquint,
  FaRegFaceSadTear,
  FaRegFaceSurprise,
} from "react-icons/fa6";
import { LuSmile, LuThumbsUp } from "react-icons/lu";
import Heart from "./Heart";

/**
 * The reactions on offer. Messages carry the character, which older versions of
 * the app understand; only an icon is ever shown for it.
 */
export const REACTIONS = [
  { value: "\u{1F44D}", name: "Like" },
  { value: "❤️", name: "Love" },
  { value: "\u{1F602}", name: "Haha" },
  { value: "\u{1F62E}", name: "Wow" },
  { value: "\u{1F622}", name: "Sad" },
  { value: "\u{1F64F}", name: "Thanks" },
];

export const reactionName = (value: string) =>
  REACTIONS.find((r) => r.value === value)?.name ?? "Reaction";

const icons = {
  Like: { Icon: LuThumbsUp, color: "text-[#3b82f6]" },
  Haha: { Icon: FaRegFaceLaughSquint, color: "text-[#f59e0b]" },
  Wow: { Icon: FaRegFaceSurprise, color: "text-[#f59e0b]" },
  Sad: { Icon: FaRegFaceSadTear, color: "text-[#38bdf8]" },
  Thanks: { Icon: FaHandsPraying, color: "text-[#a78bfa]" },
  Reaction: { Icon: LuSmile, color: "text-muted" },
};

export default function ReactionIcon({
  value,
  size = "1em",
}: {
  value: string;
  size?: number | string;
}) {
  const name = reactionName(value);
  if (name === "Love") return <Heart filled size={size} />;
  const { Icon, color } = icons[name as keyof typeof icons];
  return <Icon size={size} className={color} aria-hidden />;
}
