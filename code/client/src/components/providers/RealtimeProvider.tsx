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
import { wipeLocal } from "@/src/lib/messaging/browser";
import { AuthService } from "@/src/services/auth.service";
import { ChatsService } from "@/src/services/chats.service";
import { useSession } from "./E2EProvider";
import KeyLogWarning from "../layout/KeyLogWarning";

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
  const { me, messenger } = useSession();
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

    const warn = (error: unknown) => console.warn("Messaging:", error);

    // membership changes are applied after a short random delay, so that the
    // devices which could make them do not all try at once
    const queued = new Map<number, ReturnType<typeof setTimeout>>();
    // and one chat at a time, so that sending never waits behind all of them
    let reconciling: Promise<unknown> = Promise.resolve();
    const reconcile = (chatId: number) => {
      // not pushed back by further events, or a busy chat would never catch up
      if (queued.has(chatId)) return;
      queued.set(
        chatId,
        setTimeout(
          () => {
            queued.delete(chatId);
            reconciling = reconciling
              .then(() => messenger.reconcile(chatId))
              .catch(warn);
          },
          100 + Math.random() * 600,
        ),
      );
    };
    const resume = () => void messenger.resume().catch(warn);
    const catchUp = async () => {
      await messenger.sync();
      resume();
      for (const chat of await ChatsService.list()) reconcile(chat.id);
      await messenger.checkLog();
    };

    // recover whatever may have been missed while disconnected
    connection.on("ready", () => {
      // changes may have gone unheard while disconnected
      messenger.stale();
      void client.invalidateQueries();
      void catchUp().catch((error) => console.warn("Messaging:", error));
    });
    connection.on("disconnect", () => messenger.stale());
    connection.on(
      "mls:update",
      ({ chatId, kind }: { chatId: number; kind?: "message" }) => {
        // a message only has to be fetched, which cannot wait
        if (kind === "message") return void messenger.receive().catch(warn);
        messenger.stale(chatId);
        refresh(["chats"]);
        reconcile(chatId);
      },
    );
    connection.on("message:typing", (e) => mark(e.chatId, e.userId, e.typing));
    connection.on("chat:update", ({ chatId }: { chatId: number }) => {
      messenger.stale(chatId);
      refresh(["chats"]);
    });
    connection.on("contact:status", () =>
      refresh(["chats"], ["contacts"], ["friend-requests"]),
    );
    connection.on("notification:new", () =>
      refresh(["notifications"], ["friend-requests"], ["devices"]),
    );
    // removed from another device: nothing is kept here
    connection.on("device:revoked", ({ deviceId }: { deviceId: string }) => {
      if (deviceId !== messenger.device.deviceId) return;
      void wipeLocal(me.id)
        .catch(() => undefined)
        .then(AuthService.logout);
    });
    connection.on("status:new", () => refresh(["status"]));
    connection.on("status:activity", () => refresh(["status"]));
    connection.on("call:update", () => refresh(["calls"]));
    connection.on("call:incoming", () => refresh(["calls"]));

    const unsubscribe = messenger.subscribe((chatId) => {
      if (chatId) {
        mark(chatId, 0, false);
        refresh(["messages", chatId]);
      }
      // what this device holds; the server's list of chats has not changed
      refresh(["chat-summaries"], ["roster"], ["starred"], ["safety"], ["keylog"]);
    });
    // scheduled messages leave and disappearing ones go while the app is open
    const housekeeping = setInterval(() => {
      void messenger
        .sendDue()
        .then(() => messenger.purgeExpired())
        .catch((error) => console.warn("Messaging:", error));
    }, 3000);

    window.addEventListener("online", resume);
    const retry = setInterval(() => navigator.onLine && resume(), 20_000);

    const watch = setInterval(
      () => {
        void messenger
          .checkLog()
          .catch((error) => console.warn("Messaging:", error));
      },
      5 * 60 * 1000,
    );

    // eslint-disable-next-line react-hooks/set-state-in-effect -- publishes the connection this effect owns
    setSocket(connection);
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
      queued.forEach(clearTimeout);
      clearInterval(housekeeping);
      clearInterval(watch);
      clearInterval(retry);
      window.removeEventListener("online", resume);
      unsubscribe();
      connection.disconnect();
      setSocket(null);
    };
  }, [client, me.id, messenger]);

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
      <KeyLogWarning />
    </RealtimeContext.Provider>
  );
}
