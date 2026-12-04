"use client";

import { useEffect, useState } from "react";
import { type DeviceKind, savedDevices } from "@/src/lib/callMedia";

/** Microphone, camera and speaker pickers, usable in the middle of a call. */
export default function DeviceSettings({
  video,
  stream,
  speaker,
  onChoose,
}: {
  video: boolean;
  stream: MediaStream;
  speaker?: string;
  onChoose: (kind: DeviceKind, id: string) => Promise<void>;
}) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    const refresh = () =>
      void navigator.mediaDevices.enumerateDevices().then(setDevices);
    refresh();
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    return () =>
      navigator.mediaDevices.removeEventListener("devicechange", refresh);
  }, []);

  const inUse = (kind: "audio" | "video") =>
    stream
      .getTracks()
      .find((t) => t.kind === kind)
      ?.getSettings().deviceId;

  const pickers: { label: string; kind: DeviceKind; current?: string }[] = [
    { label: "Microphone", kind: "audioinput", current: inUse("audio") },
    { label: "Camera", kind: "videoinput", current: inUse("video") },
    {
      label: "Speaker",
      kind: "audiooutput",
      current: speaker ?? savedDevices().audiooutput,
    },
  ];

  return (
    <div className="absolute bottom-28 left-4 z-20 flex max-h-[calc(100%-8rem)] w-72 max-w-[calc(100%-2rem)] flex-col gap-3 overflow-y-auto rounded-xl bg-[#233138] p-4 shadow-xl short:bottom-20 short:max-h-[calc(100%-5.5rem)] short:gap-1.5 short:p-3">
      {pickers.map(({ label, kind, current }) => {
        if (kind === "videoinput" && !video) return null;
        const options = devices.filter((d) => d.kind === kind && d.deviceId);
        if (!options.length) return null;
        return (
          <label
            key={kind}
            className="flex flex-col gap-1 text-xs text-white/70"
          >
            {label}
            <select
              aria-label={label}
              className="rounded-lg bg-[#111b21] p-2 text-sm text-white"
              value={
                options.some((d) => d.deviceId === current)
                  ? current
                  : options[0].deviceId
              }
              onChange={(e) => void onChoose(kind, e.target.value)}
            >
              {options.map((d, index) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `${label} ${index + 1}`}
                </option>
              ))}
            </select>
          </label>
        );
      })}
    </div>
  );
}
