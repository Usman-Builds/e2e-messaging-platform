"use client";

import { useQuery } from "@tanstack/react-query";
import { getToken } from "../endpoints/api";
import { UserService } from "../services/user.service";

/** The signed-in user, or null. */
export function useAuth() {
  const { data, isPending } = useQuery({
    queryKey: ["me"],
    queryFn: async () => (getToken() ? UserService.getMe() : null),
    retry: false,
    staleTime: 30_000,
  });
  return { user: data ?? null, loading: isPending };
}
