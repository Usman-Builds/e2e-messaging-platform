"use client";

import { useState } from "react";
import {
  FaCog,
  FaMicrophone,
  FaMicrophoneSlash,
  FaPhoneSlash,
  FaVideo,
  FaVideoSlash,
} from "react-icons/fa";
import { type DeviceKind, saveDevice, savedDevices } from "@/src/lib/callMedia";
import type { Snapshot } from "@/src/lib/calls/groupCall";
import Avatar from "../ui/Avatar";
import { Elapsed, Media, RoundButton, toggle } from "./CallScreen";
import DeviceSettings from "./DeviceSettings";
import MicLevel from "./MicLevel";

export interface Person {
  name: string;
  avatar?: string | null;
}

function Cell({
  person,
  label,
  note,
  picture,
  children,
}: {
  person: Person;
  label: string;
  note?: string;
  picture: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="relative flex min-h-0 items-center justify-center overflow-hidden rounded-xl bg-[#202c33]"
    >
      {!picture && <Avatar name={person.name} src={person.avatar} size="lg" />}
      {children}
      <p className="absolute bottom-1 left-2 max-w-[90%] truncate text-sm drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
        {label}
      </p>
      {note && (
        <p className="absolute top-2 rounded bg-black/70 px-2 py-0.5 text-xs">
          {note}
        </p>
      )}
    </div>
  );
}

export default function GroupCallScreen({
  title,
  video,
  me,
  person,
  startedAt,
  snapshot,
  local,
  muted,
  cameraOff,
  onLeave,
  onMute,
  onCamera,
  onDevice,
}: {
  title: string;
  video: boolean;
  me: Person;
  person: (userId: number) => Person;
  startedAt?: number;
  snapshot: Snapshot;
  local: MediaStream;
  muted: boolean;
  cameraOff: boolean;
  onLeave: () => void;
  onMute: () => void;
  onCamera: () => void;
  onDevice: (kind: "audioinput" | "videoinput", id: string) => Promise<void>;
}) {
  const [settings, setSettings] = useState(false);
  const [speaker, setSpeaker] = useState(() => savedDevices().audiooutput);
  const count = snapshot.tiles.length + 1;
  // upright screens stack people in twos; a phone on its side lines them up
  const columns =
    count <= 1
      ? "grid-cols-1"
      : count === 2
        ? "grid-cols-2"
        : count === 3
          ? "grid-cols-2 short:grid-cols-3"
          : count === 4
            ? "grid-cols-2 short:grid-cols-4"
            : "grid-cols-2 sm:grid-cols-3 short:grid-cols-4";

  const choose = async (kind: DeviceKind, id: string) => {
    if (kind !== "audiooutput") return onDevice(kind, id);
    saveDevice(kind, id);
    setSpeaker(id);
  };

  return (
    <div
      role="dialog"
      aria-label={`Group call: ${title}`}
      className="dark fixed inset-0 z-[60] flex items-center justify-center bg-black/80 sm:p-6 short:p-0"
    >
      <div className="relative flex h-full w-full max-w-5xl flex-col overflow-hidden bg-[#0b141a] text-[#e9edef] sm:h-[680px] sm:max-h-full sm:rounded-2xl short:h-full short:max-w-none short:rounded-none">
        <div className="flex flex-col items-center gap-1 px-4 pt-4 text-center short:gap-0 short:pt-1">
          <h2 className="max-w-full truncate text-xl short:text-base">{title}</h2>
          <p className="text-sm text-white/70">
            {!snapshot.connected ? (
              "Connecting..."
            ) : (
              <>
                {count === 1
                  ? "Waiting for others"
                  : `${count} people in the call`}
                {startedAt && (
                  <>
                    {" · "}
                    <Elapsed since={startedAt} />
                  </>
                )}
              </>
            )}
          </p>
          <MicLevel stream={local} muted={muted} />
          {snapshot.connected && snapshot.code && (
            <p
              className="text-xs text-white/70"
              aria-label="Call verification code"
            >
              <span className="mr-2 text-lg tracking-widest text-white">
                {snapshot.code}
              </span>
              The same for everyone on this encrypted call
            </p>
          )}
        </div>

        <div
          className={`grid min-h-0 flex-1 auto-rows-fr gap-2 p-3 pb-28 short:p-2 short:pb-[4.5rem] ${columns}`}
        >
          {snapshot.tiles.map((tile) => {
            const who = person(tile.userId);
            const picture = tile.video && tile.readable;
            return (
              <Cell
                key={tile.userId}
                person={who}
                label={who.name}
                picture={picture}
                note={tile.readable ? undefined : "Waiting for their key..."}
              >
                {/* hidden in a voice call, but still what plays the sound */}
                <Media
                  stream={tile.stream}
                  speaker={speaker}
                  className={
                    picture
                      ? "absolute inset-0 h-full w-full object-cover"
                      : "hidden"
                  }
                />
              </Cell>
            );
          })}
          <Cell person={me} label="You" picture={video && !cameraOff}>
            {video && !cameraOff && (
              <Media
                muted
                stream={local}
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}
          </Cell>
        </div>

        {settings && (
          <DeviceSettings
            video={video}
            stream={local}
            speaker={speaker}
            onChoose={choose}
          />
        )}

        <div className="absolute bottom-0 flex w-full justify-center gap-5 bg-black/40 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5 short:pb-[calc(0.5rem+env(safe-area-inset-bottom))] short:pt-2">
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
              {cameraOff ? <FaVideoSlash size={20} /> : <FaVideo size={20} />}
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
          <RoundButton
            label="Leave call"
            className="bg-red-500 text-white"
            onClick={onLeave}
          >
            <FaPhoneSlash size={22} />
          </RoundButton>
        </div>
      </div>
    </div>
  );
}
