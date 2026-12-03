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
import {
  FaMicrophone,
  FaMicrophoneSlash,
  FaPhone,
  FaPhoneSlash,
} from "react-icons/fa";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { messageContext, decryptJson, encryptJson } from "@/src/lib/crypto";
import { chatName } from "@/src/lib/format";
import { ChatsService } from "@/src/services/chats.service";
import { CallsService } from "@/src/services/misc.service";
import type { Call, Chat } from "@/src/types/api";
import { useSession } from "./E2EProvider";
import { useRealtime } from "./RealtimeProvider";

type Signal =
  | { kind: "ready" }
  | { kind: "offer" | "answer"; sdp: RTCSessionDescriptionInit }
  | { kind: "ice"; candidate: RTCIceCandidateInit };

interface Active {
  call: Call;
  name: string;
  state: "incoming" | "outgoing" | "connecting" | "connected";
}

const CallContext = createContext<{
  start: (chat: Chat, type: "voice" | "video") => void;
}>({ start: () => {} });

export const useCalls = () => useContext(CallContext);

function Video({
  stream,
  muted,
  className,
}: {
  stream?: MediaStream;
  muted?: boolean;
  className: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream ?? null;
  }, [stream]);
  return (
    <video ref={ref} autoPlay playsInline muted={muted} className={className} />
  );
}

/**
 * WebRTC calls. Media is peer to peer; offers, answers and candidates are
 * encrypted with the chat key so the server cannot substitute its own.
 */
