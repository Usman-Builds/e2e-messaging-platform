"use client";

import { useEffect, useRef, useState } from "react";

/** Reads one QR code from the camera. Frames are decoded here and discarded. */
export default function QrScanner({ onRead }: { onRead: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const read = useRef(onRead);
  useEffect(() => {
    read.current = onRead;
  }, [onRead]);

  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const stop = () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    let jsQR: typeof import("jsqr").default;
    const scan = () => {
      const source = video.current;
      if (!source?.videoWidth) return;
      canvas.width = source.videoWidth;
      canvas.height = source.videoHeight;
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(source, 0, 0);
      const frame = context.getImageData(0, 0, canvas.width, canvas.height);
      const found = jsQR(frame.data, frame.width, frame.height);
      if (found?.data) {
        stop();
        read.current(found.data);
      }
    };
    void (async () => {
      try {
        // fetched when scanning starts, not with the app
        jsQR = (await import("jsqr")).default;
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        // closed while the permission prompt was open
        if (stopped) return stop();
        video.current!.srcObject = stream;
        timer = setInterval(scan, 250);
      } catch {
        setError("The camera is not available. Type the code instead.");
      }
    })();
    return stop;
  }, []);

  if (error) return <p className="text-sm text-red-500">{error}</p>;
  return (
    <video
      ref={video}
      autoPlay
      playsInline
      muted
      className="w-full rounded-lg bg-black"
    />
  );
}
