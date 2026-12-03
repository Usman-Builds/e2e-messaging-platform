'use client';

import { useThemeColors } from '@/src/hooks/useThemeColors';
import { useState, useEffect } from 'react';
import { FaTimes, FaUserPlus } from 'react-icons/fa';
import { FriendsService } from '@/src/services/friends.service';

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function AddFriendModal({ open, onClose }: Props) {
  const colors = useThemeColors();
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setUsername('');
      setError('');
    }
  }, [open]);

  const handleSubmit = async () => {
    if (!username.trim()) return;

    try {
      setLoading(true);
      setError('');

      await FriendsService.sendRequest(username.trim());

      setUsername('');
      onClose();
    } catch (err: any) {
      const message =
        err?.response?.data?.message || 'Something went wrong';

      setError(message);
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-40"
        style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}
      />

      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <div
          className="w-full max-w-sm rounded-xl p-5"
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
              <FaUserPlus />
              Add Friend
            </div>

            <button onClick={onClose} className="p-2 rounded-full">
              <FaTimes style={{ color: colors.textMuted }} />
            </button>
          </div>

          {/* Input */}
          <div className="mb-2">
            <label className="text-sm block mb-1" style={{ color: colors.textMuted }}>
              Username
            </label>

            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="john123"
              className="w-full px-3 py-2 rounded-lg bg-transparent outline-none"
              style={{
                border: `1px solid ${colors.borderChat}`,
                color: colors.text,
              }}
            />
          </div>

          {/* Error */}
          {error && (
            <p className="text-sm mb-3 text-red-500">{error}</p>
          )}

          {/* Actions */}
          <div className="flex justify-end gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm"
              style={{ color: colors.textMuted }}
            >
              Cancel
            </button>

            <button
              disabled={!username.trim() || loading}
              onClick={handleSubmit}
              className="px-4 py-2 text-sm rounded-lg font-medium"
              style={{
                backgroundColor: colors.primary,
                color: '#fff',
                opacity: username.trim() && !loading ? 1 : 0.5,
              }}
            >
              {loading ? 'Sending...' : 'Add'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}