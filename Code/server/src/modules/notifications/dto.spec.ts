import { PUSH_HOSTS } from './dto';

describe('push endpoint allow-list', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://par02p.notify.windows.com/w/?token=abc',
  ])('accepts %s', (url) => expect(PUSH_HOSTS.test(url)).toBe(true));

  it.each([
    'https://evil.example/fcm.googleapis.com/',
    'https://fcm.googleapis.com.evil.example/abc',
    'https://fcm.googleapis.com@evil.example/abc',
    'https://localhost/abc',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.5/abc',
    'http://fcm.googleapis.com/abc',
    'https://notgoogleapis.com/abc',
  ])('refuses %s', (url) => expect(PUSH_HOSTS.test(url)).toBe(false));
});
