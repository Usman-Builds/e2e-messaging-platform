import { toUserView, ViewableUser } from './user-view';

const user: ViewableUser = {
  id: 2,
  name: 'Bo',
  username: 'bo',
  avatar: 'https://example.com/a.png',
  bio: 'hi',
  identityKey: null,
  storyKey: null,
  storyKeySignature: null,
  onlineStatus: true,
  lastSeenAt: new Date(0),
  lastSeenVisibility: 'CONTACTS',
  avatarVisibility: 'EVERYONE',
};
const stranger = { isSelf: false, isContact: false, isBlocked: false };
const contact = { ...stranger, isContact: true };

describe('toUserView', () => {
  it('shows presence to contacts only', () => {
    expect(toUserView(user, contact, true).online).toBe(true);
    expect(toUserView(user, stranger, true).online).toBe(false);
    expect(toUserView(user, stranger, true).lastSeenAt).toBeNull();
  });

  it('hides presence when online status is off', () => {
    const view = toUserView({ ...user, onlineStatus: false }, contact, true);
    expect(view.online).toBe(false);
    expect(view.lastSeenAt).toBeNull();
  });

  it('hides the avatar and presence from blocked users', () => {
    const view = toUserView(user, { ...contact, isBlocked: true }, true);
    expect(view.avatar).toBeNull();
    expect(view.online).toBe(false);
  });
});
