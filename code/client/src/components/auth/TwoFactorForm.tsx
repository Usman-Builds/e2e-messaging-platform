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
    <div className="auth-page">
      <form
        onSubmit={submit}
        className="auth-card"
      >
        <h1 className="text-xl font-semibold">Two-factor code</h1>
        <p className="text-sm text-muted">
          Enter the code from your authenticator app, or a backup code.
        </p>
        <input
          autoFocus
          autoComplete="one-time-code"
          className="field"
          value={code}
          onChange={(e) => setCode(e.target.value.trim())}
        />
        <button
          className="btn"
          disabled={busy || code.length < 6}
        >
          Verify
        </button>
      </form>
    </div>
  );
}
