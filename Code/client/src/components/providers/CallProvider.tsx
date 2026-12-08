"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import {
  audioConstraints,
  capture,
  describeContent,
  DIRECT_VIDEO_BITRATE,
  preferBetterVideo,
  preferRedundantAudio,
  saveDevice,
  tuneOpus,
  tuneSender,
  videoConstraints,
} from "@/src/lib/callMedia";
import type { SealedSignal } from "@/src/lib/messaging/engine";
import { chatName } from "@/src/lib/format";
import { playTone } from "@/src/lib/tones";
import { ChatsService } from "@/src/services/chats.service";
import { iceServers } from "@/src/lib/calls/ice";
import { CallsService } from "@/src/services/misc.service";
import type { Call, GroupCall, ServerChat } from "@/src/types/api";
import { useSession } from "./E2EProvider";
import { useRealtime } from "./RealtimeProvider";
import CallScreen, { type CallState } from "../call/CallScreen";
import { useGroupCalls } from "./useGroupCalls";

/** a dropped connection gets this long to come back before the call ends */
const RECOVERY_MS = 25_000;
/** many drops mend by themselves within this */
const SETTLE_MS = 4000;

type Signal =
  | { kind: "ready" }
  | { kind: "restart" }
  | { kind: "offer" | "answer"; sdp: RTCSessionDescriptionInit }
  | { kind: "ice"; candidate: RTCIceCandidateInit };

interface Active {
  call: Call;
  name: string;
  state: CallState;
  connectedAt?: number;
  /** matches on both sides only if nobody sits in the middle */
  code?: string;
}

const CallContext = createContext<{
  start: (chat: ServerChat, type: "voice" | "video") => void;
  /** whether the server can host calls in group chats */
  groupCalls: boolean;
  /** group calls going on now */
  ongoing: GroupCall[];
  join: (call: GroupCall) => void;
}>({ start: () => {}, groupCalls: false, ongoing: [], join: () => {} });

export const useCalls = () => useContext(CallContext);

const signalContext = (callId: number) => `call:${callId}`;

/** The certificates both ends will use to encrypt the media. */
const fingerprints = (connection: RTCPeerConnection) =>
  [connection.localDescription, connection.remoteDescription].map(
    (d) =>
      d?.sdp
        .match(/^a=fingerprint:(.+)$/m)?.[1]
        .trim()
        .toLowerCase() ?? "",
  );

/**
 * WebRTC calls. One-to-one media is peer to peer; offers, answers and candidates
 * are encrypted with a key only the conversation's devices can derive, so the
 * server cannot substitute its own. Group calls are in `useGroupCalls`.
 */
