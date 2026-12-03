"use client";

import { useQuery } from "@tanstack/react-query";
import {
  createContext,
  FormEvent,
  ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { errorMessage } from "@/src/endpoints/api";
import { ChatKeyring } from "@/src/lib/chatKeys";
import {
  createIdentity,
  type Identity,
  type IdentityBackup,
  unlockIdentity,
} from "@/src/lib/crypto";
import { loadIdentity, saveIdentity } from "@/src/lib/keystore";
import { AuthService } from "@/src/services/auth.service";
import { KeysService } from "@/src/services/misc.service";
import type { Me } from "@/src/types/api";
import Loading from "../ui/Loading";

interface Session {
  me: Me;
  keyring: ChatKeyring;
}

const SessionContext = createContext<Session | null>(null);

/** Signed-in user and their unlocked keys. Only available inside the app. */
export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession used outside E2EProvider");
  return session;
}

/** Blocks the app until this device holds the user's private key. */
export default function E2EProvider({
  me,
  children,
}: {
  me: Me;
  children: ReactNode;
}) {
  const [identity, setIdentity] = useState<Identity>();
  const [checked, setChecked] = useState(false);
  const backup = useQuery({
    queryKey: ["identity", me.id],
    queryFn: KeysService.mine,
    staleTime: 0,
    gcTime: 0,
  });

  useEffect(() => {
    if (!backup.data) return;
    const publicKey = backup.data.publicKey;
    void loadIdentity(me.id)
      .catch(() => undefined)
      .then((stored) => {
        // a stored key is stale if the identity was reset elsewhere
        if (stored && stored.publicKey === publicKey) setIdentity(stored);
        setChecked(true);
      });
  }, [backup.data, me.id]);

  const session = useMemo(
    () => identity && { me, keyring: new ChatKeyring(me.id, identity) },
    [identity, me],
  );

  if (backup.isError) {
    return <Loading label="Could not reach the server. Reload to retry." />;
  }
  if (session) {
    return (
      <SessionContext.Provider value={session}>
        {children}
      </SessionContext.Provider>
    );
  }
  if (!backup.data || !checked) return <Loading />;
  return (
    <Unlock
      userId={me.id}
      backup={
        backup.data.publicKey ? (backup.data as IdentityBackup) : undefined
      }
      onReady={setIdentity}
    />
  );
}

function Unlock({
  userId,
  backup,
  onReady,
}: {
  userId: number;
  backup?: IdentityBackup;
  onReady: (identity: Identity) => void;
}) {
  const [resetting, setResetting] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const creating = !backup || resetting;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (creating && passphrase.length < 8) {
      return setError("Use at least 8 characters");
    }
    if (creating && passphrase !== repeat) {
      return setError("The passphrases do not match");
    }
    setBusy(true);
    try {
      let identity: Identity;
      if (creating) {
        const created = await createIdentity(passphrase);
        await KeysService.save(created.backup);
        identity = created.identity;
      } else {
        identity = await unlockIdentity(backup, passphrase).catch(() => {
          throw new Error("Wrong passphrase");
        });
      }
      await saveIdentity(userId, identity);
      onReady(identity);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen w-screen items-center justify-center bg-bg p-4">
      <form
        onSubmit={submit}
        className="flex w-full max-w-sm flex-col gap-3 rounded-xl border border-line bg-panel p-6"
      >
        <h1 className="text-xl font-semibold">
          {creating ? "Set up encryption" : "Unlock your messages"}
        </h1>
        <p className="text-sm text-muted">
          {creating
            ? "Choose an encryption passphrase. It protects your private key and never leaves this device. If you lose it, your old messages cannot be recovered."
            : "Enter your encryption passphrase to read your messages on this device."}
        </p>
        {resetting && (
          <p className="text-sm text-red-500">
            Resetting creates a new key. Messages sent before now will become
            unreadable for you.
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
          {backup ? (
            <button
              type="button"
              className="underline"
              onClick={() => setResetting(!resetting)}
            >
              {resetting ? "Back" : "Forgot passphrase?"}
            </button>
          ) : (
            <span />
          )}
          <button type="button" className="underline" onClick={AuthService.logout}>
            Log out
          </button>
        </div>
      </form>
    </div>
  );
}
