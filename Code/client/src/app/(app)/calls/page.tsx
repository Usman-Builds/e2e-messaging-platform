"use client";

import { useQuery } from "@tanstack/react-query";
import { FaArrowDown, FaArrowUp, FaPhone, FaVideo } from "react-icons/fa";
import toast from "react-hot-toast";
import { useCalls } from "@/src/components/providers/CallProvider";
import Avatar from "@/src/components/ui/Avatar";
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

  return (
    <main className="flex-1 overflow-y-auto bg-panel">
      <div className="mx-auto flex max-w-2xl flex-col gap-3 p-6">
        <h1 className="text-xl font-semibold">Calls</h1>
        {calls.data?.length === 0 && (
          <p className="text-sm text-muted">
            No calls yet. Start one from a chat.
          </p>
        )}
        {calls.data?.map((call) => {
          const missed =
            call.status === "MISSED" || call.status === "REJECTED";
          return (
            <div
              key={call.id}
              className="flex items-center gap-3 rounded-lg border border-line p-3"
            >
              <Avatar name={call.peer?.name ?? "?"} src={call.peer?.avatar} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{call.peer?.name}</p>
                <p className="flex items-center gap-1 text-xs text-muted">
                  <span className={missed ? "text-red-500" : "text-green-500"}>
                    {call.direction === "incoming" ? (
                      <FaArrowDown />
                    ) : (
                      <FaArrowUp />
                    )}
                  </span>
                  {time(call.startedAt)} · {call.status.toLowerCase()}
                </p>
              </div>
              <button
                className="icon-btn text-accent"
                title="Call again"
                onClick={() => again(call)}
              >
                {call.type === "VIDEO" ? <FaVideo /> : <FaPhone />}
              </button>
            </div>
          );
        })}
      </div>
    </main>
  );
}
