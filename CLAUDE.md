# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

"Privy", an end-to-end encrypted messaging platform: contacts, direct and group chat, encrypted media, one-to-one and group WebRTC calls, status stories, notifications and 2FA.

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
npm run test:integration   # engine against a running API (PRIVY_TEST_API, default http://localhost:4066; needs a disposable database and a high AUTH_RATE_LIMIT)
```

## Environment

- See `.env.example` in each package. Optional integrations (Google, VAPID, SMTP, Twilio, TURN) stay off while their variables are empty.
- Prisma loads the server's `.env`; `ConfigModule` loads `.env.${NODE_ENV || 'development'}`. Where both set a variable such as `PORT`, `.env` wins.
- `src/config/validation.ts` (Joi) only checks the core variables.
- `FRONTEND_URL` is the CORS origin for HTTP and sockets.

## Encryption model (spans both packages)

The server never holds a plaintext message, file or private key, and keeps no message history. Design and status against the requirements: `docs/E2EE.md`; wire protocol: `docs/PROTOCOL.md`. Deployment (Render, Neon, Cloudinary): `docs/DEPLOY.md` and `render.yaml`.

- Every chat is an MLS group (RFC 9420, `ts-mls`, X-Wing suite) whose members are devices. `client/src/lib/mls` is the protocol layer; `client/src/lib/messaging/engine.ts` (`Messenger`) drives it and is the only way the app sends or reads.
- Each account has an Ed25519 identity key that certifies device keys. It is backed up on the server encrypted with a passphrase (Argon2id). Other users' keys are pinned (`messaging/trust.ts`) and accepted only if they appear in the server's append-only key log (`messaging/keylog.ts`, `modules/mls/key-log.service.ts`; both hash the tree the same way).
- A new device is linked by a code a trusted device approves (`messaging/link.ts`), which carries the account key and history; the passphrase is the fallback.
- Messages live only in the device's encrypted IndexedDB store (`messaging/vault.ts`, `browser.ts`). MLS keys are used once, so ciphertext cannot be re-read later; history reaches a new device only through linking.
- MLS state must be saved before its output leaves the device, and everything touching a group runs under the engine's lock.
- Sending is queued per chat and, in the app, reuses a recently checked group (`freshFor`): whatever changes a group or chat must reach the client as `chat:update` or an `mls:update` without `kind: 'message'`, so that it calls `messenger.stale`. Change stored messages through `edit`, which serialises them.
- Reactions, pins, deletions, receipts and group details (name, description, picture; the server stores none) are MLS application payloads. Stars, search and "delete for me" are local; scheduled messages are sent by the client.
- Server side (`modules/mls`): devices, key packages, one commit per epoch, per-device queues deleted on acknowledgement. It must not be able to add anyone to a group.
- AAD and exporter context strings bind ciphertext to its purpose. Changing one breaks existing data.
- Files are encrypted and padded with one-off keys that travel inside the message (`lib/files.ts`).
- Anything that needs plaintext (search, previews) must run in the client.

## Server architecture

- Feature modules live in `src/modules/*`. `access` holds shared permission checks and the user view that applies privacy settings; return users through it, never as raw rows.
- `app.setup.ts` configures CORS, the `ValidationPipe` (`whitelist` + `forbidNonWhitelisted`: every body field needs a class-validator decorator) and the error filter (`{ statusCode, message, error }`). Tests share it with `main.ts`.
- Auth is a JWT carrying a session id; logout and password change revoke sessions. `req.user` comes from `JwtStrategy`; user IDs are integers.
- `realtime` has `RealtimeService` (emitting, usable by any module) and `RealtimeGateway` (inbound socket events).
- `scheduler` is an in-process tick for scheduled and expiring messages, stories, missed and abandoned calls and orphaned uploads.
- `calls` has two services: `CallsService` (one-to-one, peer to peer) and `GroupCallsService` (through the Cloudflare SFU, via `sfu.ts`). Group call routes are under `/calls/group`.
- Friendship has no table of its own: it is a `FriendRequest` with status `ACCEPTED`, in either direction.
- The schema field is spelled `readReciepts`, and the client depends on that name.
- `generated/prisma` is leftover output; code imports from `@prisma/client`.

## Client architecture

- All source is under `src/`, and the `@/*` alias maps to the package root, so imports read `@/src/...`. Files reached by `node --test` use relative imports with extensions.
- API calls go `endpoints/endpoints.ts` → `services/*.service.ts` → components. `endpoints/api.ts` attaches the token and sends a 401 back to `/login`.
- `app/(app)/layout.tsx` nests `AuthGuard` → `E2EProvider` (blocks until this device holds the account key; `useSession()` gives `me` and `messenger`) → `RealtimeProvider` (socket; drives `messenger.sync`/`reconcile`, turns events into query invalidations) → `CallProvider` (WebRTC; signalling is sealed with a key exported from the chat's MLS group; group calls are in `useGroupCalls` and `lib/calls`, where a worker encrypts every frame).
- Server state, and reads from the local message store, are TanStack Query with the client from `lib/queryClient.ts`. Keys include `['me']`, `['chats']`, `['messages', chatId]`, `['contacts']`.
- The layout follows WhatsApp Web (under the Privy name, with its own artwork): `AppNav` is the icon rail, and each section renders `Panes` with a `Column` on the left and a conversation or `EmptyState` on the right; chat details open in a `SidePanel`. Below the `md` breakpoint only one pane shows. The custom variants `short:` (a phone on its side) and `touch:` (no hover) are defined in `globals.css`; on small screens `ui/Menu` opens as a bottom sheet, and anything revealed on hover needs a `holdRef` so a long press reaches it.
- Style with the theme colors and component classes in `app/globals.css` (`bg-panel`, `bg-header`, `text-muted`, `.field`, `.btn`, `.scroll`). Shared controls are in `components/ui`; confirm with `ask()` from `ui/Confirm`, not the browser's `confirm`.
- Profile pictures upload unencrypted to Cloudinary with a signature from `/media/picture-signature` (`utils/cloudinary.ts`); new remote image hosts must be added to `next.config.ts`.