export default function CallProvider({ children }: { children: ReactNode }) {
  const { me, keyring } = useSession();
  const { socket } = useRealtime();
  const client = useQueryClient();
  const [active, setActive] = useState<Active>();
  const [local, setLocal] = useState<MediaStream>();
  const [remote, setRemote] = useState<MediaStream>();
  const [muted, setMuted] = useState(false);
  const activeRef = useRef<Active>(undefined);
  const peer = useRef<RTCPeerConnection>(undefined);
  const localRef = useRef<MediaStream>(undefined);
  const candidates = useRef<RTCIceCandidateInit[]>([]);
  // signals are handled one at a time, in arrival order
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const cleanup = useCallback(() => {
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
    void client.invalidateQueries({ queryKey: ["calls"] });
  }, [client]);

  const hangUp = useCallback(async () => {
    const current = activeRef.current;
    cleanup();
    if (!current) return;
    const action = current.state === "incoming" ? "reject" : "end";
    await CallsService.act(current.call.id, action).catch(() => undefined);
  }, [cleanup]);

  const send = useCallback(
    async (call: Call, signal: Signal) => {
      const chatId = call.conversationId;
      const keyVersion = await keyring.current(chatId);
      const sealed = await encryptJson(
        await keyring.key(chatId, keyVersion),
        { callId: call.id, signal },
        messageContext(chatId, keyVersion),
      );
      socket?.emit("call:signal", {
        callId: call.id,
        data: { ...sealed, keyVersion },
      });
    },
    [keyring, socket],
  );

  const connect = useCallback(
    async (call: Call) => {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: call.type === "VIDEO",
      });
      localRef.current = media;
      setLocal(media);
      const connection = new RTCPeerConnection(await CallsService.iceServers());
      media.getTracks().forEach((t) => connection.addTrack(t, media));
      connection.onicecandidate = (e) => {
        if (e.candidate) {
          void send(call, { kind: "ice", candidate: e.candidate.toJSON() });
        }
      };
      connection.ontrack = (e) => setRemote(e.streams[0]);
      connection.onconnectionstatechange = () => {
        if (connection.connectionState === "connected") {
          setActive((a) => a && { ...a, state: "connected" });
        }
        if (connection.connectionState === "failed") {
          toast.error("The call connection failed");
          void hangUp();
        }
      };
      peer.current = connection;
    },
    [send, hangUp],
  );

  const start = useCallback(
    async (chat: Chat, type: "voice" | "video") => {
      if (activeRef.current) return;
      try {
        await keyring.current(chat.id);
        const call = await CallsService.start(type, chat.id);
        const next: Active = {
          call,
          name: chatName(chat, me.id),
          state: "outgoing",
        };
        activeRef.current = next;
        setActive(next);
        await connect(call);
      } catch (err) {
        toast.error(errorMessage(err, "Could not start the call"));
        void hangUp();
      }
    },
    [connect, hangUp, keyring, me.id],
  );

  const accept = async () => {
    if (!active) return;
    try {
      setActive({ ...active, state: "connecting" });
      activeRef.current = { ...active, state: "connecting" };
      await connect(active.call);
      await CallsService.act(active.call.id, "answer");
      await send(active.call, { kind: "ready" });
    } catch (err) {
      toast.error(errorMessage(err, "Could not answer"));
      void hangUp();
    }
  };

  useEffect(() => {
    if (!socket) return;

    const incoming = async (call: Call) => {
      if (activeRef.current) return;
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
      const elsewhere = call.status === "ONGOING" && current.state === "incoming";
      if (over || elsewhere) cleanup();
    };

    const handle = async (event: {
      callId: number;
      data: { ciphertext: string; iv: string; keyVersion: number };
    }) => {
      const current = activeRef.current;
      const connection = peer.current;
      if (!current || !connection || current.call.id !== event.callId) return;
      const chatId = current.call.conversationId;
      const { callId, signal } = await decryptJson<{
        callId: number;
        signal: Signal;
      }>(
        await keyring.key(chatId, event.data.keyVersion),
        event.data,
        messageContext(chatId, event.data.keyVersion),
      );
      if (callId !== current.call.id) return;
      if (signal.kind === "ready") {
        await connection.setLocalDescription(await connection.createOffer());
        await send(current.call, {
          kind: "offer",
          sdp: connection.localDescription!.toJSON(),
        });
        return;
      }
      if (signal.kind === "ice") {
        if (connection.remoteDescription) {
          await connection.addIceCandidate(signal.candidate);
        } else {
          candidates.current.push(signal.candidate);
        }
        return;
      }
      await connection.setRemoteDescription(signal.sdp);
      for (const c of candidates.current.splice(0)) {
        await connection.addIceCandidate(c);
      }
      if (signal.kind === "offer") {
        await connection.setLocalDescription(await connection.createAnswer());
        await send(current.call, {
          kind: "answer",
          sdp: connection.localDescription!.toJSON(),
        });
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
  }, [socket, keyring, me.id, send, cleanup]);

  const toggleMute = () => {
    localRef.current?.getAudioTracks().forEach((t) => (t.enabled = muted));
    setMuted(!muted);
  };

  const video = active?.call.type === "VIDEO";
  const labels = {
    incoming: video ? "Incoming video call" : "Incoming voice call",
    outgoing: "Calling...",
    connecting: "Connecting...",
    connected: "Connected",
  };

  return (
    <CallContext.Provider value={{ start }}>
      {children}
      {active && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4">
          <div className="flex w-full max-w-lg flex-col items-center gap-4 rounded-xl bg-panel p-6">
            <h2 className="text-lg font-semibold">{active.name}</h2>
            <p className="text-sm text-muted">{labels[active.state]}</p>
            <div className={video ? "relative w-full" : "hidden"}>
              <Video stream={remote} className="w-full rounded-lg bg-black" />
              <Video
                muted
                stream={local}
                className="absolute bottom-2 right-2 w-28 rounded-lg border border-line bg-black"
              />
            </div>
            <div className="flex gap-3">
              {active.state === "incoming" ? (
                <button className="btn flex items-center gap-2" onClick={accept}>
                  <FaPhone /> Accept
                </button>
              ) : (
                <button className="btn-ghost" onClick={toggleMute}>
                  {muted ? <FaMicrophoneSlash /> : <FaMicrophone />}
                </button>
              )}
              <button
                className="btn-danger flex items-center gap-2"
                onClick={hangUp}
              >
                <FaPhoneSlash />
                {active.state === "incoming" ? "Reject" : "End"}
              </button>
            </div>
          </div>
        </div>
      )}
    </CallContext.Provider>
  );
}
