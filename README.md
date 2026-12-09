# Privy

An end-to-end encrypted messaging platform: one-to-one and group chat, encrypted files and voice notes, one-to-one and group voice and video calls, status stories, contacts, notifications and two-factor authentication.

- `Code/server`: NestJS, Prisma, PostgreSQL, Socket.IO
- `Code/client`: Next.js, React, TanStack Query, MLS (ts-mls), WebCrypto
- `Documents`: feature and endpoint specs
- `docs/PLAN.md`: what was built, where it departs from the spec, and known limits

<p align="center">
  <video src="https://res.cloudinary.com/dhv4cols3/video/upload/v1796844042/privy-readme/privy-demo.mp4" poster="https://res.cloudinary.com/dhv4cols3/video/upload/so_4/v1796844042/privy-readme/privy-demo.jpg" width="880" controls muted playsinline></video>
</p>
<p align="center">
  <a href="https://res.cloudinary.com/dhv4cols3/video/upload/v1796844042/privy-readme/privy-demo.mp4"><b>▶ Play the 45-second demo</b></a> (if the player above does not load, this opens it in your browser)<br>
  <sub>Alice's device on the left, Ben's on the right: messages, an image, safety numbers, a video call and a status story.</sub>
</p>
<p align="center">
  <a href="https://privy-web-2qaa.onrender.com"><b>Live site</b></a> · <a href="docs/E2EE.md">Encryption status</a> · <a href="docs/PROTOCOL.md">Protocol</a> · <a href="SECURITY.md">Report a vulnerability</a>
</p>

## Features

**Messaging**
- One-to-one and group chats; replies, reactions, forwarding, pinning, starring, in-chat search (all on the device)
- Typing indicators, delivered and read receipts (can be turned off), online presence with privacy settings
- Disappearing messages, scheduled messages (sent by your device), "delete for everyone" and "delete for me"
- Group roles (admins), group name, description and picture carried inside the encryption
- Encrypted images, video, files and voice notes, padded and encrypted with a one-off key per file

**Calls**
- One-to-one voice and video calls, peer to peer over WebRTC (DTLS-SRTP), with a TURN relay for strict networks
- Group voice and video calls through a Cloudflare Realtime SFU, with every audio and video frame encrypted and signed on the device before the server sees it
- An eight-digit call code both people can read aloud to rule out a man in the middle
- Call history, missed-call and abandoned-call handling

**Stories**
- Status stories (text, pictures, drawings) sealed to each contact's story key, with views and likes shown only to the author

**Accounts and devices**
- Email and password, Google sign-in, email confirmation for new accounts (when mail is configured), two-factor authentication (TOTP)
- Several linked devices per account, linked by a QR code or code that an already trusted device approves; each device can be removed remotely
- Contacts, requests, blocking, privacy settings, browser push, and email or SMS for offline users (optional)

## Security

**End-to-end encryption**
- Every chat is an MLS group (RFC 9420) with a post-quantum hybrid suite (X-Wing: X25519 + ML-KEM-768, AES-256-GCM, Ed25519). Keys are made on each device; the server holds no plaintext message, file or private key and keeps no message history
- Forward secrecy and post-compromise security from MLS epochs; every commit refreshes keys, and idle devices refresh after seven days
- Padding of messages and files to hide exact sizes
- The account key is backed up on the server only after encryption with your passphrase (Argon2id); local message history lives in an IndexedDB store under a non-extractable AES key

**Knowing who you are talking to**
- Safety numbers and QR verification; a changed key is shown, and refused for contacts you marked verified
- Key transparency: account keys go into an append-only Merkle log (as in RFC 6962) that every client checks, so the server cannot quietly hand out a different key
- The server cannot add anyone to a chat: devices only add people they already agree belong

**Web app and API hardening**
- Strict Content Security Policy with a per-request nonce (no inline scripts), plus HSTS, `nosniff`, no-referrer and a restrictive Permissions-Policy
- Passwords hashed with bcrypt; JWT sessions that carry a session id and are revoked on logout and password change; per-route rate limits on sign-in, sign-up and email
- Input validated on every route (unknown fields refused); identical sign-up answers for new and existing addresses so accounts cannot be enumerated
- Encrypted files stored at Cloudinary as `authenticated` assets, read only through URLs the API signs; unconfirmed accounts are purged after 24 hours
- Reproducible client builds ([`docs/REPRODUCIBLE.md`](docs/REPRODUCIBLE.md)), a metadata review ([`docs/METADATA.md`](docs/METADATA.md)) and a self-audit ([`docs/AUDIT.md`](docs/AUDIT.md))

