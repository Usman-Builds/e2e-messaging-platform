"use client";

import { useQuery } from "@tanstack/react-query";
import { useSession } from "../providers/E2EProvider";

/** Shown when the record of everyone's security keys does not add up. */
export default function KeyLogWarning() {
  const { messenger } = useSession();
  const fault = useQuery({
    queryKey: ["keylog"],
    queryFn: async () => (await messenger.keyLog.fault()) ?? null,
    networkMode: "always",
  });
  if (!fault.data) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-[70] flex items-center justify-center gap-4 bg-red-600 px-4 py-2 text-center text-sm text-white"
    >
      <span>{fault.data}</span>
      <button
        className="font-semibold underline touch:py-2"
        onClick={() => messenger.keyLog.dismiss()}
      >
        Dismiss
      </button>
    </div>
  );
}
