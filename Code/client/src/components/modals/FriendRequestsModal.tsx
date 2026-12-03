'use client';

import { useThemeColors } from '@/src/hooks/useThemeColors';
import { FaTimes, FaCheck, FaUserFriends } from 'react-icons/fa';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FriendsService } from '@/src/services/friends.service';

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function FriendRequestsModal({ open, onClose }: Props) {
  const colors = useThemeColors();
  const queryClient = useQueryClient();

  // 📥 Fetch friend requests (cached + auto-managed)
  const {
    data: requests = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ['friend-requests'],
    queryFn: FriendsService.getIncomingRequests,
    enabled: open, // only fetch when modal is open
  });

  // ✅ Accept request
  const handleAccept = async (id: number) => {
    try {
      await FriendsService.respondToRequest(id, true);

      // 🔄 refresh data
      queryClient.invalidateQueries({
        queryKey: ['friend-requests'],
      });
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Failed to accept request');
    }
  };

  // ❌ Reject request
  const handleReject = async (id: number) => {
    try {
      await FriendsService.respondToRequest(id, false);

      queryClient.invalidateQueries({
        queryKey: ['friend-requests'],
      });
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Failed to reject request');
    }
  };

  if (!open) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 z-40"
        style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}
      />

      {/* Modal */}
      <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
        <div
          className="w-full max-w-md rounded-xl p-5"
          style={{
            backgroundColor: colors.backgroundAlt,
            boxShadow: colors.shadowChat,
            border: `1px solid ${colors.borderChat}`,
            color: colors.text,
          }}
        >
          {/* Header */}
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2 font-semibold">
              <FaUserFriends />
              Friend Requests
            </div>

            <button onClick={onClose} className="p-2 rounded-full">
              <FaTimes style={{ color: colors.textMuted }} />
            </button>
          </div>

          {/* Loading */}
          {isLoading && (
            <p
              className="text-sm text-center py-6"
              style={{ color: colors.textMuted }}
            >
              Loading requests...
            </p>
          )}

          {/* Error */}
          {error && (
            <p className="text-sm text-center py-6 text-red-500">
              Failed to load requests
            </p>
          )}

          {/* Empty state */}
          {!isLoading && requests.length === 0 && (
            <p
              className="text-sm text-center py-6"
              style={{ color: colors.textMuted }}
            >
              No pending friend requests
            </p>
          )}

          {/* Requests list */}
          <div className="space-y-3 max-h-80 overflow-y-auto">
            {requests.map((req: any) => (
              <div
                key={req.id}
                className="flex items-center justify-between p-3 rounded-lg"
                style={{ border: `1px solid ${colors.borderChat}` }}
              >
                {/* User info */}
                <div>
                  <p className="font-medium">{req.sender.name}</p>
                  <p className="text-xs" style={{ color: colors.textMuted }}>
                    @{req.sender.username}
                  </p>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2">
                  {/* Accept */}
                  <button
                    onClick={() => handleAccept(req.id)}
                    className="p-2 rounded-lg"
                    style={{
                      backgroundColor: colors.primary,
                      color: '#fff',
                    }}
                  >
                    <FaCheck size={12} />
                  </button>

                  {/* Reject */}
                  <button
                    onClick={() => handleReject(req.id)}
                    className="p-2 rounded-lg"
                    style={{
                      border: `1px solid ${colors.borderChat}`,
                      color: colors.textMuted,
                    }}
                  >
                    <FaTimes size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}