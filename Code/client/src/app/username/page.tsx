'use client';

import { FormEvent, useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "@/src/endpoints/api";
import { useRouter } from "next/navigation";
import { Irish_Grover } from "next/font/google";
import { UserService } from "@/src/services/user.service";
import AuthGuard from "@/src/components/guards/AuthGuard";
import toast from "react-hot-toast";
import { notify } from "@/src/utils/toast";

const irishGrover = Irish_Grover({
  subsets: ["latin"],
  weight: "400",
});

export default function UsernamePage() {
  const router = useRouter();
  const client = useQueryClient();

  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);

  // 🔍 check username availability (debounced)
  useEffect(() => {
    if (username.length < 3) return;

    const timeout = setTimeout(async () => {
      try {
        setChecking(true);
        const res = await UserService.checkUsername(username);
        setAvailable(res.available);
      } catch {
        setAvailable(null);
      } finally {
        setChecking(false);
      }
    }, 500);

    return () => clearTimeout(timeout);
  }, [username]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    if (!available) return;

    setLoading(true);

    try {
      client.setQueryData(["me"], await UserService.setUsername(username));
      toast.success("Username set successfully");
      router.push("/chats");
    } catch (err) {
      notify.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    // signed in, but a username is not required yet
    <AuthGuard>
      <div className="auth-page">
        <h1 className={`text-4xl sm:text-5xl font-bold mb-8 ${irishGrover.className}`}>
          Privy
        </h1>

        <form
          onSubmit={handleSubmit}
          className="auth-card"
        >
          <h2 className="text-xl font-semibold text-center mb-2">
            Choose your username
          </h2>

          <input
            type="text"
            placeholder="username"
            value={username}
            onChange={(e) => {
              setUsername(e.target.value.toLowerCase());
              setAvailable(null);
            }}
            className="field"
          />

          {/* 🔥 Availability feedback */}
          {username.length >= 3 && (
            <p className="text-sm text-center">
              {checking && <span className="text-muted">Checking...</span>}
              {!checking && available === true && (
                <span className="text-accent">Username available</span>
              )}
              {!checking && available === false && (
                <span className="text-red-500">Username already taken</span>
              )}
            </p>
          )}

          <button
            type="submit"
            disabled={loading || !available}
            className="btn"
          >
            {loading ? "Saving..." : "Continue"}
          </button>

          <p className="text-muted text-xs text-center">
            You can change this later in your profile
          </p>
        </form>
      </div>
    </AuthGuard>
  );
}