# Privy

An end-to-end encrypted messaging platform: one-to-one and group chat, encrypted files and voice notes, one-to-one and group voice and video calls, status stories, contacts, notifications and two-factor authentication.

- `Code/server`: NestJS, Prisma, PostgreSQL, Socket.IO
- `Code/client`: Next.js, React, TanStack Query, MLS (ts-mls), WebCrypto
- `Documents`: feature and endpoint specs
- `docs/PLAN.md`: what was built, where it departs from the spec, and known limits

## Run it

```bash
cd Code/server
cp .env.example .env          # set JWT_SECRET
docker compose up -d          # PostgreSQL on 127.0.0.1:55432, or point DATABASE_URL at your own
npm install
npx prisma migrate deploy
npx prisma generate
npm run start:dev             # http://localhost:4000

cd ../client
cp .env.example .env
npm install
npm run dev                   # http://localhost:3000
```

On first sign-in each user chooses an encryption passphrase. It protects their account key and never reaches the server; without it the account's encryption can only be reset. Messages are kept on devices, not on the server. See `docs/E2EE.md`.

## Optional services

Each stays off until configured in the server's `.env` (see `.env.example`):

| Feature | Variables |
|---|---|
| Google sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` |
| Browser push | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` |
| Email for offline users | `SMTP_URL`, `MAIL_FROM` |
| SMS for offline users | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` |
| Calls across strict NATs | `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` |
| Group calls (Cloudflare Realtime SFU) | `CLOUDFLARE_SFU_APP_ID`, `CLOUDFLARE_SFU_APP_SECRET` |

Profile pictures upload to Cloudinary with a signature from the API (so they need the `CLOUDINARY_*` settings) and are not encrypted. Group pictures travel inside the encryption.
