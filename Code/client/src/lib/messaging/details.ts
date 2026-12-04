/**
 * A group's name, description and picture. The server has none of them: they
 * travel between members' devices as encrypted messages.
 */

export interface GroupDetails {
  name: string;
  description: string;
  /** a small image carried inline, so that showing it contacts no server */
  avatar?: string;
}

export interface StoredDetails extends GroupDetails {
  version: number;
  /** received from an admin, rather than passed on by an ordinary member */
  official: boolean;
  /** devices have joined since we last sent these */
  share?: boolean;
}

export const AVATAR_LIMIT = 40_000;
const PICTURE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

const text = (value: unknown, limit: number) =>
  typeof value === "string" ? value.slice(0, limit) : "";

/** Makes what another member sent safe to keep and show. */
export function cleanDetails(value: Partial<GroupDetails>): GroupDetails {
  const { avatar } = value;
  return {
    name: text(value.name, 80).trim(),
    description: text(value.description, 500),
    // anything but inline image data could make viewers call out to a server
    avatar:
      typeof avatar === "string" &&
      avatar.length <= AVATAR_LIMIT &&
      PICTURE.test(avatar)
        ? avatar
        : undefined,
  };
}

/** Whether details from someone else should replace what we have. */
export function supersedes(
  incoming: { version: number; official: boolean },
  current?: { version: number; official: boolean },
) {
  if (!Number.isSafeInteger(incoming.version)) return false;
  // a newcomer takes what it is given until an admin says otherwise
  if (!current) return true;
  if (!incoming.official) return false;
  return !current.official || incoming.version > current.version;
}
