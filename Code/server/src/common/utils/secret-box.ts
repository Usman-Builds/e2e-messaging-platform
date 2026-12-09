import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'crypto';

const PREFIX = 'enc:v1:';

/** The key comes from DATA_KEY if set, else is derived from JWT_SECRET. */
function key() {
  const base = process.env.DATA_KEY || process.env.JWT_SECRET;
  if (!base) throw new Error('DATA_KEY or JWT_SECRET is needed');
  return Buffer.from(
    hkdfSync('sha256', base, '', 'privy:secrets-at-rest:v1', 32),
  );
}

/** Seals a value that must be readable by the server but not by a database leak. */
export function seal(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${PREFIX}${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')}`;
}

export const isSealed = (value: string) => value.startsWith(PREFIX);

/** Values stored before sealing existed are returned as they are. */
export function open(value: string) {
  if (!isSealed(value)) return value;
  const raw = Buffer.from(value.slice(PREFIX.length), 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([
    decipher.update(raw.subarray(28)),
    decipher.final(),
  ]).toString('utf8');
}
