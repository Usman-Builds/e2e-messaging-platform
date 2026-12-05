"use client";

import { ReactNode, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/src/hooks/useAuth";
import Loading from "../ui/Loading";

export default function PublicPageGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (user) router.replace(user.isUsername ? "/chats" : "/username");
  }, [user, router]);

  if (loading) return <Loading label="Getting things ready" />;
  if (user) return <Loading label="Opening your chats" />;
  return children;
}
