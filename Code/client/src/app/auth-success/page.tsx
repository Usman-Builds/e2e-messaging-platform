"use client";

import { useEffect, useState } from "react";
import TwoFactorForm from "@/src/components/auth/TwoFactorForm";
import Loading from "@/src/components/ui/Loading";
import { setToken } from "@/src/endpoints/api";

/** Lands here after Google sign-in; the result arrives in the URL fragment. */
export default function AuthSuccessPage() {
  const [challenge, setChallenge] = useState<string>();
  // a full load starts with an empty cache for the new session
  const done = () => window.location.replace("/chats");

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const token = params.get("token");
    const pending = params.get("challenge");
    if (!token && !pending) {
      // already consumed, or opened directly
      const timer = setTimeout(() => window.location.replace("/login"), 100);
      return () => clearTimeout(timer);
    }
    window.history.replaceState(null, "", window.location.pathname);
    if (token) {
      setToken(token);
      done();
    } else {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the fragment exists only in the browser
      setChallenge(pending!);
    }
  }, []);

  if (challenge) return <TwoFactorForm challenge={challenge} onDone={done} />;
  return <Loading label="Signing you in" />;
}
