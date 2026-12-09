"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { FaCheckCircle } from "react-icons/fa";
import toast from "react-hot-toast";
import { checkSafetyQr, safetyQr } from "@/src/lib/messaging/trust";
import { base64 } from "@/src/lib/mls/encoding";
import type { UserView } from "@/src/types/api";
import { useSession } from "../providers/E2EProvider";
import QrCode from "../ui/QrCode";
import QrScanner from "../ui/QrScanner";

/** Safety numbers, and marking a contact verified once they have matched. */
export default function VerifyContact({ peer }: { peer: UserView }) {
  const { me, messenger } = useSession();
  const [showing, setShowing] = useState<"code" | "scan">();
  const safety = useQuery({
    queryKey: ["safety", peer.id, peer.identityKey],
    queryFn: async () => {
      if (peer.identityKey) {
        await messenger.trust.see(peer.id, peer.identityKey);
      }
      const mine = base64(messenger.device.account.publicKey);
      return {
        number: (await messenger.trust.safetyNumber(mine, peer.id)) ?? null,
        verified: !!(await messenger.trust.get(peer.id))?.verified,
      };
    },
    networkMode: "always",
    retry: false,
  });

  if (safety.isError) {
    return (
      <p className="text-sm text-red-500" role="alert">
        {safety.error.message}
      </p>
    );
  }
  const number = safety.data?.number;
  const verified = safety.data?.verified;

  const mark = async (value: boolean) => {
    await messenger.trust.verify(peer.id, value);
    await safety.refetch();
  };

  const scanned = (text: string) => {
    setShowing(undefined);
    const result = checkSafetyQr(text, peer.id, number!);
    if (result === "match") {
      void mark(true);
      toast.success(`${peer.name} is verified`);
    } else if (result === "mismatch") {
      void mark(false);
      toast.error(
        "The codes do not match. Someone may be intercepting this chat.",
        { duration: 10000 },
      );
    } else {
      toast.error(`That is not the code from ${peer.name}'s screen`);
    }
  };

  if (!number) {
    return (
      <p className="text-sm text-muted">
        Your contact has not set up encryption yet
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line p-3">
      {verified && (
        <p className="flex items-center gap-2 text-sm text-accent">
          <FaCheckCircle /> Verified
        </p>
      )}
      <p className="text-xs text-muted">
        Safety number. Compare it with {peer.name} in person or on a call; if it
        matches, your chat is not being intercepted.
      </p>
      <p className="font-mono text-sm" data-testid="safety-number">
        {number}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button
          className="btn-ghost !px-2"
          onClick={() => setShowing(showing === "code" ? undefined : "code")}
        >
          {showing === "code" ? "Hide my code" : "Show my code"}
        </button>
        <button
          className="btn-ghost !px-2"
          onClick={() => setShowing(showing === "scan" ? undefined : "scan")}
        >
          {showing === "scan" ? "Stop scanning" : "Scan their code"}
        </button>
        <button
          className={`col-span-2 ${verified ? "btn-ghost" : "btn"}`}
          onClick={() => mark(!verified)}
        >
          {verified ? "Remove verification" : "Mark as verified"}
        </button>
      </div>
      {showing === "code" && (
        <div className="self-center">
          <QrCode value={safetyQr(me.id, number)} label="My safety code" />
        </div>
      )}
      {showing === "scan" && <QrScanner onRead={scanned} />}
      <p className="text-xs text-muted">
        Once verified, a changed key is refused until you approve it.
      </p>
    </div>
  );
}
