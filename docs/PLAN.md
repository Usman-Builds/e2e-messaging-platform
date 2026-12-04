# Completion plan

Source specs: `Documents/Features.docx`, `Documents/Endpoints.docx`.

## Starting point

| Area | State at start |
|---|---|
| Register, login, JWT, Google OAuth | done |
| Profile and basic settings | partial |
| Friend requests | done (uncommitted) |
| Chat, calls | UI mocks only |
| E2EE, real-time, media, groups, notifications, stories | missing |

## Phases

- [x] 1. Foundation: fix password-hash leak and body logging, repair tests, sessions
- [x] 2. Auth and users: logout, change password, 2FA, privacy settings, presence
- [x] 3. Contacts: add/remove, block, search, pin/favourite
- [x] 4. Keys: identity keys, per-conversation keys, rotation
- [x] 5. Chats: messages, receipts, replies, reactions, forward, delete, schedule, archive, disappearing
- [x] 6. Real-time gateway
- [x] 7. Media: encrypted upload, preview, download
- [x] 8. Groups: roles, participants, mute
- [x] 9. Notifications: in-app, web push, optional email/SMS; settings endpoints
- [x] 10. Stories and WebRTC calls
- [x] 11. Client: encryption layer and UI for all of the above
- [x] 12. End-to-end verification and docs

## Decisions where the spec conflicts with end-to-end encryption

- `POST /media/upload` says "encrypt on server". Files are encrypted in the browser; the server only stores ciphertext.
- `GET /search?q=` cannot read message text. It searches people and chat names; message search runs in the browser over decrypted history.
- Key exchange is ECDH (P-256) per user. Each conversation has a random AES-256-GCM key, wrapped separately for every member.
- Private keys are backed up on the server only after encryption with a passphrase that never leaves the browser.

## Verification

- Server: unit tests and 25 end-to-end API tests; build and lint.
- Client: encryption tests, type check, lint and production build.
- Both apps together, against a disposable database, driven by separate headless browsers: sign-up, contacts, direct and group chat, replies, reactions, pins, stars, forwarding, deletion, scheduling, disappearing messages, images, voice notes, search, safety numbers, a video call with fake media devices, status, notifications, theme, two-factor sign-in, password change, blocking, passphrase unlock on a new device and account deletion. Stored messages contained no plaintext.

Not exercised against real providers: Google sign-in, browser push delivery, SMTP, Twilio and TURN. Calls were only tested between browsers on one machine.

## Known limits

- No forward secrecy: a chat key protects every message of its version.
- The server hands out public keys, so a malicious server could substitute one. Comparing safety numbers detects this.
- Reactions, message types, timestamps, membership and file sizes are visible to the server.
- New group members cannot read earlier messages.
- Message search covers the newest 1000 messages of each chat.
- Calls are one-to-one.
- The scheduler assumes a single server instance. Uploads go to local disk unless Cloudinary is configured.
- The requirements in `Documents/` are not met yet; see `E2EE.md`.
