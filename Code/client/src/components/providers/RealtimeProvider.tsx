"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { io, type Socket } from "socket.io-client";
import { API_URL, getToken } from "@/src/endpoints/api";
import type { Message } from "@/src/types/api";
import { useSession } from "./E2EProvider";

interface Realtime {
  socket: Socket | null;
  /** user ids currently typing, per chat */
  typing: Record<number, number[]>;
  sendTyping: (chatId: number, active: boolean) => void;
}

const RealtimeContext = createContext<Realtime>({
  socket: null,
  typing: {},
  sendTyping: () => {},
});

export const useRealtime = () => useContext(RealtimeContext);

export default function RealtimeProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { me } = useSession();
  const client = useQueryClient();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [typing, setTyping] = useState<Record<number, number[]>>({});
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const connection = io(API_URL, { auth: { token: getToken() } });
    const refresh = (...keys: unknown[][]) =>
      keys.forEach((queryKey) => client.invalidateQueries({ queryKey }));

    const mark = (chatId: number, userId: number, active: boolean) => {
      const id = `${chatId}:${userId}`;
      clearTimeout(timers.current.get(id));
      setTyping((all) => {
        const others = (all[chatId] ?? []).filter((u) => u !== userId);
        return { ...all, [chatId]: active ? [...others, userId] : others };
      });
      if (active) {
        timers.current.set(
          id,
          setTimeout(() => mark(chatId, userId, false), 4000),
        );
      }
    };

    // refetch whatever may have been missed while disconnected
    connection.on("ready", () => client.invalidateQueries());
    connection.on("message:receive", (message: Message) => {
      refresh(["messages", message.chatId], ["chats"]);
      if (message.senderId !== me.id) {
        mark(message.chatId, message.senderId, false);
        connection.emit("message:delivered", { messageIds: [message.id] });
      }
    });
    for (const event of [
      "message:update",
      "message:removed",
      "message:read",
      "message:delivered",
    ]) {
      connection.on(event, ({ chatId }: { chatId: number }) =>
        refresh(["messages", chatId], ["pins", chatId], ["chats"]),
      );
    }
    connection.on("message:typing", (e) => mark(e.chatId, e.userId, e.typing));
    connection.on("chat:update", () => refresh(["chats"]));
    connection.on("key:update", () => refresh(["chats"]));
    connection.on("contact:status", () =>
      refresh(["chats"], ["contacts"], ["friend-requests"]),
    );
    connection.on("notification:new", () =>
      refresh(["notifications"], ["friend-requests"]),
    );
    connection.on("status:new", () => refresh(["status"]));
    connection.on("call:update", () => refresh(["calls"]));
    connection.on("call:incoming", () => refresh(["calls"]));

    // eslint-disable-next-line react-hooks/set-state-in-effect -- publishes the connection this effect owns
    setSocket(connection);
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
      connection.disconnect();
      setSocket(null);
    };
  }, [client, me.id]);

  const sendTyping = useCallback(
    (chatId: number, active: boolean) => {
      socket?.emit("message:typing", { chatId, typing: active });
    },
    [socket],
  );

  const value = useMemo(
    () => ({ socket, typing, sendTyping }),
    [socket, typing, sendTyping],
  );

  return (
    <RealtimeContext.Provider value={value}>
      {children}
    </RealtimeContext.Provider>
  );
}
