"use client";

import { ChangeEvent, FormEvent, useState } from "react";
import Link from "next/link";
import { Irish_Grover } from "next/font/google";
import { FcGoogle } from "react-icons/fc";
import { AuthService } from "@/src/services/auth.service";
import PublicPageGuard from "@/src/components/guards/PublicGuard";
import { notify } from "@/src/utils/toast";
import { errorMessage } from "@/src/endpoints/api";

const irishGrover = Irish_Grover({
  subsets: ["latin"],
  weight: "400",
});

export default function RegisterPage() {
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
  });

  const [loading, setLoading] = useState(false);
  const [waiting, setWaiting] = useState(false);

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
      const res = await AuthService.register(form);
      if ("verificationRequired" in res) setWaiting(true);
      else window.location.assign("/username");
    } catch (err) {
      notify.error(errorMessage(err, "Registration failed"));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = () => {
    AuthService.googleLogin();
  };

  if (waiting) {
    return (
      <div className="auth-page">
        <form className="auth-card" onSubmit={(e) => e.preventDefault()}>
          <h2 className="text-lg font-semibold">Check your email</h2>
          <p className="text-sm text-muted">
            If {form.email} can receive mail, a link to confirm it is on its way.
            Open it, then sign in.
          </p>
          <Link href="/login" className="btn text-center">
            Go to sign in
          </Link>
        </form>
      </div>
    );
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

        {/* Register Form */}
        <form
          onSubmit={handleSubmit}
          className="auth-card"
        >
          <input
            name="name"
            type="text"
            placeholder="Name"
            value={form.name}
            onChange={handleChange}
            className="field"
          />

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
            placeholder="Password (8+ characters)"
            minLength={8}
            value={form.password}
            onChange={handleChange}
            className="field"
          />

          <button
            type="submit"
            disabled={loading}
            className="btn"
          >
            {loading ? "Registering..." : "Register"}
          </button>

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
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-semibold text-accent hover:underline"
            >
              Login
            </Link>
          </p>
        </form>
      </div>
    </PublicPageGuard>
  );
}
