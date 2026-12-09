"use client";

import { useQueryClient } from "@tanstack/react-query";
import { FormEvent, useState } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { setToken } from "@/src/endpoints/api";
import { wipeLocal } from "@/src/lib/messaging/browser";
import { AuthService } from "@/src/services/auth.service";
import { UserService } from "@/src/services/user.service";
import { useSession } from "../../providers/E2EProvider";
import { ask } from "../../ui/Confirm";

function Password() {
  const { me } = useSession();
  const client = useQueryClient();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [code, setCode] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await UserService.changePassword({
        currentPassword: current || undefined,
        code: code || undefined,
        newPassword: next,
      });
      setCurrent("");
      setNext("");
      setCode("");
      toast.success("Password updated. Other devices were signed out.");
      await client.invalidateQueries({ queryKey: ["me"] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-lg border border-line p-4"
    >
      <h2 className="font-semibold">
        {me.hasPassword ? "Change password" : "Set a password"}
      </h2>
      {me.hasPassword && (
        <input
          type="password"
          className="field"
          placeholder="Current password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
      )}
      {me.twoFactorEnabled && (
        <input
          className="field"
          placeholder="Two-factor code"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      )}
      <input
        type="password"
        className="field"
        placeholder="New password (8+ characters)"
        autoComplete="new-password"
        value={next}
        onChange={(e) => setNext(e.target.value)}
      />
      <button className="btn self-start" disabled={next.length < 8}>
        Save password
      </button>
    </form>
  );
}

function TwoFactor() {
  const { me } = useSession();
  const client = useQueryClient();
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string }>();
  const [backupCodes, setBackupCodes] = useState<string[]>();
  const [code, setCode] = useState("");

  const run = async (work: () => Promise<void>) => {
    try {
      await work();
      setCode("");
      await client.invalidateQueries({ queryKey: ["me"] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const confirm = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (me.twoFactorEnabled) {
        await AuthService.disableTwoFactor(code);
        setBackupCodes(undefined);
        toast.success("Two-factor authentication is off");
      } else {
        setBackupCodes((await AuthService.enableTwoFactor(code)).backupCodes);
        setSetup(undefined);
      }
    });
  };

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-line p-4">
      <h2 className="font-semibold">Two-factor authentication</h2>
      <p className="text-sm text-muted">
        {me.twoFactorEnabled
          ? "On. Enter a code to turn it off."
          : "Require a code from an authenticator app when you sign in."}
      </p>
      {!me.twoFactorEnabled && !setup && (
        <button
          className="btn self-start"
          onClick={() =>
            run(async () => setSetup(await AuthService.setupTwoFactor()))
          }
        >
          Set up
        </button>
      )}
      {setup && (
        <div className="text-sm">
          <p>Add this key to your authenticator app:</p>
          <p className="break-all font-mono">{setup.secret}</p>
          <a className="text-accent underline" href={setup.otpauthUrl}>
            Open in authenticator
          </a>
        </div>
      )}
      {(setup || me.twoFactorEnabled) && (
        <form onSubmit={confirm} className="flex gap-2">
          <input
            className="field"
            inputMode="numeric"
            placeholder="Code"
            value={code}
            onChange={(e) => setCode(e.target.value.trim())}
          />
          <button className="btn" disabled={code.length < 6}>
            {me.twoFactorEnabled ? "Turn off" : "Turn on"}
          </button>
        </form>
      )}
      {backupCodes && (
        <div className="rounded-lg border border-accent p-3 text-sm">
          <p>
            Save these backup codes now. Each works once and they will not be
            shown again.
          </p>
          <p className="mt-2 grid grid-cols-2 gap-1 font-mono">
            {backupCodes.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </p>
        </div>
      )}
    </section>
  );
}

function Danger() {
  const { me } = useSession();

  const erase = async () => {
    const sure = await ask({
      title: "Log out and erase this device?",
      message: "Its messages and keys are removed.",
      action: "Erase",
      danger: true,
    });
    if (!sure) return;
    await wipeLocal(me.id);
    await AuthService.logout();
  };

  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");

  const remove = async (e: FormEvent) => {
    e.preventDefault();
    const sure = await ask({
      title: "Delete your account?",
      message: "It is deleted permanently. This cannot be undone.",
      action: "Delete account",
      danger: true,
    });
    if (!sure) return;
    try {
      await UserService.remove({
        password: password || undefined,
        code: code || undefined,
      });
      await wipeLocal(me.id);
      // the session went with the account, so there is nothing to revoke
      setToken(null);
      window.location.assign("/login");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-line p-4">
      <h2 className="font-semibold">This device and account</h2>
      <p className="text-sm text-muted">
        Logging out locks the messages on this device until you enter your
        passphrase again. On a shared computer, erase them instead.
      </p>
      <button className="btn-ghost self-start" onClick={erase}>
        Log out and erase this device
      </button>
      {deleting ? (
        <form onSubmit={remove} className="flex flex-col gap-2">
          <p className="text-sm text-muted">
            Confirm it is you. If you signed in with Google and have no
            password, sign in again first.
          </p>
          {me.hasPassword && (
            <input
              type="password"
              className="field"
              placeholder="Password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
          {me.twoFactorEnabled && (
            <input
              className="field"
              placeholder="Two-factor code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          )}
          <div className="flex gap-2">
            <button className="btn-danger">Delete account</button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setDeleting(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button className="btn-danger self-start" onClick={() => setDeleting(true)}>
          Delete account
        </button>
      )}
    </section>
  );
}

export default function SecuritySettings() {
  return (
    <>
      <Password />
      <TwoFactor />
      <Danger />
    </>
  );
}
