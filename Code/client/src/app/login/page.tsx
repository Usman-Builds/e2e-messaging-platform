"use client";

import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { isAxiosError } from "axios";
import { Irish_Grover } from "next/font/google";
import { FcGoogle } from "react-icons/fc";
import { AuthService } from "@/src/services/auth.service";
import PublicPageGuard from "@/src/components/guards/PublicGuard";
import { notify } from "@/src/utils/toast";
import TwoFactorForm from "@/src/components/auth/TwoFactorForm";
import { errorMessage } from "@/src/endpoints/api";
import { finishErasing } from "@/src/lib/messaging/browser";

const irishGrover = Irish_Grover({
  subsets: ["latin"],
  weight: "400",
});

export default function LoginPage() {
  const [form, setForm] = useState({
    email: "",
    password: "",
  });

  const [loading, setLoading] = useState(false);
  const [challenge, setChallenge] = useState<string>();
  // the password was right but the email has not been confirmed
  const [unconfirmed, setUnconfirmed] = useState(false);
  // a removed device may arrive here before it had finished erasing itself
  useEffect(() => {
    void finishErasing();
  }, []);
  // a full load starts with an empty cache for the new session
  const enter = () => window.location.assign("/chats");

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    setForm({
      ...form,
      [e.target.name]: e.target.value,
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const res = await AuthService.login(form);

      if (res.twoFactorRequired) setChallenge(res.challengeToken);
      else enter();
    } catch (err) {
      setUnconfirmed(isAxiosError(err) && err.response?.status === 403);
      notify.error(errorMessage(err, "Invalid credentials"));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = () => {
    AuthService.googleLogin();
  };

  if (challenge) {
    return <TwoFactorForm challenge={challenge} onDone={enter} />;
  }

  return (
    <PublicPageGuard>
      <div className="auth-page">
        {/* Logo */}
        <h1
          className={`text-4xl sm:text-5xl font-bold mb-8 ${irishGrover.className}`}
        >
          Privy
        </h1>

        {/* Login Form */}
        <form
          onSubmit={handleSubmit}
          className="auth-card"
        >
          <input
            name="email"
            type="email"
            placeholder="Email"
            value={form.email}
            onChange={handleChange}
            className="field"
          />

          <input
            name="password"
            type="password"
            placeholder="Password"
            value={form.password}
            onChange={handleChange}
            className="field"
          />

          <button
            type="submit"
            disabled={loading}
            className="btn"
          >
            {loading ? "Logging in..." : "Login"}
          </button>

          {unconfirmed && (
            <button
              type="button"
              className="btn-ghost"
              onClick={async () => {
                await AuthService.resendVerification(form.email).catch(() => undefined);
                notify.success("If that address has an account, a new link is on its way");
              }}
            >
              Send the confirmation link again
            </button>
          )}

          {/* Google Button */}
          <button
            type="button"
            onClick={handleGoogle}
            className="btn-ghost mt-2 flex items-center justify-center gap-2 !text-fg"
          >
            <FcGoogle size={20} />
            Continue with Google
          </button>

          <p className="text-muted text-sm text-center mt-2">
            Don&apos;t have an account?{" "}
            <Link
              href="/register"
              className="font-semibold text-accent hover:underline"
            >
              Register
            </Link>
          </p>
        </form>
      </div>
    </PublicPageGuard>
  );
}
