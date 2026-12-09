# Privy

An end-to-end encrypted messaging platform: one-to-one and group chat, encrypted files and voice notes, one-to-one and group voice and video calls, status stories, contacts, notifications and two-factor authentication.

- `Code/server`: NestJS, Prisma, PostgreSQL, Socket.IO
- `Code/client`: Next.js, React, TanStack Query, MLS (ts-mls), WebCrypto
- `Documents`: feature and endpoint specs
- `docs/PLAN.md`: what was built, where it departs from the spec, and known limits

<p align="center">
  <a href="docs/media/demo.mp4"><img src="docs/media/demo.gif" width="880" alt="Privy demo: two devices exchanging messages and an image, with a reply and a like"></a>
</p>
<p align="center">
  <a href="docs/media/demo.mp4"><b>Watch the full 45-second demo (MP4)</b></a><br>
  <sub>Alice's device on the left, Ben's on the right: messages, an image, safety numbers, a video call and a status story.</sub>
</p>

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
