# End-to-end encryption: status and design

Measured against *E2EE Platform Requirements: Messaging, Media & Calls* in `Documents/`.

**The app does not yet meet that document.** The new MLS core exists and is tested, but the running app still uses the earlier scheme (a static P-256 identity and one AES key per chat version). Do not describe a deployment as meeting the document until stages 2 to 5 below are done.

## Decisions (2026-12-04)

- Replace the earlier scheme with MLS (RFC 9420) for one-to-one and group chats.
- Start clean: existing keys and messages are not carried over. Accounts and contacts stay.
- Host on Render, with Neon for PostgreSQL, Cloudinary for encrypted files and a hosted STUN/TURN service.

## Status

"Core" means implemented and tested in `Code/client/src/lib/mls`, but not yet used by the app.

| § | Requirement | Running app | After the switch | Stage |
|---|---|---|---|---|
| 1 | Keys generated on the device, never sent in plaintext | Met | Met | |
| 1 | Each device has its own keys | Missing | Core | 3 |
| 1 | Secure key storage on the device | Partial: non-extractable keys in IndexedDB | MLS state encrypted at rest | 3 |
| 2 | Prekeys for offline recipients, signed by an identity | Missing | Core (MLS key packages) | 2, 3 |
| 2 | Post-quantum hybrid key exchange | Missing | Core (X-Wing suite) | 3 |
| 3 | Sender authentication, integrity | Integrity only | Core | 3 |
| 3 | Forward secrecy, post-compromise security | Missing | Core | 3 |
| 3 | Replay protection | Missing | Core | 3 |
| 3 | Detecting dropped or reordered messages | Missing | Per-device sequence numbers | 3 |
| 4 | Server cannot add a hidden member or device | **Fails** | Core | 3 |
| 4 | Members told of joins and leaves; keys rotate | Server-reported | Core (derived from signed commits) | 3 |
| 4 | Encrypted group name and picture | Missing | Group context | 6 |
| 5 | Files, names, types and thumbnails encrypted, integrity checked | Met | Met | |
| 5 | File size padding | Missing | | 6 |
| 6 | Call signalling over the encrypted channel | Met under the old scheme | Over MLS | 3 |
| 6 | Call verification code | Missing | Derived from MLS exporter and DTLS fingerprints | 5 |
| 6 | Group calls with SFrame | No group calls | No group calls | |
| 7 | Safety numbers | Met | Core | 3 |
| 7 | Warning when a contact's key changes | **Missing** | Core detects it; needs the warning screen | 5 |
| 7 | QR verification, key transparency log | Missing | | 5 |
| 8 | Linking through a trusted device, device list, revocation, history transfer | Missing | | 4 |
| 9 | Backup readable only with the user's secret | Met (PBKDF2) | Argon2id | 4 |
| 10 | Server never processes plaintext | Met | Met | |
| 10 | Ciphertext deleted after delivery | Kept | Per-device queue, deleted on acknowledgement | 2 |
| 11 | Push carries no message content | Met | Met | |
| 11 | Content security policy, no analytics | Met | Met | |
| 11 | Web client code trust | Inherent weakness of web delivery; disclose it | Same | |
| 12 | Message size padding | Missing | Core | 3 |
| 12 | Sealed sender, encrypted profiles, private discovery, minimal metadata | Missing | Reactions and receipts move inside encryption; the rest stays open | 6 |
| 13 | Published specification | This file, to be completed | | 6 |
| 13 | Independent audit, bug bounty, reproducible builds | Needs outside parties or release process | Required before claiming E2EE credibly | |

## Design of the MLS core

- Cipher suite `MLS_256_XWING_AES256GCM_SHA512_Ed25519`: X-Wing (X25519 with ML-KEM-768), AES-256-GCM, Ed25519. It uses a private-use code point, so it does not interoperate with other MLS clients.
- Library: `ts-mls` 2.0.0, MIT. **Its README states it has had no formal security audit.** The version is pinned; check its advisories before upgrading or releasing.
- Each account has an Ed25519 identity key. Each device has its own signature key, certified by the account key. Clients refuse uncertified devices and pin each user's account key on first sight.
- Every conversation is an MLS group whose leaves are devices. Membership changes only through commits signed by a member; external commits are rejected.
- Application messages are padded before encryption. The group id names the chat, so a welcome cannot be redirected.
- The server's role is delivery: store key packages, accept at most one commit per epoch, and queue messages per device.

Trust on first use still applies: a server that substitutes a key at the very first contact is caught only by comparing safety numbers, until the transparency log exists.

## Remaining stages

2. **Delivery service** (server): account identity keys, devices, one-time key packages, epoch-ordered commits, per-device queues.
3. **Switch the app to MLS**: encrypted local message store (forward secrecy means history can no longer be re-read from the server), then messages, groups, media, reactions, pins, stars, search, disappearing and scheduled messages, status and call signalling. Remove the old scheme with a migration that resets keys and messages. Scheduled messages will only send while the sender's app is open.
4. **Devices and backup**: linking by QR from a trusted device, device list and revocation, history transfer, Argon2id backup.
5. **Verification**: key-change warnings, QR safety numbers, call verification code, key transparency log.
6. **Metadata and proof**: encrypted group details, file padding, protocol description; then external audit.

## Disqualifiers in the document

The running app fails number 4 (the server can add a member whose client then receives keys) and only partly passes number 7 (keys can be verified, but changes raise no warning). Stages 3 and 5 close both.
