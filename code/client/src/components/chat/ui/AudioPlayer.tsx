"use client";

import { useEffect, useRef, useState } from "react";
import { FaMicrophone, FaPause, FaPlay } from "react-icons/fa";
import { duration } from "@/src/lib/format";

const SPEEDS = [1, 1.5, 2];

/** Plays an audio attachment with controls that match the rest of the app. */
export default function AudioPlayer({ src }: { src: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [length, setLength] = useState(0);
  const [speed, setSpeed] = useState(1);
  const probing = useRef(false);

  const measure = () => {
    const element = audio.current!;
    if (element.duration === Infinity) {
      // recordings carry no length until the browser has looked for the end
      probing.current = true;
      element.currentTime = Number.MAX_SAFE_INTEGER;
    } else if (Number.isFinite(element.duration)) {
      setLength(element.duration);
      if (probing.current) {
        probing.current = false;
        element.currentTime = 0;
      }
    }
  };

  useEffect(() => {
    if (audio.current) audio.current.playbackRate = speed;
  }, [speed, src]);

  const toggle = () => {
    const element = audio.current!;
    if (!element.paused) return element.pause();
    // one voice at a time
    document.querySelectorAll("audio").forEach((other) => other.pause());
    void element.play().catch(() => setPlaying(false));
  };

  const shown = playing || position > 0 ? position : length;

  return (
    <div className="flex w-72 max-w-full items-center gap-2 py-1 pr-5">
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onLoadedMetadata={measure}
        onDurationChange={measure}
        onTimeUpdate={(e) => {
          if (!probing.current) setPosition(e.currentTarget.currentTime);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={(e) => {
          e.currentTarget.currentTime = 0;
          setPosition(0);
        }}
      />
      {playing ? (
        <button
          type="button"
          className="w-9 shrink-0 rounded-full bg-black/10 py-0.5 text-xs dark:bg-white/10"
          aria-label="Playback speed"
          onClick={() =>
            setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])
          }
        >
          {speed}×
        </button>
      ) : (
        <FaMicrophone className="w-9 shrink-0 text-muted" aria-hidden />
      )}
      <button
        type="button"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-white"
        aria-label={playing ? "Pause" : "Play"}
        onClick={toggle}
      >
        {playing ? (
          <FaPause size={13} />
        ) : (
          <FaPlay size={13} className="ml-0.5" />
        )}
      </button>
      <div className="flex min-w-0 flex-1 flex-col">
        <input
          type="range"
          className="seek"
          aria-label="Position"
          min={0}
          max={length || 1}
          step="any"
          value={Math.min(position, length || 1)}
          onChange={(e) => {
            const next = Number(e.target.value);
            audio.current!.currentTime = next;
            setPosition(next);
          }}
        />
        <span className="text-[11px] text-muted" data-testid="audio-time">
          {duration(shown * 1000)}
        </span>
      </div>
    </div>
  );
}
