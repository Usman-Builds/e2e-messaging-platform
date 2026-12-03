import { Prisma } from '@prisma/client';

export const messageInclude = {
  replyTo: true,
  media: { select: { mediaId: true } },
  reactions: { select: { userId: true, emoji: true } },
  receipts: { select: { userId: true, deliveredAt: true, readAt: true } },
  stars: { select: { userId: true } },
} satisfies Prisma.MessageInclude;

export type MessageRow = Prisma.MessageGetPayload<{
  include: typeof messageInclude;
}>;

/** What one participant sees. Receipts are shown to the sender only. */
export function toMessageView(m: MessageRow, viewerId: number) {
  const deleted = !!m.deletedAt;
  const reply = m.replyTo;
  return {
    id: m.id,
    chatId: m.conversationId,
    senderId: m.senderId,
    type: m.type,
    ciphertext: deleted ? null : m.ciphertext,
    iv: deleted ? null : m.iv,
    keyVersion: m.keyVersion,
    replyTo: reply && {
      id: reply.id,
      senderId: reply.senderId,
      type: reply.type,
      ciphertext: reply.deletedAt ? null : reply.ciphertext,
      iv: reply.deletedAt ? null : reply.iv,
      keyVersion: reply.keyVersion,
    },
    forwarded: m.forwarded,
    scheduledFor: m.scheduledFor,
    sentAt: m.sentAt,
    expiresAt: m.expiresAt,
    createdAt: m.createdAt,
    deleted,
    pinned: !!m.pinnedAt,
    starred: m.stars.some((s) => s.userId === viewerId),
    mediaIds: m.media.map((x) => x.mediaId),
    reactions: m.reactions,
    receipts: m.senderId === viewerId ? m.receipts : [],
  };
}

export type MessageView = ReturnType<typeof toMessageView>;
