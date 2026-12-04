"use client";

import { useEffect, useRef } from "react";
import { FaMicrophone, FaMicrophoneSlash } from "react-icons/fa";

/** A live bar showing what the chosen microphone is picking up. */
export default function MicLevel({
  stream,
  muted,
}: {
  stream: MediaStream;
  muted: boolean;
}) {
  const meter = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!stream.getAudioTracks().length) return;
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let frame = 0;
    const draw = () => {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(
        samples.reduce((sum, s) => sum + s * s, 0) / samples.length,
      );
      // speech sits well below full scale, so stretch the quiet end
      const level = Math.min(100, Math.round(Math.sqrt(rms) * 180));
      // written straight to the DOM to avoid re-rendering the call every frame
      if (bar.current) bar.current.style.width = `${level}%`;
      meter.current?.setAttribute("aria-valuenow", String(level));
      frame = requestAnimationFrame(draw);
    };
    void context.resume();
    draw();
    return () => {
      cancelAnimationFrame(frame);
      void context.close();
    };
  }, [stream]);

  return (
    <div className="flex items-center gap-2 text-white/70">
      {muted ? <FaMicrophoneSlash size={12} /> : <FaMicrophone size={12} />}
      <div
        ref={meter}
        role="meter"
        aria-label="Microphone level"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={0}
        className="h-1.5 w-28 overflow-hidden rounded-full bg-white/20"
      >
        <div ref={bar} className="h-full w-0 rounded-full bg-[#00a884]" />
      </div>
    </div>
  );
}
