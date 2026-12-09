"use client";

import { useEffect, useState } from "react";

/** Drawn on this device: the value is never sent anywhere. */
export default function QrCode({ value, label }: { value: string; label: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let current = true;
    // fetched when a code is first shown, not with the app
    void import("qrcode")
      .then(({ toDataURL }) => toDataURL(value, { margin: 2, width: 240 }))
      .then((next) => current && setUrl(next));
    return () => {
      current = false;
    };
  }, [value]);
  if (!url) return <div className="h-[240px] w-[240px]" />;
  // a data URL needs none of next/image's loading
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={label} width={240} height={240} className="rounded-lg" />;
}
