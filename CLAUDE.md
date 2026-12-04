# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

"Privy", an end-to-end encrypted messaging platform: contacts, direct and group chat, encrypted media, one-to-one WebRTC calls, status stories, notifications and 2FA.

Two independent npm packages with no root `package.json`: `Code/client` (Next.js 16 App Router, React 19, Tailwind 4, TanStack Query) and `Code/server` (NestJS 11, Prisma 6, PostgreSQL, Socket.IO). Run commands from inside the relevant package. `Documents/` holds the specs as `.docx`; `docs/PLAN.md` records departures from them and known limits.

## Commands

### Server (`Code/server`)

```bash
npm run start:dev                      # watch mode, http://localhost:4000
npm run build                          # nest build -> dist/
npm run lint                           # eslint with --fix (modifies files)
npm test                               # unit tests (src/**/*.spec.ts)
npm run test:e2e                       # API tests (test/*.e2e-spec.ts)
npx jest totp                          # single test file (path pattern)
npx jest -t "should return"            # single test by name
docker compose up -d                   # PostgreSQL on 127.0.0.1:55432
npx prisma migrate dev --name <name>   # create and apply a migration
npx prisma generate                    # regenerate client after schema edits
```

The e2e suite deletes data, so it ignores `DATABASE_URL`: it uses `TEST_DATABASE_URL`, defaulting to the compose database in schema `e2e` (`test/env.ts`).

### Client (`Code/client`)

```bash
npm run dev        # http://localhost:3000
npm run build
npm run lint
npm run typecheck
npm test           # encryption and call tests (node --test, files listed in package.json)
```

## Environment

- See `.env.example` in each package. Optional integrations (Google, VAPID, SMTP, Twilio, TURN) stay off while their variables are empty.
- Prisma loads the server's `.env`; `ConfigModule` loads `.env.${NODE_ENV || 'development'}`. Where both set a variable such as `PORT`, `.env` wins.
- `src/config/validation.ts` (Joi) only checks the core variables.
- `FRONTEND_URL` is the CORS origin for HTTP and sockets.

## Encryption model (spans both packages)

The server never holds a plaintext message, file or private key.

A move to MLS is under way (`docs/E2EE.md`, requirements in `Documents/`). `client/src/lib/mls` is the new tested core; the running app still uses the scheme below. Deployment (Render, Neon, Cloudinary) is in `docs/DEPLOY.md` and `render.yaml`.

- Each user has an ECDH P-256 identity. The private key is backed up on the server encrypted with a passphrase (PBKDF2), and kept unlocked as a non-extractable key in IndexedDB.
- Each conversation has random AES-256-GCM keys, versioned, wrapped separately per member (`client/src/lib/crypto.ts`, `lib/chatKeys.ts`). A membership change or identity reset sets `needsRekey`; the next sender publishes a new version. A send with a stale version gets 409.
- AAD context strings bind ciphertext to its chat, key version or recipient. Changing one breaks decryption of existing data.
- Files are encrypted with one-off keys that travel inside the encrypted message content.
- Anything that needs plaintext (message search, previews) must run in the client.

## Server architecture

- Feature modules live in `src/modules/*`. `access` holds shared permission checks and the user view that applies privacy settings; return users through it, never as raw rows.
- `app.setup.ts` configures CORS, the `ValidationPipe` (`whitelist` + `forbidNonWhitelisted`: every body field needs a class-validator decorator) and the error filter (`{ statusCode, message, error }`). Tests share it with `main.ts`.
- Auth is a JWT carrying a session id; logout and password change revoke sessions. `req.user` comes from `JwtStrategy`; user IDs are integers.
- `realtime` has `RealtimeService` (emitting, usable by any module) and `RealtimeGateway` (inbound socket events).
- `scheduler` is an in-process tick for scheduled and expiring messages, stories, missed calls and orphaned uploads.
- Friendship has no table of its own: it is a `FriendRequest` with status `ACCEPTED`, in either direction.
- The schema field is spelled `readReciepts`, and the client depends on that name.
- `generated/prisma` is leftover output; code imports from `@prisma/client`.

## Client architecture

- All source is under `src/`, and the `@/*` alias maps to the package root, so imports read `@/src/...`. Files reached by `node --test` use relative imports with extensions.
- API calls go `endpoints/endpoints.ts` → `services/*.service.ts` → components. `endpoints/api.ts` attaches the token and sends a 401 back to `/login`.
- `app/(app)/layout.tsx` nests `AuthGuard` → `E2EProvider` (blocks until the private key is unlocked; `useSession()`) → `RealtimeProvider` (socket; turns events into query invalidations) → `CallProvider` (WebRTC; signalling is encrypted with the chat key).
- Server state is TanStack Query with the client from `lib/queryClient.ts`. Keys include `['me']`, `['chats']`, `['messages', chatId]`, `['contacts']`.
- The layout follows WhatsApp Web (under the Privy name, with its own artwork): `AppNav` is the icon rail, and each section renders `Panes` with a `Column` on the left and a conversation or `EmptyState` on the right; chat details open in a `SidePanel`. Below the `md` breakpoint only one pane shows.
- Style with the theme colors and component classes in `app/globals.css` (`bg-panel`, `bg-header`, `text-muted`, `.field`, `.btn`, `.scroll`).
- Profile and group pictures upload unencrypted to Cloudinary (`utils/cloudinary.ts`); new remote image hosts must be added to `next.config.ts`.
