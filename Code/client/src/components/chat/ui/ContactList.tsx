'use client';

import { useState } from 'react';
import ContactItem from './ContactItem';
import ContactSearch from './ContactSearch';
import { useThemeColors } from '@/src/hooks/useThemeColors';
import { useQuery } from '@tanstack/react-query';
import { FriendsService } from '@/src/services/friends.service';

// 🧠 simple mock messages generator
const mockMessages = [
  'Hey, how are you?',
  'Let’s catch up later',
  'What’s up?',
  'Are you free today?',
  'Check this out!',
];

function getRandomMessage() {
  return mockMessages[Math.floor(Math.random() * mockMessages.length)];
}

export default function ContactList() {
  const [search, setSearch] = useState('');
  const colors = useThemeColors();

  const {
    data: friends = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ['friends'],
    queryFn: FriendsService.getFriends,
  });

  const enrichedFriends = friends.map((f: any) => ({
    ...f,
    lastMessage: getRandomMessage(),
    time: 'Now',
  }));

  const filtered = enrichedFriends.filter((f: any) =>
    f.name?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div
      style={{
        borderRight: `1px solid ${colors.borderChat}`,
        backgroundColor: colors.backgroundAlt,
      }}
      className="h-full flex flex-col"
    >
      <ContactSearch value={search} onChange={setSearch} />

      {isLoading && (
        <p className="text-sm text-center py-4" style={{ color: colors.textMuted }}>
          Loading friends...
        </p>
      )}

      {error && (
        <p className="text-sm text-center py-4 text-red-500">
          Failed to load friends
        </p>
      )}

      {!isLoading && friends.length === 0 && (
        <p className="text-sm text-center py-4" style={{ color: colors.textMuted }}>
          No friends yet
        </p>
      )}

      <div className="flex-1 overflow-y-auto">
        {filtered.map((friend: any) => (
          <ContactItem
            key={friend.id}
            id={friend.id}
            name={friend.name}
            lastMessage={friend.lastMessage}
            time={friend.time}
          />
        ))}
      </div>
    </div>
  );
}