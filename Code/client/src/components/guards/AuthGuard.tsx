"use client";

import { ReactNode, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/src/hooks/useAuth";
import Loading from "../ui/Loading";

export default function AuthGuard({
  children,
  requireUsername = false,
}: {
  children: ReactNode;
  requireUsername?: boolean;
}) {
  const router = useRouter();
  const { user, loading } = useAuth();
  const needsUsername = requireUsername && !!user && !user.isUsername;

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/login");
    else if (needsUsername) router.replace("/username");
  }, [user, loading, needsUsername, router]);

  if (loading) return <Loading label="Checking your sign-in" />;
  if (!user || needsUsername) return <Loading label="Taking you there" />;
  return children;
}
