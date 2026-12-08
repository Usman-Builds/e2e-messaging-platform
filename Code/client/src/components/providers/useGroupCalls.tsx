"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import {
  capture,
  describeContent,
  saveDevice,
  audioConstraints,
  videoConstraints,
} from "@/src/lib/callMedia";
import {
  GroupCallSession,
  groupCallsSupported,
  type Snapshot,
} from "@/src/lib/calls/groupCall";
import { chatName } from "@/src/lib/format";
import { playTone } from "@/src/lib/tones";
import { ChatsService } from "@/src/services/chats.service";
import { iceServers } from "@/src/lib/calls/ice";
import { GroupCallsService } from "@/src/services/misc.service";
import type { GroupCall, ServerChat } from "@/src/types/api";
import CallScreen from "../call/CallScreen";
import GroupCallScreen, { type Person } from "../call/GroupCallScreen";
import { useSession } from "./E2EProvider";
import { useRealtime } from "./RealtimeProvider";

const RING_MS = 60_000;
const REPORT_MS = 5000;

interface Details {
  title: string;
  people: Map<number, Person>;
}

interface Current extends Details {
  session: GroupCallSession;
  video: boolean;
  local: MediaStream;
  snapshot: Snapshot;
  connectedAt?: number;
}

const over = (call: GroupCall) => !["RINGING", "ONGOING"].includes(call.status);

