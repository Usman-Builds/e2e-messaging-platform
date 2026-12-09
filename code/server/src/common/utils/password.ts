import { BadRequestException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';

/** Cost of new password hashes; older, cheaper ones are upgraded at sign-in. */
export const BCRYPT_COST = 12;

/** The passwords tried first by anyone guessing. */
const COMMON = new Set(
  (
    '12345678 123456789 1234567890 password password1 password12 password123 ' +
    'passw0rd p@ssw0rd p@ssword qwertyui qwerty123 qwertyuiop 1q2w3e4r ' +
    '1q2w3e4r5t 1qaz2wsx qazwsxedc iloveyou iloveyou1 letmein1 letmein123 ' +
    'welcome1 welcome123 admin123 administrator abc12345 abcd1234 abcdefgh ' +
    'monkey123 dragon123 football1 baseball1 sunshine1 princess1 superman1 ' +
    'trustno1 master123 shadow123 michael1 jennifer1 whatever1 starwars1 ' +
    'changeme changeme1 default123 test1234 testtest guest123 login123 ' +
    '11111111 00000000 88888888 12341234 123123123 987654321 87654321 ' +
    'asdfghjk asdfasdf zxcvbnm1 qwertyu1 password! passwort1 contrasena'
  ).split(' '),
);

/** Refuses passwords that are easy to guess. */
export function assertAcceptable(
  password: string,
  who: { email?: string; name?: string } = {},
) {
  const lower = password.toLowerCase();
  const local = who.email?.split('@')[0]?.toLowerCase() ?? '';
  if (
    COMMON.has(lower) ||
    new Set(lower).size < 4 ||
    (local.length >= 4 && lower.includes(local))
  ) {
    throw new BadRequestException(
      'That password is too easy to guess. Choose a longer or less common one.',
    );
  }
}

let dummy: Promise<string> | undefined;

/** Takes the time of a real check, for emails that have no password to check. */
export async function spendTime(password: string) {
  dummy ??= bcrypt.hash('not a real password', BCRYPT_COST);
  await bcrypt.compare(password, await dummy);
}
