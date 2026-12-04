"use client";

import { ReactNode, useEffect, useRef, useState } from "react";
import {
  FaCog,
  FaMicrophone,
  FaMicrophoneSlash,
  FaPhone,
  FaPhoneSlash,
  FaVideo,
  FaVideoSlash,
} from "react-icons/fa";
import { type DeviceKind, saveDevice, savedDevices } from "@/src/lib/callMedia";
import { duration } from "@/src/lib/format";
import Avatar from "../ui/Avatar";
import DeviceSettings from "./DeviceSettings";
import MicLevel from "./MicLevel";

export type CallState =
  | "incoming"
  | "outgoing"
  | "connecting"
  | "connected"
  | "reconnecting";

export function Media({
  stream,
  muted,
  speaker,
  className,
}: {
  stream: MediaStream;
  muted?: boolean;
  speaker?: string;
  className: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  useEffect(() => {
    // not every browser lets a page choose the output
    void ref.current?.setSinkId?.(speaker ?? "").catch(() => undefined);
  }, [speaker]);
  return (
    <video ref={ref} autoPlay playsInline muted={muted} className={className} />
  );
}

export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return <span role="timer">{duration(now - since)}</span>;
}

export function RoundButton({
  label,
  onClick,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  className: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`flex h-14 w-14 items-center justify-center rounded-full short:h-12 short:w-12 ${className}`}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export const toggle = (on: boolean) =>
  on ? "bg-white text-black" : "bg-white/15";

export default function CallScreen({
  name,
  state,
  group,
  video,
  connectedAt,
  code,
  local,
  remote,
  muted,
  cameraOff,
  onAccept,
  onHangUp,
  onMute,
  onCamera,
  onDevice,
}: {
  name: string;
  state: CallState;
  group?: boolean;
  video: boolean;
  connectedAt?: number;
  code?: string;
  local?: MediaStream;
  remote?: MediaStream;
  muted: boolean;
  cameraOff: boolean;
  onAccept: () => void;
  onHangUp: () => void;
  onMute: () => void;
  onCamera: () => void;
  onDevice: (kind: "audioinput" | "videoinput", id: string) => Promise<void>;
}) {
  const [settings, setSettings] = useState(false);
  const [speaker, setSpeaker] = useState(() => savedDevices().audiooutput);
  const incoming = state === "incoming";
  const showRemote = video && !!remote;

  const choose = async (kind: DeviceKind, id: string) => {
    if (kind !== "audiooutput") return onDevice(kind, id);
    saveDevice(kind, id);
    setSpeaker(id);
  };

  const labels = {
    incoming: `Incoming ${group ? "group " : ""}${video ? "video" : "voice"} call`,
    outgoing: "Calling...",
    connecting: "Connecting...",
    connected: "Connected",
    reconnecting: "Reconnecting...",
  };

  return (
    <div className="dark fixed inset-0 z-[60] flex items-center justify-center bg-black/80 sm:p-6 short:p-0">
      <div
        className={`relative flex h-full w-full flex-col items-center overflow-hidden bg-[#0b141a] text-[#e9edef] sm:h-[680px] sm:max-h-full sm:rounded-2xl short:h-full short:max-w-none short:rounded-none ${video ? "max-w-5xl" : "max-w-3xl"}`}
      >
        <div className="z-10 flex flex-col items-center gap-1 px-4 pt-8 text-center drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] short:gap-0 short:pt-2">
          <h2 className="text-2xl short:max-w-[60vw] short:truncate short:text-lg">
            {name}
          </h2>
          <p className="text-sm text-white/70">
            {state === "connected" && connectedAt ? (
              <Elapsed since={connectedAt} />
            ) : (
              labels[state]
            )}
          </p>
          {local && <MicLevel stream={local} muted={muted} />}
          {state === "connected" && code && (
            <p className="mt-1 text-sm" aria-label="Call verification code">
              <span className="text-xl tracking-widest">{code}</span>
              <span className="block text-xs text-white/70">
                Read these aloud: they match only on a private call
              </span>
            </p>
          )}
        </div>

        {!showRemote && (
          <div className="flex min-h-0 flex-1 items-center short:pb-16 short:[&>*]:scale-50">
            <Avatar name={name} size="xl" group={group} />
          </div>
        )}
        {/* in a voice call the element is hidden but still plays the sound */}
        {remote && (
          <Media
            stream={remote}
            speaker={speaker}
            className={
              // the whole picture, whatever shape the other camera is
              video ? "absolute inset-0 h-full w-full object-contain" : "hidden"
            }
          />
        )}
        {video && local && (
          <div className="absolute bottom-28 right-4 w-36 overflow-hidden rounded-xl bg-black shadow-lg sm:w-52 short:bottom-20 short:right-2 short:w-28">
            {/* mirrored, as people expect to see themselves */}
            <Media muted stream={local} className="w-full -scale-x-100" />
            {cameraOff && (
              <p className="absolute inset-0 flex items-center justify-center bg-black text-xs">
                Camera off
              </p>
            )}
          </div>
        )}

        {settings && local && (
          <DeviceSettings
            video={video}
            stream={local}
            speaker={speaker}
            onChoose={choose}
          />
        )}

        <div className="absolute bottom-0 flex w-full justify-center gap-5 bg-black/40 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5 short:pb-[calc(0.5rem+env(safe-area-inset-bottom))] short:pt-2">
          {incoming ? (
            <RoundButton
              label="Accept"
              className="bg-[#00a884] text-white"
              onClick={onAccept}
            >
              <FaPhone size={20} />
            </RoundButton>
          ) : (
            <>
              <RoundButton
                label="Call settings"
                className={toggle(settings)}
                onClick={() => setSettings(!settings)}
              >
                <FaCog size={20} />
              </RoundButton>
              {video && (
                <RoundButton
                  label={cameraOff ? "Turn camera on" : "Turn camera off"}
                  className={toggle(cameraOff)}
                  onClick={onCamera}
                >
                  {cameraOff ? (
                    <FaVideoSlash size={20} />
                  ) : (
                    <FaVideo size={20} />
                  )}
                </RoundButton>
              )}
              <RoundButton
                label={muted ? "Unmute" : "Mute"}
                className={toggle(muted)}
                onClick={onMute}
              >
                {muted ? (
                  <FaMicrophoneSlash size={20} />
                ) : (
                  <FaMicrophone size={20} />
                )}
              </RoundButton>
            </>
          )}
          <RoundButton
            label={incoming ? "Reject" : "End"}
            className="bg-red-500 text-white"
            onClick={onHangUp}
          >
            <FaPhoneSlash size={22} />
          </RoundButton>
        </div>
      </div>
    </div>
  );
}
