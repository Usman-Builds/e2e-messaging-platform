"use client";

import { useQuery } from "@tanstack/react-query";
import { getToken } from "../endpoints/api";
import { UserService } from "../services/user.service";

/**
 * The signed-in user, or null. When the server cannot be reached the account is
 * not signed out: `unreachable` says so, and the request is repeated until it
 * is answered.
 */
export function useAuth() {
  const { data, isPending, errorUpdateCount } = useQuery({
    queryKey: ["me"],
    queryFn: async () => (getToken() ? UserService.getMe() : null),
    retry: false,
    staleTime: 30_000,
    refetchInterval: (query) =>
      query.state.errorUpdateCount > 0 && !query.state.data ? 4000 : false,
  });
  const failed = errorUpdateCount > 0 && data === undefined;
  return {
    user: data ?? null,
    // a retry after a failure is not a first look
    loading: isPending && !failed,
    unreachable: failed && !!getToken(),
  };
}
