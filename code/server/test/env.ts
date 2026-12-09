import { tmpdir } from 'os';
import { join } from 'path';

/**
 * The e2e suite deletes data, so it never reads DATABASE_URL. It uses
 * TEST_DATABASE_URL, or the database from docker-compose.yml, in schema "e2e".
 */
export const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ||
  'postgresql://privy:privy@127.0.0.1:55432/privy?schema=e2e';

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: testDatabaseUrl,
  JWT_SECRET: 'e2e-secret',
  JWT_EXPIRES_IN: '1h',
  FRONTEND_URL: 'http://localhost:3000',
  AUTH_RATE_LIMIT: '1000',
  UPLOAD_DIR: join(tmpdir(), 'privy-e2e-uploads'),
  GOOGLE_CLIENT_ID: '',
  VAPID_PUBLIC_KEY: '',
  SMTP_URL: '',
  CLOUDFLARE_TURN_KEY_ID: '',
  CLOUDFLARE_SFU_APP_ID: '',
  // the suite must never upload to a real account
  CLOUDINARY_CLOUD_NAME: '',
  CLOUDINARY_API_KEY: '',
  CLOUDINARY_API_SECRET: '',
});
