const BASE_URL = process.env.NEXT_PUBLIC_API_URL;

export const ENDPOINTS = {
  // -------------------------
  // AUTH
  // -------------------------
  AUTH: {
    REGISTER: `${BASE_URL}/auth/register`,
    LOGIN: `${BASE_URL}/auth/login`,
    GOOGLE: `${BASE_URL}/auth/google`,
  },

  // -------------------------
  // USERS (JWT Protected)
  // -------------------------
  USERS: {
    ME: `${BASE_URL}/users/me`,
    UPDATE: `${BASE_URL}/users`,
    DELETE: `${BASE_URL}/users`,
    SET_USERNAME: `${BASE_URL}/users/username`,
    CHECK_USERNAME: `${BASE_URL}/users/check-username`,
  },

  // -------------------------
  // FRIENDS (JWT Protected)
  // -------------------------
  FRIENDS: {
    SEND_REQUEST: `${BASE_URL}/friends/request`,
    RESPOND_REQUEST: `${BASE_URL}/friends/respond`,
    LIST: `${BASE_URL}/friends`,
    INCOMING_REQUESTS: `${BASE_URL}/friends/requests`,

    // DELETE friend by ID
    REMOVE: (friendId: number | string) =>
      `${BASE_URL}/friends/${friendId}`,
  },
};