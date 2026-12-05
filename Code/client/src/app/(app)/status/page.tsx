"use client";

import { useQuery } from "@tanstack/react-query";
import { ReactNode, useCallback, useState } from "react";
import { FaCircleNotch, FaEye, FaPlus } from "react-icons/fa";
import StoryComposer from "@/src/components/status/StoryComposer";
import StoryViewer from "@/src/components/status/StoryViewer";
import { useSession } from "@/src/components/providers/E2EProvider";
import Avatar from "@/src/components/ui/Avatar";
import EmptyState from "@/src/components/ui/EmptyState";
import Heart from "@/src/components/ui/Heart";
import Panes from "@/src/components/ui/Panes";
import { Column } from "@/src/components/ui/Panel";
import { time } from "@/src/lib/format";
import { StatusService } from "@/src/services/misc.service";
import type { Story } from "@/src/types/api";

export default function StatusPage() {
  const { me } = useSession();
  const stories = useQuery({
    queryKey: ["status"],
    queryFn: StatusService.list,
  });
  const [composing, setComposing] = useState(false);
  const [viewing, setViewing] = useState<{ userId: number; start: number }>();
  const close = useCallback(() => setViewing(undefined), []);
  const all = stories.data ?? [];
  const mine = all.filter((s) => s.userId === me.id);
  // one row per person, with whoever posted last at the top
  const byPerson = new Map<number, Story[]>();
  for (const story of all) {
    if (story.userId === me.id) continue;
    byPerson.set(story.userId, [...(byPerson.get(story.userId) ?? []), story]);
  }
  const people = [...byPerson.values()].sort((a, b) =>
    b.at(-1)!.createdAt.localeCompare(a.at(-1)!.createdAt),
  );

  const row = (
    story: Story,
    label: string,
    detail: ReactNode,
    fresh: boolean,
    start = story.id,
  ) => (
    <button
      key={story.id}
      onClick={() => setViewing({ userId: story.userId, start })}
      className="row !px-5"
    >
      <span
        className={`rounded-full border-2 p-0.5 ${fresh ? "border-accent" : "border-muted/50"}`}
      >
        <Avatar name={story.user.name} src={story.user.avatar} />
      </span>
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        <span className="flex items-center gap-1.5 text-sm text-muted">
          {detail}
        </span>
      </span>
    </button>
  );

  const own = (story: Story) =>
    row(
      story,
      time(story.createdAt),
      <>
        <FaEye aria-hidden /> {story.views.length}{" "}
        {story.views.length === 1 ? "view" : "views"}
        <Heart filled className="ml-2" />
        {story.views.filter((v) => v.likedAt).length}
        <span className="sr-only">likes</span>
      </>,
      false,
    );

  const section = (title: string, fresh: boolean) => {
    const items = people.filter((list) => list.some((s) => !s.viewed) === fresh);
    return (
      items.length > 0 && (
        <>
          <p className="px-6 py-3 text-sm text-accent">{title}</p>
          {items.map((list) => {
            const latest = list.at(-1)!;
            return row(
              latest,
              latest.user.name,
              `${time(latest.createdAt)}${list.length > 1 ? ` · ${list.length} updates` : ""}`,
              fresh,
              (list.find((s) => !s.viewed) ?? list[0]).id,
            );
          })}
        </>
      )
    );
  };

  const list = (
    <Column
      title="Status"
      actions={
        <button
          className="icon-btn"
          title="New status"
          onClick={() => setComposing(true)}
        >
          <FaPlus size={18} />
        </button>
      }
    >
      <div className="scroll">
        {mine.length === 0 ? (
          <button className="row !px-5" onClick={() => setComposing(true)}>
            <Avatar name={me.name} src={me.avatar} />
            <span>
              <span className="block">Add status</span>
              <span className="text-sm text-muted">
                Disappears after 24 hours
              </span>
            </span>
          </button>
        ) : (
          <>
            <p className="px-6 py-3 text-sm text-accent">My status</p>
            {[...mine].reverse().map(own)}
          </>
        )}
        {section("Recent updates", true)}
        {section("Viewed updates", false)}
      </div>
    </Column>
  );

  return (
    <>
      <Panes side={list}>
        <EmptyState
          icon={<FaCircleNotch size={90} />}
          title="Status"
          text="Share photos, videos and text that disappear after 24 hours. Only your contacts can see them."
        />
      </Panes>
      {composing && <StoryComposer onClose={() => setComposing(false)} />}
      {viewing && (
        <StoryViewer
          key={viewing.userId}
          stories={all.filter((s) => s.userId === viewing.userId)}
          start={viewing.start}
          onClose={close}
        />
      )}
    </>
  );
}
