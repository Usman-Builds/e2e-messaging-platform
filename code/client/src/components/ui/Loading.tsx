"use client";

import { Irish_Grover } from "next/font/google";
import { useEffect, useState } from "react";
import { FaLock } from "react-icons/fa";
import Logo from "./Logo";

const wordmark = Irish_Grover({ subsets: ["latin"], weight: "400" });

const NOTES = [
  "Your messages stay on your devices",
  "Only you hold your keys",
  "Files are locked before they leave",
  "Calls are encrypted too",
];

/** Long enough that a sleeping server is the likely reason. */
const SLOW_AFTER = 8000;

/** The next of the short notes every few seconds, then word of a slow start. */
function useNote() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return seconds * 1000 >= SLOW_AFTER
    ? "The server is waking up. This can take a minute."
    : NOTES[Math.floor(seconds / 3) % NOTES.length];
}

function Note() {
  const note = useNote();
  return (
    <p key={note} className="appear min-h-10 text-sm text-muted">
      {note}
    </p>
  );
}

/** The full-screen wait, and where the app says it could not start. */
export default function Loading({
  label = "Loading",
  failed,
}: {
  label?: string;
  failed?: string;
}) {
  return (
    <div className="wallpaper flex h-dvh w-full flex-col text-fg">
      <div
        role={failed ? "alert" : "status"}
        className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 text-center short:gap-2"
      >
        <Logo size={80} className="drop-shadow-lg short:h-12 short:w-12" />
        <p className={`text-4xl short:text-2xl ${wordmark.className}`}>Privy</p>
        {failed ? (
          <>
            <p className="max-w-sm text-sm">{failed}</p>
            <button className="btn" onClick={() => window.location.reload()}>
              Reload
            </button>
          </>
        ) : (
          <>
            <div
              aria-hidden
              className="h-1 w-48 overflow-hidden rounded-full bg-muted/25"
            >
              <div className="sweep h-full w-2/5 rounded-full bg-accent" />
            </div>
            <p className="text-sm font-medium">{label}</p>
            <Note />
          </>
        )}
      </div>
      <p className="relative flex items-center justify-center gap-2 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-xs text-muted short:pb-2">
        <FaLock size={10} aria-hidden /> End-to-end encrypted
      </p>
    </div>
  );
}
