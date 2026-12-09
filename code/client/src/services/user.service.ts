import apiClient from "../endpoints/api";
import { ENDPOINTS } from "../endpoints/endpoints";
import type { Me } from "../types/api";

export const UserService = {
  getMe: async (): Promise<Me> =>
    (await apiClient.get(ENDPOINTS.USERS.ME)).data,

  update: async (data: Partial<Me> & { status?: string }): Promise<Me> =>
    (await apiClient.put(ENDPOINTS.USERS.ME, data)).data,

  settings: async (
    section: "profile" | "theme" | "notifications" | "privacy",
    data: Partial<Me>,
  ): Promise<Me> =>
    (await apiClient.put(ENDPOINTS.SETTINGS(section), data)).data,

  changePassword: async (data: {
    currentPassword?: string;
    code?: string;
    newPassword: string;
  }) => (await apiClient.put(ENDPOINTS.USERS.PASSWORD, data)).data,

  checkUsername: async (username: string): Promise<{ available: boolean }> =>
    (
      await apiClient.get(ENDPOINTS.USERS.CHECK_USERNAME, {
        params: { username },
      })
    ).data,

  setUsername: async (username: string): Promise<Me> =>
    (await apiClient.post(ENDPOINTS.USERS.SET_USERNAME, { username })).data,

  /** Needs the password, and the two-factor code if it is on. */
  remove: async (proof: { password?: string; code?: string }) =>
    (await apiClient.delete(ENDPOINTS.USERS.DELETE, { data: proof })).data,
};
