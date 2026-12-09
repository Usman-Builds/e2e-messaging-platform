"use client";

import { useQuery } from "@tanstack/react-query";
import {
  createContext,
  FormEvent,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import apiClient, { errorMessage } from "@/src/endpoints/api";
import { httpStatus } from "@/src/lib/messaging/api";
import {
  createLocal,
  crossTabLock,
  deviceName,
  type Local,
  openLocal,
  unlockLocal,
  wipeLocal,
} from "@/src/lib/messaging/browser";
import { Messenger } from "@/src/lib/messaging/engine";
import { serverApi, type ServerIdentity } from "@/src/lib/messaging/http";
import { createIdentity, recoverIdentity } from "@/src/lib/messaging/setup";
import { base64 } from "@/src/lib/mls/encoding";
import { AuthService } from "@/src/services/auth.service";
import type { Me } from "@/src/types/api";
import Loading from "../ui/Loading";
import LinkThisDevice from "./LinkThisDevice";

export const server = serverApi(
  async (method, url, data) =>
    (await apiClient.request({ method, url, data })).data,
);

interface Session {
  me: Me;
  messenger: Messenger;
}

const SessionContext = createContext<Session | null>(null);

/** Signed-in user and this device's messenger. Only available inside the app. */
export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession used outside E2EProvider");
  return session;
}

async function startMessenger({ vault, device }: Local) {
  const messenger = new Messenger(server.delivery, vault, device, {
    // RealtimeProvider says when something has changed
    freshFor: 60_000,
    lock: crossTabLock(device.userId),
    onError: (error) => console.warn("Messaging:", error),
  });
  await messenger.start(deviceName());
  return messenger;
}

/** Blocks the app until this device holds the account key. */
export default function E2EProvider({
  me,
  children,
}: {
  me: Me;
  children: ReactNode;
}) {
  const [messenger, setMessenger] = useState<Messenger>();
  const [locked, setLocked] = useState(false);
  const [failed, setFailed] = useState("");
  const identity = useQuery({
    queryKey: ["identity", me.id],
    queryFn: server.identity,
    staleTime: Infinity,
    gcTime: 0,
    // the answer is only needed to start, and is asked again until it comes
    refetchInterval: (query) =>
      query.state.errorUpdateCount > 0 && !query.state.data ? 4000 : false,
  });

  const start = useCallback(
    async (local: Local) => {
      try {
        setMessenger(await startMessenger(local));
      } catch (err) {
        // removed from the account: nothing stored here may be used again
        if (httpStatus(err) === 403) {
          await wipeLocal(me.id);
          setLocked(true);
        } else {
          setFailed(errorMessage(err));
        }
      }
    },
    [me.id],
  );

  const published = identity.data?.identityKey;
  useEffect(() => {
    if (published === undefined) return;
    let cancelled = false;
    void openLocal(me.id)
      .catch(() => undefined)
      .then((local) => {
        if (cancelled) return;
        // a device is useless once the account key it belongs to is replaced
        if (local && base64(local.device.account.publicKey) === published) {
          return start(local);
        }
        setLocked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [published, me.id, start]);

  const session = useMemo(
    () => messenger && { me, messenger },
    [messenger, me],
  );

  // once running, a failed refresh of the keys must not take the app away
  if (!session && ((identity.errorUpdateCount > 0 && !identity.data) || failed)) {
    return (
      <Loading failed={failed || "Could not reach the server. Reload to retry."} />
    );
  }
  if (session) {
    return (
      <SessionContext.Provider value={session}>
        {children}
      </SessionContext.Provider>
    );
  }
  if (!identity.data) return <Loading label="Fetching your keys" />;
  if (!locked) return <Loading label="Unlocking your messages" />;
  return <Unlock userId={me.id} identity={identity.data} onReady={start} />;
}

function Unlock({
  userId,
  identity,
  onReady,
}: {
  userId: number;
  identity: ServerIdentity;
  onReady: (local: Local) => Promise<void>;
}) {
  const [resetting, setResetting] = useState(false);
  // an existing account is joined from a trusted device unless asked otherwise
  const [linking, setLinking] = useState(!!identity.identityKey);
  const [passphrase, setPassphrase] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const exists = !!identity.identityKey;
  const creating = !exists || resetting;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (creating && passphrase.length < 12) {
      return setError(
        "Use at least 12 characters. Several unrelated words work well.",
      );
    }
    if (creating && passphrase !== repeat) {
      return setError("The passphrases do not match");
    }
    setBusy(true);
    try {
      let local: Local;
      if (creating) {
        local = await createLocal(
          await createIdentity(server, userId, passphrase),
        );
      } else {
        const device = await recoverIdentity(identity, userId, passphrase);
        // this browser may already hold a device and its messages
        local =
          (await unlockLocal(userId, device.account)) ??
          (await createLocal(device));
      }
      await onReady(local);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  if (linking) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <h1 className="text-xl font-semibold">Link this device</h1>
          <LinkThisDevice
            api={server}
            userId={userId}
            identity={identity}
            onReady={onReady}
          />
          <div className="flex justify-between text-sm text-muted">
            <button
              type="button"
              className="underline touch:py-2"
              onClick={() => setLinking(false)}
            >
              Use my passphrase instead
            </button>
            <button type="button" className="underline touch:py-2" onClick={AuthService.logout}>
              Log out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <form onSubmit={submit} className="auth-card">
        <h1 className="text-xl font-semibold">
          {creating ? "Set up encryption" : "Unlock your messages"}
        </h1>
        <p className="text-sm text-muted">
          {creating
            ? "Choose an encryption passphrase. It protects your account key, and a stored copy of that key is sealed with it, so make it long: 12 characters or more. If you lose it, nobody can recover it."
            : "Enter your encryption passphrase to use your account on this device. Earlier messages come across only when you link from another device."}
        </p>
        {exists && !resetting && (
          <button
            type="button"
            className="text-sm underline touch:py-2"
            onClick={() => setLinking(true)}
          >
            Link from another device instead
          </button>
        )}
        {resetting && (
          <p className="text-sm text-red-500">
            Resetting creates a new account key, removes your other devices and
            warns your contacts.
          </p>
        )}
        <input
          type="password"
          autoFocus
          className="field"
          placeholder="Encryption passphrase"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
        />
        {creating && (
          <input
            type="password"
            className="field"
            placeholder="Repeat passphrase"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
          />
        )}
        {error && <p className="text-sm text-red-500">{error}</p>}
        <button className="btn" disabled={busy || !passphrase}>
          {busy ? "Working..." : creating ? "Create keys" : "Unlock"}
        </button>
        <div className="flex justify-between text-sm text-muted">
          {exists ? (
            <button
              type="button"
              className="underline touch:py-2"
              onClick={() => setResetting(!resetting)}
            >
              {resetting ? "Back" : "Forgot passphrase?"}
            </button>
          ) : (
            <span />
          )}
          <button type="button" className="underline touch:py-2" onClick={AuthService.logout}>
            Log out
          </button>
        </div>
      </form>
    </div>
  );
}
