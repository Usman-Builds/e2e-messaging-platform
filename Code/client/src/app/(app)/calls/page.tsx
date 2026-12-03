"use client";

import { useQuery } from "@tanstack/react-query";
import { FaArrowDown, FaArrowUp, FaPhone, FaVideo } from "react-icons/fa";
import toast from "react-hot-toast";
import { useCalls } from "@/src/components/providers/CallProvider";
import Avatar from "@/src/components/ui/Avatar";
import EmptyState from "@/src/components/ui/EmptyState";
import Panes from "@/src/components/ui/Panes";
import { Column } from "@/src/components/ui/Panel";
import { errorMessage } from "@/src/endpoints/api";
import { time } from "@/src/lib/format";
import { ChatsService } from "@/src/services/chats.service";
import { CallsService } from "@/src/services/misc.service";
import type { CallRecord } from "@/src/types/api";

export default function CallsPage() {
  const { start } = useCalls();
  const calls = useQuery({ queryKey: ["calls"], queryFn: CallsService.history });

  const again = async (call: CallRecord) => {
    try {
      const chat = await ChatsService.get(call.conversationId);
      start(chat, call.type === "VIDEO" ? "video" : "voice");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const list = (
    <Column title="Calls">
      <div className="scroll">
        <p className="px-6 py-3 text-sm text-accent">Recent</p>
        {calls.data?.length === 0 && (
          <p className="px-6 text-sm text-muted">
            No calls yet. Start one from a chat.
          </p>
        )}
        {calls.data?.map((call) => {
          const missed = call.status === "MISSED" || call.status === "REJECTED";
          return (
            <div
              key={call.id}
              className="mx-2 flex items-center gap-3 rounded-xl px-3 py-3 hover:bg-hover"
            >
              <Avatar name={call.peer?.name ?? "?"} src={call.peer?.avatar} />
              <div className="min-w-0 flex-1">
                <p className={`truncate ${missed ? "text-red-500" : ""}`}>
                  {call.peer?.name}
                </p>
                <p className="flex items-center gap-1.5 text-sm text-muted">
                  <span className={missed ? "text-red-500" : "text-badge"}>
                    {call.direction === "incoming" ? (
                      <FaArrowDown size={11} className="-rotate-[-45deg]" />
                    ) : (
                      <FaArrowUp size={11} className="rotate-45" />
                    )}
                  </span>
                  {time(call.startedAt)} · {call.status.toLowerCase()}
                </p>
              </div>
              <button
                className="icon-btn"
                title="Call again"
                onClick={() => again(call)}
              >
                {call.type === "VIDEO" ? <FaVideo /> : <FaPhone />}
              </button>
            </div>
          );
        })}
      </div>
    </Column>
  );

  return (
    <Panes side={list}>
      <EmptyState
        icon={<FaPhone size={90} />}
        title="Calls"
        text="Voice and video calls connect you directly to your contact. Start one from a chat or call someone again from the list."
      />
    </Panes>
  );
}
