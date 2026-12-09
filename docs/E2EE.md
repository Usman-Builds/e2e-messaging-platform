# End-to-end encryption: status and design

Measured against *E2EE Platform Requirements: Messaging, Media & Calls* (no longer kept in the repo).

**The app does not fully meet that document.** Messages, files, stories, group details, call set-up and group call media are end-to-end encrypted, devices are linked through one another and account keys are published in a transparency log. Still missing: an independent audit and the other proof in §13, sealed sender, encrypted profiles and private contact discovery (§12). The protocol is described in `PROTOCOL.md`.

## Decisions (2026-12-04)

- Replace the earlier scheme with MLS (RFC 9420) for one-to-one and group chats.
- Start clean: existing keys and messages are not carried over. Accounts and contacts stay.
- Host on Render, with Neon for PostgreSQL, Cloudinary for encrypted files and a hosted STUN/TURN service.

## Status

| § | Requirement | State | Note |
|---|---|---|---|
| 1 | Keys generated on the device, never sent in plaintext | Met | |
| 1 | Each device has its own keys | Met | |
| 1 | Secure key storage on the device | Partial: local data is encrypted under a non-extractable key in IndexedDB; a browser has no hardware keystore | |
| 2 | Prekeys for offline recipients, signed by an identity | Met (MLS key packages) | |
| 2 | Post-quantum hybrid key exchange | Met (X-Wing suite) | |
| 3 | Sender authentication, integrity | Met | |
| 3 | Forward secrecy, post-compromise security | Met: message keys are used once; a device replaces its group keys on every change it makes and at least weekly while in use. A device that stays offline cannot refresh | |
| 3 | Replay protection | Met | |
| 3 | Detecting dropped or reordered messages | Met: per-device sequence numbers, shown as a notice | |
| 4 | Server cannot add a hidden member or device | Met: only member-signed commits change membership, and devices must be certified by the account key | |
| 4 | Members told of joins and leaves; keys rotate | Met, derived from the signed commits | |
| 4 | Encrypted group name and picture | Met: held only by members' devices. Who is in a group and who administers it is known to the server | |
| 5 | Files, names, types and thumbnails encrypted, integrity checked | Met | |
| 5 | File size padding | Met: padded to size buckets before encryption | |
| 6 | Call signalling over the encrypted channel | Met | |
| 6 | Call verification code | Met: eight digits from the MLS exporter and both DTLS fingerprints | |
| 6 | Group calls the media server cannot read | Met with our own frame format modelled on SFrame, not the RFC 9605 wire format: each frame is encrypted under a per-participant key from the chat's MLS group. Every frame is signed by its sender's device key, so a member cannot pose as another. Tested through the live media server between browsers on one machine | |
| 7 | Safety numbers | Met | |
| 7 | Warning when a contact's key changes | Met | |
| 7 | QR comparison and marking a contact verified | Met | |
| 7 | Key transparency | Met in a simple form: an append-only Merkle log that every device downloads in full. No independent auditors yet | |
| 8 | New devices linked through a trusted device | Met: QR or typed code, approved on a signed-in device. The passphrase remains as recovery | |
| 8 | Device list, notice when one is added | Met | |
| 8 | Remote revocation with key rotation | Met. A revoked device is asked to erase itself, which a hostile one can ignore; for a stolen device also reset the account key | |
| 8 | History moves device to device, encrypted | Met on linking. Attachments older than the server's 30 days are not carried over | |
| 9 | Backup readable only with the user's secret | Met: only the account key is backed up (Argon2id). There is deliberately no message backup | |
| 10 | Server never processes plaintext | Met | |
| 10 | Ciphertext deleted after delivery | Met: per-device queue, deleted on acknowledgement or after 30 days. Files expire after 30 days | |
| 11 | Push carries no message content | Met | |
| 11 | Content security policy, no analytics | Met | |
| 11 | Web client code trust | Inherent weakness of web delivery; disclose it | |
| 12 | Message size padding | Met | |
| 12 | Sealed sender, encrypted profiles, private discovery | Missing. Names, pictures and bios of people are readable by the server. Plan, with open questions: `docs/METADATA.md` | |
| 12 | Minimal metadata | Partial: reactions, receipts, pins, deletions and group details are inside the encryption; who talks to whom and when is not | |
| 13 | Published specification | Met: `PROTOCOL.md` | |
| 13 | Independent audit, bug bounty, reproducible builds | Not met. Prepared: `SECURITY.md` (private reporting, no cash rewards), `docs/AUDIT.md` (scope to hand an auditor), `docs/REPRODUCIBLE.md` (two builds on one machine match; nothing compares the live site). The audit and a funded bounty need outside parties. Required before claiming E2EE credibly | |

