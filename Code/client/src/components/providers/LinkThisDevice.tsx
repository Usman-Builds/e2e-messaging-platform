"use client";

import { useEffect, useState } from "react";
import { errorMessage } from "@/src/endpoints/api";
import { createLocal, type Local, unlockLocal } from "@/src/lib/messaging/browser";
import { writeHistory } from "@/src/lib/messaging/history";
import type { ServerApi, ServerIdentity } from "@/src/lib/messaging/http";
import { qrText, requestLink } from "@/src/lib/messaging/link";
import { historyTransfer } from "@/src/lib/media";
import { createDevice } from "@/src/lib/mls/conversation";
import QrCode from "../ui/QrCode";

/** Shows a code and waits for a device the user already trusts to approve it. */
export default function LinkThisDevice({
  api,
  userId,
  identity,
  onReady,
}: {
  api: ServerApi;
  userId: number;
  identity: ServerIdentity;
  onReady: (local: Local) => Promise<void>;
}) {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let cancel: (() => Promise<unknown>) | undefined;
    const fail = (err: unknown) => {
      if (stopped) return;
      setError(errorMessage(err));
      setStatus("");
      setCode("");
    };

    void (async () => {
      const request = await requestLink(api, userId);
      if (stopped) return void request.cancel().catch(() => undefined);
      cancel = request.cancel;
      setCode(request.code);
      const wait = async () => {
        const grant = await request.poll(identity.identityKey!);
        if (stopped) return;
        if (!grant) {
          timer = setTimeout(() => void wait().catch(fail), 2000);
          return;
        }
        cancel = undefined;
        setStatus("Approved. Copying your messages...");
        const local =
          (await unlockLocal(userId, grant.account)) ??
          (await createLocal(await createDevice(grant.account, userId)));
        const files = historyTransfer(userId);
        for (const part of grant.history) {
          const data = await files.fetch(part);
          await writeHistory(local.vault, new TextDecoder().decode(data));
        }
        await onReady(local);
      };
      await wait();
    })().catch(fail);

    return () => {
      stopped = true;
      clearTimeout(timer);
      void cancel?.().catch(() => undefined);
    };
  }, [api, userId, identity.identityKey, onReady, attempt]);

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <p className="text-sm text-muted">
        On a device where you are already signed in, open Settings, then Linked
        devices, then Link a device. Scan this or type the code.
      </p>
      {code && (
        <>
          <QrCode value={qrText(code)} label="Linking code" />
          <p className="font-mono text-sm" data-testid="link-code">
            {code}
          </p>
          <p className="text-xs text-muted">
            Show it only to your own devices. It expires after 10 minutes.
          </p>
        </>
      )}
      {status && <p className="text-sm">{status}</p>}
      {error && (
        <>
          <p className="text-sm text-red-500">{error}</p>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              setError("");
              setAttempt(attempt + 1);
            }}
          >
            New code
          </button>
        </>
      )}
    </div>
  );
}
