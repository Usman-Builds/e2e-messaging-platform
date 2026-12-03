import apiClient from "../endpoints/api";
import { ENDPOINTS } from "../endpoints/endpoints";

export const FriendsService = {
  // 📩 Send friend request
  sendRequest: async (receiverUsername: string) => {
    const res = await apiClient.post(ENDPOINTS.FRIENDS.SEND_REQUEST, {
      receiverUsername,
    });
    return res.data;
  },

  // ✅ Accept / Reject request
  respondToRequest: async (requestId: number, accept: boolean) => {
    const res = await apiClient.post(ENDPOINTS.FRIENDS.RESPOND_REQUEST, {
      requestId,
      accept,
    });
    return res.data;
  },

  // 👥 Get friends list
  getFriends: async () => {
    const res = await apiClient.get(ENDPOINTS.FRIENDS.LIST);
    return res.data;
  },

  // 📥 Get incoming friend requests
  getIncomingRequests: async () => {
    const res = await apiClient.get(ENDPOINTS.FRIENDS.INCOMING_REQUESTS);
    return res.data;
  },

  // ❌ Remove friend
  removeFriend: async (friendId: number) => {
    const res = await apiClient.delete(
      ENDPOINTS.FRIENDS.REMOVE(friendId)
    );
    return res.data;
  },
};