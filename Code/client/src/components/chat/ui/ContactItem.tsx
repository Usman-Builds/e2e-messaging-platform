'use client';

import { useThemeColors } from '@/src/hooks/useThemeColors';
import Link from 'next/link';
import Avatar from '../../ui/Avatar';

type Props = {
  id: string | number;
  name: string;
  lastMessage?: string;
  time?: string;
  avatar?: string;
};

export default function ContactItem({
  id,
  name,
  lastMessage = 'Start chatting...',
  time = '',
  avatar,
}: Props) {
  const colors = useThemeColors();

  return (
    <Link href={`/chats/${id}`}>
      <div className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:brightness-95 transition">
        <Avatar name={name} src={avatar} />

        <div className="flex-1 min-w-0">
          <p className="font-medium truncate" style={{ color: colors.text }}>
            {name}
          </p>

          <p className="text-sm truncate" style={{ color: colors.textMuted }}>
            {lastMessage}
          </p>
        </div>

        {time && (
          <span className="text-xs" style={{ color: colors.textMuted }}>
            {time}
          </span>
        )}
      </div>
    </Link>
  );
}