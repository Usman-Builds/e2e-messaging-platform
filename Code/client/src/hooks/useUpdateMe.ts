"use client";

import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { errorMessage } from "../endpoints/api";
import { UserService } from "../services/user.service";
import type { Me } from "../types/api";

/** Saves a settings section and refreshes the cached user. */
export function useUpdateMe() {
  const client = useQueryClient();
  return async (
    section: "profile" | "notifications" | "privacy",
    data: Partial<Me>,
    done?: string,
  ) => {
    try {
      client.setQueryData(["me"], await UserService.settings(section, data));
      if (done) toast.success(done);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
}
