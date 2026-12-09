# Completion plan

Source specs: the original feature and endpoint documents (no longer kept in the repo).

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
- [x] 4. Keys: identity keys, per-conversation keys, rotation (since replaced by MLS)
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
- `GET /search?q=` cannot read message text. It searches people; message search runs in the browser over decrypted history.
- Messaging runs over MLS and the server keeps no history (see `E2EE.md`), so endpoints in the spec that list or edit stored messages no longer exist; the client does these locally and sends encrypted events.
- Private keys are backed up on the server only after encryption with a passphrase that never leaves the browser.

## Verification

- Server: unit tests and API tests; build and lint.
- Client: encryption and call tests, engine tests against a running API, type check, lint and production build.
- Both apps together, against a disposable database, driven by separate headless browsers: sign-up, contacts, direct and group chat, replies, reactions, pins, stars, forwarding, deletion, scheduling, disappearing messages, images, voice notes, search, member removal, safety numbers, calls with fake media devices and matching call codes, status, notifications, theme, linking a second device, logout and unlock, and catching up after being away.

Not exercised against real providers: Google sign-in, browser push delivery, SMTP and Twilio. The Cloudflare media server and TURN relay have been, but calls were only tested between browsers on one machine.

## Known limits

- Messages exist only on devices. A device added with the passphrase starts empty (linking copies history), and losing every device loses history.
- Linking copies attachments' keys, not their files: files the server has expired cannot be opened on the new device.
- A person with no registered device cannot be messaged until they set up encryption.
- Scheduled messages send only while the sender's app is open.
- Likes and views of stories are metadata the server holds.
- New messages are not listed in the notification bell: unread chats are marked in the chat list. Push, email and SMS go out once per conversation until it is read.
- A new member or device is added when someone who can add it is online.
- Timestamps, membership, message sizes (within a bucket) and who talks to whom are visible to the server.
- `ts-mls` has had no formal security audit.
- Every device downloads the whole key transparency log.
- Group names and pictures reach a newly added device only once the member who added it is next online; until then it shows "Group".
- Group calls need Cloudflare Realtime and a browser that exposes encoded frames. They have been tested through Cloudflare with up to three Chrome browsers on one machine, not across networks or in other browsers. They send plain Opus, without the redundant audio of one-to-one calls, and one video quality for everyone.
- The scheduler assumes a single server instance. Uploads go to local disk unless Cloudinary is configured.
- The access token is kept in the browser's `localStorage`. An `HttpOnly` cookie would need the web app and API on one site; on the default `onrender.com` addresses they are not, and browsers block such cookies. Scripts run only with a per-request nonce, which blocks injected markup, and the token lasts a day.
- Email confirmation of new accounts, and the matching hiding of which addresses have accounts, work only once `SMTP_URL` and `MAIL_FROM` are set (`DEPLOY.md`). Until then anyone can register any address, and sign-up says when one is taken.
- Encrypted files uploaded to Cloudinary are stored as `authenticated`: only a URL the API signs with its secret returns them. Files uploaded before that are still public raw files, found only by an unguessable id, and are read from that address until they expire or are removed, or until `code/server/scripts/private-media.mjs --apply` is run to make them private (a dry run without `--apply` lists them). The signing follows Cloudinary's documented rule and is unit-tested against its published example, but has not been run against a live Cloudinary account.
- The requirements document is not met yet; see `E2EE.md`.