/** Calls in group chats: ringing, joining and the call screen. */
export function useGroupCalls(otherCall: () => boolean) {
  const { me, messenger } = useSession();
  const { socket } = useRealtime();
  const client = useQueryClient();
  const settings = useQuery({
    queryKey: ["group-call-settings"],
    queryFn: GroupCallsService.settings,
    staleTime: Infinity,
  });
  const [ongoing, setOngoing] = useState<GroupCall[]>([]);
  const [ringing, setRinging] = useState<{ call: GroupCall } & Details>();
  const [current, setCurrent] = useState<Current>();
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const session = useRef<GroupCallSession>(undefined);
  const joining = useRef(false);
  const ringingRef = useRef<number>(undefined);
  /** calls we have already rung for, so that one never rings twice */
  const rung = useRef(new Set<number>());

  const busy = useCallback(() => joining.current || !!session.current, []);

  const describe = useCallback(
    async (chatId: number): Promise<Details> => {
      const chat = await ChatsService.get(chatId);
      const details = await messenger.details(chatId);
      return {
        title: chatName({ ...chat, name: details?.name } as ServerChat, me.id),
        people: new Map(
          chat.participants.map((p) => [
            p.user.id,
            { name: p.user.name, avatar: p.user.avatar },
          ]),
        ),
      };
    },
    [messenger, me.id],
  );

  const stopRinging = useCallback(() => {
    ringingRef.current = undefined;
    setRinging(undefined);
  }, []);

  /** Starts or stops ringing according to the latest news of a call. */
  const consider = useCallback(
    async (call: GroupCall) => {
      const answered =
        call.participants.some((p) => p.userId === me.id) ||
        call.declined.includes(me.id);
      if (ringingRef.current === call.id) {
        if (over(call) || answered) stopRinging();
        return;
      }
      if (
        call.status !== "RINGING" ||
        call.callerId === me.id ||
        answered ||
        rung.current.has(call.id) ||
        ringingRef.current !== undefined ||
        busy() ||
        otherCall()
      ) {
        return;
      }
      rung.current.add(call.id);
      ringingRef.current = call.id;
      try {
        const details = await describe(call.conversationId);
        if (ringingRef.current === call.id) setRinging({ call, ...details });
      } catch (err) {
        console.warn("Group call:", err);
        stopRinging();
      }
    },
    [me.id, busy, otherCall, describe, stopRinging],
  );

  const take = useCallback(
    (call: GroupCall) => {
      setOngoing((all) => {
        const others = all.filter((c) => c.id !== call.id);
        // news of a call we have left the group of is of no use
        return over(call) ? others : [...others, call];
      });
      session.current?.update(call);
      void consider(call);
    },
    [consider],
  );

  const reload = useCallback(async () => {
    const calls = await GroupCallsService.active();
    setOngoing(calls);
    calls.forEach((c) => void consider(c));
    if (!calls.some((c) => c.id === ringingRef.current)) stopRinging();
  }, [consider, stopRinging]);

  useEffect(() => {
    if (!socket) return;
    const load = () =>
      void reload().catch((err) => console.warn("Group calls:", err));
    const changed = (call: GroupCall) => {
      take(call);
      void client.invalidateQueries({ queryKey: ["calls"] });
    };
    load();
    socket.on("ready", load);
    socket.on("call:group", changed);
    return () => {
      socket.off("ready", load);
      socket.off("call:group", changed);
    };
  }, [socket, reload, take, client]);

  const finish = useCallback(
    (ended: GroupCallSession) => {
      if (session.current !== ended) return;
      session.current = undefined;
      setCurrent(undefined);
      setMuted(false);
      setCameraOff(false);
      void client.invalidateQueries({ queryKey: ["calls"] });
      void reload().catch(() => undefined);
    },
    [client, reload],
  );

  const join = useCallback(
    async (call: GroupCall) => {
      if (busy() || otherCall()) {
        toast.error("You are already in a call");
        return;
      }
      if (!groupCallsSupported()) {
        toast.error("This browser cannot encrypt group calls");
        return;
      }
      joining.current = true;
      stopRinging();
      let media: MediaStream | undefined;
      let next: GroupCallSession | undefined;
      try {
        // we must be in the chat's group to have any keys
        await messenger.establish(call.conversationId);
        const details = await describe(call.conversationId);
        const servers = await iceServers();
        const video = call.type === "VIDEO";
        media = await capture(video);
        const created: GroupCallSession = new GroupCallSession({
          view: call,
          me: me.id,
          messenger,
          media,
          changed: (snapshot) =>
            setCurrent((c) =>
              c?.session === created
                ? {
                    ...c,
                    snapshot,
                    connectedAt:
                      c.connectedAt ??
                      (snapshot.connected ? Date.now() : undefined),
                  }
                : c,
            ),
          ended: (reason) => {
            if (reason) toast.error(reason);
            finish(created);
          },
        });
        next = created;
        session.current = created;
        setCurrent({
          ...details,
          session: created,
          video,
          local: media,
          snapshot: { connected: false, tiles: [] },
        });
        await created.join(servers.iceServers);
      } catch (err) {
        // if the session ended itself, it has already said why
        if (!next || session.current === next) {
          toast.error(errorMessage(err, "Could not join the call"));
        }
        if (next) {
          next.leave();
          finish(next);
        } else {
          media?.getTracks().forEach((t) => t.stop());
        }
      } finally {
        joining.current = false;
      }
    },
    [busy, otherCall, stopRinging, messenger, describe, me.id, finish],
  );

  const start = useCallback(
    async (chat: ServerChat, type: "voice" | "video") => {
      if (busy() || otherCall()) return;
      try {
        await messenger.establish(chat.id);
        await join(
          await GroupCallsService.start(
            chat.id,
            type === "video" ? "VIDEO" : "VOICE",
          ),
        );
      } catch (err) {
        toast.error(errorMessage(err, "Could not start the call"));
      }
    },
    [busy, otherCall, messenger, join],
  );

  // while in a call: say so, and keep in step with the server and the group
  const active = current?.session;
  useEffect(() => {
    if (!active || !socket) return;
    const report = () => {
      socket.emit(
        "call:group:alive",
        { callId: active.view.id },
        (reply: { ok: boolean; data?: GroupCall }) => {
          // refused: have the session find out whether it is still wanted
          active.update(
            reply.ok ? reply.data! : { ...active.view, participants: [] },
          );
        },
      );
      void active.refresh();
    };
    const timer = setInterval(report, REPORT_MS);
    const unsubscribe = messenger.subscribe((chatId) => {
      if (!chatId || chatId === active.view.conversationId) {
        void active.refresh();
      }
    });
    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, [active, socket, messenger]);

  // signing out or leaving the app ends our part
  useEffect(() => () => session.current?.leave(), []);

  const ringingId = ringing?.call.id;
  useEffect(() => {
    if (ringingId === undefined) return;
    const stop = playTone("ringtone");
    const timer = setTimeout(stopRinging, RING_MS);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [ringingId, stopRinging]);

  const setEnabled = (kind: "audio" | "video", enabled: boolean) =>
    current?.local
      .getTracks()
      .filter((t) => t.kind === kind)
      .forEach((t) => (t.enabled = enabled));

  const switchDevice = async (
    kind: "audioinput" | "videoinput",
    deviceId: string,
  ) => {
    const held = session.current;
    if (!held) return;
    const type = kind === "audioinput" ? "audio" : "video";
    try {
      const constraints =
        type === "audio" ? audioConstraints : videoConstraints;
      const fresh = await navigator.mediaDevices.getUserMedia({
        [type]: constraints({ exact: deviceId }),
      });
      const [track] = fresh.getTracks();
      describeContent(track);
      const old = held.local.getTracks().find((t) => t.kind === type);
      const sender = held.sender(type);
      // the call may have ended while the device was opening
      if (session.current !== held || !old || !sender) return track.stop();
      track.enabled = old.enabled;
      // the sender keeps its encryption whatever it is given to send
      await sender.replaceTrack(track);
      old.stop();
      held.local = new MediaStream([
        ...held.local.getTracks().filter((t) => t !== old),
        track,
      ]);
      void held.shape(true);
      setCurrent((c) => c && { ...c, local: held.local });
      saveDevice(kind, deviceId);
    } catch (err) {
      toast.error(errorMessage(err, "Could not switch device"));
    }
  };

  const element = (
    <>
      {ringing && (
        <CallScreen
          name={ringing.title}
          state="incoming"
          group
          video={ringing.call.type === "VIDEO"}
          muted={false}
          cameraOff={false}
          onAccept={() => void join(ringing.call)}
          onHangUp={() => {
            const { id } = ringing.call;
            stopRinging();
            void GroupCallsService.decline(id).catch(() => undefined);
          }}
          onMute={() => {}}
          onCamera={() => {}}
          onDevice={async () => {}}
        />
      )}
      {current && (
        <GroupCallScreen
          title={current.title}
          video={current.video}
          me={{ name: me.name, avatar: me.avatar }}
          person={(id) => current.people.get(id) ?? { name: "New member" }}
          startedAt={current.connectedAt}
          snapshot={current.snapshot}
          local={current.local}
          muted={muted}
          cameraOff={cameraOff}
          onLeave={() => {
            const held = current.session;
            held.leave();
            finish(held);
          }}
          onMute={() => {
            setEnabled("audio", muted);
            setMuted(!muted);
          }}
          onCamera={() => {
            setEnabled("video", cameraOff);
            setCameraOff(!cameraOff);
          }}
          onDevice={switchDevice}
        />
      )}
    </>
  );

  return {
    enabled: !!settings.data?.group,
    ongoing,
    start,
    join,
    busy,
    element,
  };
}