export default function CallProvider({ children }: { children: ReactNode }) {
  const { me, messenger } = useSession();
  const { socket } = useRealtime();
  const client = useQueryClient();
  const [active, setActive] = useState<Active>();
  const [local, setLocal] = useState<MediaStream>();
  const [remote, setRemote] = useState<MediaStream>();
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const activeRef = useRef<Active>(undefined);
  const peer = useRef<RTCPeerConnection>(undefined);
  const localRef = useRef<MediaStream>(undefined);
  const candidates = useRef<RTCIceCandidateInit[]>([]);
  // signals are handled one at a time, in arrival order
  const queue = useRef(Promise.resolve());
  const starting = useRef(false);
  const recovery = useRef<{ settle?: number; give?: number }>({});
  const inDirectCall = useCallback(
    () => !!activeRef.current || starting.current,
    [],
  );
  const group = useGroupCalls(inDirectCall);
  const { busy: inGroupCall, start: startGroup } = group;

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const settled = useCallback(() => {
    clearTimeout(recovery.current.settle);
    clearTimeout(recovery.current.give);
    recovery.current = {};
  }, []);

  const cleanup = useCallback(() => {
    settled();
    peer.current?.close();
    peer.current = undefined;
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = undefined;
    candidates.current = [];
    activeRef.current = undefined;
    setActive(undefined);
    setLocal(undefined);
    setRemote(undefined);
    setMuted(false);
    setCameraOff(false);
    void client.invalidateQueries({ queryKey: ["calls"] });
  }, [client, settled]);

  const hangUp = useCallback(async () => {
    const current = activeRef.current;
    cleanup();
    if (!current) return;
    const action = current.state === "incoming" ? "reject" : "end";
    await CallsService.act(current.call.id, action).catch(() => undefined);
  }, [cleanup]);

  // the connection's handlers outlive the render that made them
  const hangUpRef = useRef(hangUp);
  useEffect(() => {
    hangUpRef.current = hangUp;
  }, [hangUp]);

  const send = useCallback(
    async (call: Call, signal: Signal) => {
      const sealed = await messenger.sealSignal(
        call.conversationId,
        signalContext(call.id),
        signal,
      );
      socket?.emit("call:signal", { callId: call.id, data: sealed });
    },
    [messenger, socket],
  );

  /** Looks for a new network path. Only the caller makes the offer. */
  const restart = useCallback(
    async (call: Call) => {
      const connection = peer.current;
      if (!connection || activeRef.current?.call.id !== call.id) return;
      if (call.callerId !== me.id) return send(call, { kind: "restart" });
      if (connection.signalingState !== "stable") return;
      await connection.setLocalDescription(
        await connection.createOffer({ iceRestart: true }),
      );
      const { type, sdp } = connection.localDescription!;
      await send(call, { kind: "offer", sdp: { type, sdp: tuneOpus(sdp) } });
    },
    [send, me.id],
  );

  /** A connected call lost its path, as when Wi-Fi gives way to mobile data. */
  const recover = useCallback(
    (call: Call, now: boolean) => {
      setActive((a) => a && { ...a, state: "reconnecting" });
      const retry = () =>
        void restart(call).catch((err) => console.warn("Reconnect", err));
      recovery.current.give ??= window.setTimeout(() => {
        toast.error("The call connection was lost");
        void hangUpRef.current();
      }, RECOVERY_MS);
      clearTimeout(recovery.current.settle);
      if (now) retry();
      else recovery.current.settle = window.setTimeout(retry, SETTLE_MS);
    },
    [restart],
  );

  // asked for on opening the app, and again as a call rings
  const callId = active?.call.id;
  useEffect(() => {
    iceServers().catch(() => undefined);
  }, [callId]);

  /** Everything slow, including the permission prompt, ahead of `connect`. */
  const prepare = useCallback(async (video: boolean) => {
    const servers = iceServers();
    // looked at below; the permission prompt may outlast a failure
    servers.catch(() => undefined);
    const media = await capture(video);
    try {
      return { ice: await servers, media };
    } catch (err) {
      media.getTracks().forEach((t) => t.stop());
      throw err;
    }
  }, []);

  const connect = useCallback(
    (call: Call, { ice, media }: Awaited<ReturnType<typeof prepare>>) => {
      localRef.current = media;
      setLocal(media);
      const connection = new RTCPeerConnection(ice);
      media.getTracks().forEach((t) => connection.addTrack(t, media));
      preferRedundantAudio(connection);
      preferBetterVideo(connection);
      connection.onicecandidate = (e) => {
        if (e.candidate) {
          void send(call, { kind: "ice", candidate: e.candidate.toJSON() });
        }
      };
      connection.ontrack = (e) => setRemote(e.streams[0]);
      connection.onconnectionstatechange = () => {
        if (connection.connectionState === "connected") {
          settled();
          connection
            .getSenders()
            .forEach((s) => void tuneSender(s, DIRECT_VIDEO_BITRATE));
          setActive(
            (a) =>
              a && {
                ...a,
                state: "connected",
                // a connection that recovers keeps its original start time
                connectedAt: a.connectedAt ?? Date.now(),
              },
          );
          void messenger
            .callCode(call.conversationId, call.id, fingerprints(connection))
            .then((code) => setActive((a) => a && { ...a, code }))
            .catch((err) => console.warn("No call code", err));
        }
        const state = connection.connectionState;
        if (state !== "failed" && state !== "disconnected") return;
        if (activeRef.current?.connectedAt) {
          recover(call, state === "failed");
        } else if (state === "failed") {
          toast.error("The call connection failed");
          void hangUp();
        }
      };
      peer.current = connection;
    },
    [send, hangUp, messenger, settled, recover],
  );

  const start = useCallback(
    async (chat: ServerChat, type: "voice" | "video") => {
      if (activeRef.current || starting.current || inGroupCall()) return;
      if (chat.type === "GROUP") return startGroup(chat, type);
      starting.current = true;
      let prepared: Awaited<ReturnType<typeof prepare>> | undefined;
      let placed = false;
      try {
        // fails now, not after ringing, if this chat cannot be encrypted
        await messenger.establish(chat.id);
        // the other side must not ring until we can take their answer
        prepared = await prepare(type === "video");
        // someone called us while the permission prompt was open
        if (activeRef.current) return;
        const call = await CallsService.start(type, chat.id);
        const next: Active = {
          call,
          name: chatName(chat, me.id),
          state: "outgoing",
        };
        activeRef.current = next;
        setActive(next);
        placed = true;
        connect(call, prepared);
      } catch (err) {
        toast.error(errorMessage(err, "Could not start the call"));
        if (placed) void hangUp();
      } finally {
        if (!placed) prepared?.media.getTracks().forEach((t) => t.stop());
        starting.current = false;
      }
    },
    [prepare, connect, hangUp, messenger, me.id, inGroupCall, startGroup],
  );

  const accept = async () => {
    if (!active) return;
    try {
      setActive({ ...active, state: "connecting" });
      activeRef.current = { ...active, state: "connecting" };
      connect(active.call, await prepare(active.call.type === "VIDEO"));
      await CallsService.act(active.call.id, "answer");
      await send(active.call, { kind: "ready" });
    } catch (err) {
      toast.error(errorMessage(err, "Could not answer"));
      void hangUp();
    }
  };

  // tells the server this side is still here, so it can end abandoned calls
  const heldCall =
    active && active.state !== "incoming" ? active.call.id : undefined;
  useEffect(() => {
    if (!socket || heldCall === undefined) return;
    const report = () => socket.emit("call:alive", { callId: heldCall });
    report();
    const timer = setInterval(report, 10_000);
    return () => clearInterval(timer);
  }, [socket, heldCall]);

  useEffect(() => {
    if (!socket) return;

    const incoming = async (call: Call) => {
      if (activeRef.current || inGroupCall()) return;
      const chat = await ChatsService.get(call.conversationId);
      const next: Active = {
        call,
        name: chatName(chat, me.id),
        state: "incoming",
      };
      activeRef.current = next;
      setActive(next);
    };

    const updated = (call: Call) => {
      const current = activeRef.current;
      if (current?.call.id !== call.id) return;
      const over = !["RINGING", "ONGOING"].includes(call.status);
      // answered on another device of ours
      const elsewhere =
        call.status === "ONGOING" && current.state === "incoming";
      if (over || elsewhere) cleanup();
    };

    const handle = async (event: { callId: number; data: SealedSignal }) => {
      const current = activeRef.current;
      const connection = peer.current;
      if (!current || !connection || current.call.id !== event.callId) return;
      const signal = await messenger.openSignal<Signal>(
        current.call.conversationId,
        signalContext(current.call.id),
        event.data,
      );
      const describe = async (kind: "offer" | "answer") => {
        const { type, sdp } = connection.localDescription!;
        await send(current.call, { kind, sdp: { type, sdp: tuneOpus(sdp) } });
      };
      if (signal.kind === "ready") {
        await connection.setLocalDescription(await connection.createOffer());
        await describe("offer");
        return;
      }
      if (signal.kind === "restart") return restart(current.call);
      if (signal.kind === "ice") {
        // one for a new path can overtake the description that introduces it
        const early = () => candidates.current.push(signal.candidate);
        if (!connection.remoteDescription) early();
        else await connection.addIceCandidate(signal.candidate).catch(early);
        return;
      }
      await connection.setRemoteDescription(signal.sdp);
      for (const c of candidates.current.splice(0)) {
        await connection
          .addIceCandidate(c)
          .catch((err) => console.warn("Ignored a network address", err));
      }
      if (signal.kind === "offer") {
        await connection.setLocalDescription(await connection.createAnswer());
        await describe("answer");
      }
    };

    const signalled = (event: Parameters<typeof handle>[0]) => {
      queue.current = queue.current
        .then(() => handle(event))
        .catch((err) => console.error("Call signalling failed", err));
    };

    socket.on("call:incoming", incoming);
    socket.on("call:update", updated);
    socket.on("call:signal", signalled);
    return () => {
      socket.off("call:incoming", incoming);
      socket.off("call:update", updated);
      socket.off("call:signal", signalled);
    };
  }, [socket, messenger, me.id, send, cleanup, inGroupCall, restart]);

  const toggleMute = () => {
    localRef.current?.getAudioTracks().forEach((t) => (t.enabled = muted));
    setMuted(!muted);
  };

  const toggleCamera = () => {
    localRef.current?.getVideoTracks().forEach((t) => (t.enabled = cameraOff));
    setCameraOff(!cameraOff);
  };

  /** Swaps the microphone or camera without renegotiating the call. */
  const switchDevice = async (
    kind: "audioinput" | "videoinput",
    deviceId: string,
  ) => {
    const stream = localRef.current;
    if (!stream) return;
    const type = kind === "audioinput" ? "audio" : "video";
    try {
      const constraints =
        type === "audio" ? audioConstraints : videoConstraints;
      const fresh = await navigator.mediaDevices.getUserMedia({
        [type]: constraints({ exact: deviceId }),
      });
      const [track] = fresh.getTracks();
      describeContent(track);
      const old = stream.getTracks().find((t) => t.kind === type);
      const sender = peer.current
        ?.getSenders()
        .find((s) => s.track?.kind === type);
      // the call may have ended while the device was opening
      if (localRef.current !== stream || !old || !sender) {
        track.stop();
        return;
      }
      track.enabled = old.enabled;
      await sender.replaceTrack(track);
      old.stop();
      const next = new MediaStream([
        ...stream.getTracks().filter((t) => t !== old),
        track,
      ]);
      localRef.current = next;
      setLocal(next);
      saveDevice(kind, deviceId);
    } catch (err) {
      toast.error(errorMessage(err, "Could not switch device"));
    }
  };

  const ringing =
    active?.state === "incoming"
      ? "ringtone"
      : active?.state === "outgoing"
        ? "dialing"
        : undefined;
  useEffect(() => {
    if (ringing) return playTone(ringing);
  }, [ringing]);

  return (
    <CallContext.Provider
      value={{
        start,
        groupCalls: group.enabled,
        ongoing: group.ongoing,
        join: group.join,
      }}
    >
      {children}
      {group.element}
      {active && (
        <CallScreen
          key={active.call.id}
          name={active.name}
          state={active.state}
          video={active.call.type === "VIDEO"}
          connectedAt={active.connectedAt}
          code={active.code}
          local={local}
          remote={remote}
          muted={muted}
          cameraOff={cameraOff}
          onAccept={accept}
          onHangUp={hangUp}
          onMute={toggleMute}
          onCamera={toggleCamera}
          onDevice={switchDevice}
        />
      )}
    </CallContext.Provider>
  );
}
