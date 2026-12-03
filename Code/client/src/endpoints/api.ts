import axios from "axios";

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export const getToken = () =>
  typeof window === "undefined" ? null : localStorage.getItem("access_token");

export function setToken(token: string | null) {
  if (token) localStorage.setItem("access_token", token);
  else localStorage.removeItem("access_token");
}

const apiClient = axios.create({ baseURL: API_URL, timeout: 30000 });

apiClient.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiClient.interceptors.response.use(
  (res) => res,
  (err) => {
    // An expired or revoked session sends the user back to sign in.
    if (err.response?.status === 401 && getToken()) {
      const url: string = err.config?.url ?? "";
      if (!url.startsWith("/auth/")) {
        setToken(null);
        window.location.assign("/login");
      }
    }
    return Promise.reject(err);
  },
);

/** The server's error message, or `fallback`. */
export function errorMessage(err: unknown, fallback = "Something went wrong") {
  if (axios.isAxiosError(err)) {
    const message = err.response?.data?.message;
    if (Array.isArray(message)) return message.join(", ");
    if (typeof message === "string") return message;
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

export default apiClient;
