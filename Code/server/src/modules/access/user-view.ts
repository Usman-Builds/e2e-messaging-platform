import { Prisma, Visibility } from '@prisma/client';

/** Columns needed to build what one user may see of another. */
export const viewableUser = {
  id: true,
  name: true,
  username: true,
  avatar: true,
  bio: true,
  identityKey: true,
  storyKey: true,
  storyKeySignature: true,
  onlineStatus: true,
  lastSeenAt: true,
  lastSeenVisibility: true,
  avatarVisibility: true,
} satisfies Prisma.UserSelect;

export type ViewableUser = Prisma.UserGetPayload<{
  select: typeof viewableUser;
}>;

export interface Relation {
  isSelf: boolean;
  isContact: boolean;
  isBlocked: boolean;
}

export function allowed(visibility: Visibility, relation: Relation) {
  if (relation.isSelf) return true;
  if (relation.isBlocked) return false;
  if (visibility === 'EVERYONE') return true;
  return visibility === 'CONTACTS' && relation.isContact;
}

export function toUserView(
  user: ViewableUser,
  relation: Relation,
  online: boolean,
) {
  const presence =
    relation.isSelf ||
    (user.onlineStatus && relation.isContact && !relation.isBlocked);
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    avatar: allowed(user.avatarVisibility, relation) ? user.avatar : null,
    status: relation.isBlocked ? null : user.bio,
    identityKey: user.identityKey,
    storyKey: user.storyKey,
    storyKeySignature: user.storyKeySignature,
    online: presence && online,
    lastSeenAt:
      user.onlineStatus && allowed(user.lastSeenVisibility, relation)
        ? user.lastSeenAt
        : null,
  };
}

export type UserView = ReturnType<typeof toUserView>;
