import { FaHeart } from "react-icons/fa";
import { time } from "@/src/lib/format";
import type { StoryView } from "@/src/types/api";
import Avatar from "../ui/Avatar";

/** Those who liked it first, then the most recent. */
const order = (a: StoryView, b: StoryView) =>
  Number(!!b.likedAt) - Number(!!a.likedAt) ||
  b.viewedAt.localeCompare(a.viewedAt);

/** Who has seen and liked one of your own statuses. */
export default function StoryActivity({ views }: { views: StoryView[] }) {
  const likes = views.filter((v) => v.likedAt).length;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="flex items-center gap-3 border-b border-line px-5 py-3 text-sm">
        <span className="flex-1 font-medium">Seen by {views.length}</span>
        <span className="flex items-center gap-1.5 text-muted">
          <FaHeart className="text-red-500" aria-hidden />
          {likes} {likes === 1 ? "like" : "likes"}
        </span>
      </p>
      <ul className="scroll">
        {[...views].sort(order).map((view) => (
          <li key={view.userId} className="flex items-center gap-3 px-5 py-2.5">
            <Avatar size="sm" name={view.user.name} src={view.user.avatar} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{view.user.name}</span>
              <span className="block text-xs text-muted">
                {time(view.likedAt ?? view.viewedAt)}
              </span>
            </span>
            {view.likedAt && (
              <FaHeart className="shrink-0 text-red-500" title="Liked" />
            )}
          </li>
        ))}
        <li className="px-5 py-3 text-xs text-muted">
          {views.length ? "" : "No views yet. "}People with read receipts off
          appear only if they like it.
        </li>
      </ul>
    </div>
  );
}
