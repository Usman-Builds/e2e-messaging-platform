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

- [ ] 1. Foundation: fix password-hash leak and body logging, repair tests, sessions
- [ ] 2. Auth and users: logout, change password, 2FA, privacy settings, presence
- [ ] 3. Contacts: add/remove, block, search, pin/favourite
- [ ] 4. Keys: identity keys, per-conversation keys, rotation
- [ ] 5. Chats: messages, receipts, replies, reactions, forward, delete, schedule, archive, disappearing
- [ ] 6. Real-time gateway
- [ ] 7. Media: encrypted upload, preview, download
- [ ] 8. Groups: roles, participants, mute
- [ ] 9. Notifications: in-app, web push, optional email/SMS; settings endpoints
- [ ] 10. Stories and WebRTC calls
- [ ] 11. Client: encryption layer and UI for all of the above
- [ ] 12. End-to-end verification and docs

## Decisions where the spec conflicts with end-to-end encryption

- `POST /media/upload` says "encrypt on server". Files are encrypted in the browser; the server only stores ciphertext.
- `GET /search?q=` cannot read message text. It searches people and chat names; message search runs in the browser over decrypted history.
- Key exchange is ECDH (P-256) per user. Each conversation has a random AES-256-GCM key, wrapped separately for every member.
- Private keys are backed up on the server only after encryption with a passphrase that never leaves the browser.