## How it works in real time

**WebSockets (Socket.IO).** Each signed-in device opens one socket, authenticated with its JWT at the handshake and placed in rooms for its user and chats. The socket carries only ciphertext and small events: new commits and messages waiting in the device's queue, typing, presence, receipts, call ringing and call signalling, status updates. When something changes a chat or group, the server sends an update so the device re-checks its state. The server deletes a queued item once the device acknowledges it, and after 30 days if it never does.

**WebRTC.** Offers, answers and ICE candidates are sent through the server but sealed with a key exported from the chat's MLS group, so the server cannot read or alter them. One-to-one media then flows between the browsers (DTLS-SRTP), through TURN only when needed. In group calls each person sends to the Cloudflare SFU, and a worker encrypts each frame with a key derived from the group and signs it with the device's key, so the SFU only forwards bytes it cannot read. Removing someone from the chat changes the keys and they stop being able to decrypt.

```mermaid
flowchart LR
  A[Alice's browser] <-- "MLS ciphertext, sealed call signalling (Socket.IO + HTTPS)" --> S[(Privy API<br/>NestJS + PostgreSQL)]
  S <--> B[Ben's browser]
  A <-- "DTLS-SRTP media (TURN if needed)" --> B
  A -- "frame-encrypted media" --> F[Cloudflare SFU]
  F -- "forwards ciphertext" --> B
  A -- "encrypted files" --> C[(Cloudinary)]
```

## Tech

| Layer | Used |
|---|---|
| Client | Next.js 16, React 19, Tailwind 4, TanStack Query, `ts-mls`, Web Crypto, IndexedDB, WebRTC |
| Server | NestJS 11, Prisma 6, PostgreSQL, Socket.IO, Passport JWT |
| Services | Render (hosting), Neon (database), Cloudinary (encrypted files), Cloudflare Realtime (group calls) |
| Tests | Jest unit and API tests, `node --test` for the encryption and call code, protocol tests against a live API |

## Screenshots

The demo and screenshots come from a local run with made-up people; nothing in them is real data.

<table>
<tr>
<td align="center"><img src="docs/media/chat.png" width="440" alt="Direct chat: replies, reactions and encrypted images"><br><sub>Direct chat: replies, reactions and encrypted images</sub></td>
<td align="center"><img src="docs/media/group.png" width="440" alt="Group chat"><br><sub>Group chat</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/media/call.png" width="440" alt="Video call with a verification code both people can read aloud"><br><sub>Video call with a verification code both people can read aloud</sub></td>
<td align="center"><img src="docs/media/safety-number.png" width="440" alt="Safety number, to check that no one is in the middle"><br><sub>Safety number, to check that no one is in the middle</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/media/status.png" width="440" alt="Status stories, with views and likes"><br><sub>Status stories, with views and likes</sub></td>
<td align="center"><img src="docs/media/contacts.png" width="440" alt="Contacts"><br><sub>Contacts</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/media/calls.png" width="440" alt="Call history"><br><sub>Call history</sub></td>
<td align="center"><img src="docs/media/security.png" width="440" alt="Account security and two-factor authentication"><br><sub>Account security and two-factor authentication</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/media/devices.png" width="440" alt="Linked devices"><br><sub>Linked devices</sub></td>
<td align="center"><img src="docs/media/chat-light.png" width="440" alt="Light theme"><br><sub>Light theme</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/media/mobile-chats.png" width="205" alt="Chat list on a phone"> <img src="docs/media/mobile-chat.png" width="205" alt="A conversation on a phone"><br><sub>On a phone</sub></td>
<td align="center"><img src="docs/media/login.png" width="215" alt="Sign in"> <img src="docs/media/register.png" width="215" alt="Create an account"><br><sub>Sign in and sign up</sub></td>
</tr>
</table>

## How private is it

Messages, files, group details, stories and call media are end-to-end encrypted with MLS (RFC 9420, a post-quantum hybrid suite). Keys are made on each device, and the server never holds a plaintext message, file or private key. The server does see who talks to whom and when, and people's names and pictures.

**It has not had an independent security audit**, and the web app's code is delivered by the server, which is a limit of any web client. The status against the requirements, and what is still missing, are in [`docs/E2EE.md`](docs/E2EE.md); the protocol is in [`docs/PROTOCOL.md`](docs/PROTOCOL.md). To report a vulnerability see [`SECURITY.md`](SECURITY.md).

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
