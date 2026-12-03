"use client";

import { FormEvent, useState } from "react";
import { errorMessage } from "@/src/endpoints/api";
import { AuthService } from "@/src/services/auth.service";
import { notify } from "@/src/utils/toast";

export default function TwoFactorForm({
  challenge,
  onDone,
}: {
  challenge: string;
  onDone: () => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await AuthService.verifyTwoFactor(challenge, code);
      onDone();
    } catch (err) {
      notify.error(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen w-screen items-center justify-center bg-black p-4 text-white">
      <form
        onSubmit={submit}
        className="flex w-full max-w-sm flex-col gap-4 rounded-xl border border-white/10 bg-white/5 p-6"
      >
        <h1 className="text-xl font-semibold">Two-factor code</h1>
        <p className="text-sm text-white/70">
          Enter the code from your authenticator app, or a backup code.
        </p>
        <input
          autoFocus
          autoComplete="one-time-code"
          className="rounded-lg bg-white/10 px-4 py-2 outline-none focus:ring-2 focus:ring-emerald-500"
          value={code}
          onChange={(e) => setCode(e.target.value.trim())}
        />
        <button
          className="rounded-lg bg-emerald-500/80 px-4 py-2 font-semibold hover:bg-emerald-500 disabled:opacity-50"
          disabled={busy || code.length < 6}
        >
          Verify
        </button>
      </form>
    </div>
  );
}
