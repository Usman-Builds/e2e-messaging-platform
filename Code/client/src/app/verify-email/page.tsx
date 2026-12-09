"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { errorMessage } from "@/src/endpoints/api";
import { AuthService } from "@/src/services/auth.service";

/** Lands here from the link in the sign-up email; the token is in the fragment. */
export default function VerifyEmailPage() {
  const [state, setState] = useState<"working" | "done" | string>("working");

  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get(
      "token",
    );
    // the link is single-purpose: keep it out of history and referrers
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the fragment exists only in the browser
      setState("This link is not complete. Open it again from your email.");
      return;
    }
    AuthService.verifyEmail(token)
      .then(() => setState("done"))
      .catch((err) => setState(errorMessage(err, "Could not confirm")));
  }, []);

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h2 className="text-lg font-semibold">
          {state === "done" ? "Email confirmed" : "Confirming your email"}
        </h2>
        <p className="text-sm text-muted">
          {state === "working"
            ? "One moment."
            : state === "done"
              ? "You can sign in now."
              : state}
        </p>
        <Link href="/login" className="btn text-center">
          Go to sign in
        </Link>
      </div>
    </div>
  );
}
