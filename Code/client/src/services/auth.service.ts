import apiClient, { API_URL, setToken } from "../endpoints/api";
import { ENDPOINTS } from "../endpoints/endpoints";
import { lockCurrent } from "../lib/messaging/browser";
import type { AuthResult } from "../types/api";

function remember(result: AuthResult) {
  if ("accessToken" in result) setToken(result.accessToken);
  return result;
}

export const AuthService = {
  register: async (data: { name: string; email: string; password: string }) =>
    remember((await apiClient.post(ENDPOINTS.AUTH.REGISTER, data)).data),

  login: async (data: { email: string; password: string }) =>
    remember((await apiClient.post(ENDPOINTS.AUTH.LOGIN, data)).data),

  verifyEmail: async (token: string) =>
    (await apiClient.post(ENDPOINTS.AUTH.VERIFY_EMAIL, { token })).data,

  resendVerification: async (email: string) =>
    (await apiClient.post(ENDPOINTS.AUTH.RESEND_VERIFICATION, { email })).data,

  verifyTwoFactor: async (challengeToken: string, code: string) =>
    remember(
      (
        await apiClient.post(ENDPOINTS.AUTH.TWO_FACTOR("verify"), {
          challengeToken,
          code,
        })
      ).data,
    ),

  setupTwoFactor: async (): Promise<{ secret: string; otpauthUrl: string }> =>
    (await apiClient.post(ENDPOINTS.AUTH.TWO_FACTOR("setup"))).data,

  enableTwoFactor: async (code: string): Promise<{ backupCodes: string[] }> =>
    (await apiClient.post(ENDPOINTS.AUTH.TWO_FACTOR("enable"), { code })).data,

  disableTwoFactor: async (code: string) =>
    (await apiClient.post(ENDPOINTS.AUTH.TWO_FACTOR("disable"), { code })).data,

  googleLogin: () => {
    window.location.href = `${API_URL}${ENDPOINTS.AUTH.GOOGLE}`;
  },

  /** Revokes the session; a full page load then drops all cached data. */
  logout: async () => {
    await apiClient.post(ENDPOINTS.AUTH.LOGOUT).catch(() => undefined);
    setToken(null);
    await lockCurrent().catch(() => undefined);
    window.location.assign("/login");
  },
};
