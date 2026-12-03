'use client';

import ChatHeader from '@/src/components/chat/ui/ChatHeader';
import ChatInput from '@/src/components/chat/ui/ChatInput';
import MessageList from '@/src/components/chat/ui/MessageList';
import { useQuery } from '@tanstack/react-query';
import { FriendsService } from '@/src/services/friends.service';
import { use } from 'react';

export default function ChatPage({
  params,
}: {
  params: Promise<{ chatId: string }>;
}) {
  // 🔥 unwrap params (Next.js requirement)
  const { chatId } = use(params);

  const { data: friends = [] } = useQuery({
    queryKey: ['friends'],
    queryFn: FriendsService.getFriends,
  });

  const friend = friends.find((f: any) => String(f.id) === chatId);

  if (!friend) {
    return (
      <>
        <ChatHeader name="Loading..." />
        <MessageList />
        <ChatInput />
      </>
    );
  }

  return (
    <>
      <ChatHeader name={friend.name} />
      <MessageList />
      <ChatInput />
    </>
  );
}