## Design of the MLS core

- Cipher suite `MLS_256_XWING_AES256GCM_SHA512_Ed25519`: X-Wing (X25519 with ML-KEM-768), AES-256-GCM, Ed25519. It uses a private-use code point, so it does not interoperate with other MLS clients.
- Library: `ts-mls` 2.0.0, MIT. **Its README states it has had no formal security audit.** The version is pinned; check its advisories before upgrading or releasing.
- Each account has an Ed25519 identity key. Each device has its own signature key, certified by the account key. Clients refuse uncertified devices and pin each user's account key on first sight.
- Every conversation is an MLS group whose leaves are devices. Membership changes only through commits signed by a member; external commits are rejected.
- Application messages are padded before encryption. The group id names the chat, so a welcome cannot be redirected.
- The server's role is delivery: store key packages, accept at most one commit per epoch, and queue messages per device.

A key must be in the transparency log to be accepted at first contact. Comparing safety numbers remains the only proof that does not depend on the server behaving consistently.

## How the app uses it

- `client/src/lib/messaging/engine.ts` runs one device: it drains the server's queue, keeps each group in step with its chat, and holds the only copy of the messages, encrypted in IndexedDB.
- Linking: the new device shows a random 128-bit code that never reaches the server. It authenticates the new device's fresh X-Wing key with it; the approving device answers with the account key and the history under a key derived from both. The server only relays, for ten minutes.
- Every device holds the account key, so it can certify itself. Removing a device therefore protects against a lost session, not against someone who extracted its keys; that needs a reset.
- Reactions, pins, deletions and receipts are encrypted application messages. Stars, "delete for me" and search are local. Disappearing messages carry their lifetime inside the encryption.
- The server cannot add anyone. A device admits a person only if it already agrees they belong or the user adds them; anyone else listed in a chat is shown as unable to read it.
- Scheduled messages are sent by the sender's device, so only while the app is open.
- Logging out discards the local storage key. The passphrase restores it, with the history.
- Stories use a one-off key sealed to each contact's post-quantum story key, and are signed by the author's account key. Replies to them are encrypted messages; who viewed and liked them is known to the server.
- A group's name, description and picture are encrypted messages. Whoever adds a device passes them on. Groups made before this change lose their old name until an admin sets one.
- A changed account key raises a warning in the chat. For a verified contact nothing is shared with the new key until approved.
- Key transparency: the server appends every account key to a log hashed as in RFC 6962. Each device downloads the whole log, checks that it only grows and matches the server's root, refuses keys that are not in it, and warns if a key it does not know appears under its own account. Senders include their tree head inside encrypted messages, so a server showing two people different logs is caught when they talk. Limits: downloading the whole log suits a modest user base, a split view is only noticed between people who exchange messages, and nobody outside audits the log yet. The log keeps a user number and public key after an account is deleted.

## What is left

- **Outside proof (§13)**: an independent audit, including of `ts-mls`; a bug bounty; reproducible builds checked against the live site. These need other people or a release process; the groundwork is in `SECURITY.md`, `docs/AUDIT.md` and `docs/REPRODUCIBLE.md`.
- **Metadata (§12)**: sealed sender, encrypted profiles, private contact discovery. Planned in `docs/METADATA.md`, waiting for a decision.
- **Group calls (§6)**: the media server sees who is in a call, their network addresses and the size and timing of frames. The frame format has had no outside review.

## Disqualifiers in the document

The two the earlier scheme failed (the server could add a member, and key changes raised no warning) are closed.
