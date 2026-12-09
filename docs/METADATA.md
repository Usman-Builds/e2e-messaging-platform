# Metadata privacy: plan

Status: **plan only, nothing built.** It covers §12 of the requirements: sealed sender, encrypted profiles and private contact discovery. Each phase below changes what people see or what the server may enforce, so it needs a decision before work starts. Questions that need an answer are at the end.

## What the server knows today

Read from `prisma/schema.prisma` and `modules/`:

| What | Where | Readable by the server |
|---|---|---|
| Name, bio, picture of every person | `User.name`, `bio`, `avatar` | yes, plaintext; shown to others through `access` views |
| Email, phone, username | `User` | yes |
| Who is in each chat, who administers it | `Participation` | yes |
| Who sent each message, and to whom | `Delivery.senderDeviceId`, `recipientId`, set when a message is posted to `POST /mls/chats/:id/messages` | yes, and the sender is authenticated by session |
| When messages are sent and how big they are (padded to buckets) | `Delivery.createdAt`, `data` length | yes |
| Who is a friend of whom | `FriendRequest` | yes |
| Last seen, online state | `User.lastSeenAt`, sockets | yes, and shared per the privacy settings |
| Story viewers and likes | status module | yes |
| Group names, descriptions, pictures, message content, reactions, receipts | MLS payloads | **no** |

## Phase 1: encrypted profiles

Goal: the server stores a person's name, bio and picture only as ciphertext. People who are not their contacts see the username and nothing else.

- Each account has a random 256-bit **profile key**. Name, bio and picture reference are sealed under it (AES-256-GCM, padded) and stored as one blob in `User.profile`. The plaintext columns go away after migration.
- The key is shared with a person by an MLS application message in a chat that includes them, and with the account's own devices through the link bundle and the passphrase backup. It is replaced when a contact is removed or blocked, and the new key is sent to everyone who stays.
- Until a contact has the key they see the username. A friend request carries the key only once the request is accepted, so a stranger who sends a request sees a username and nothing else.
- Pictures: the file is encrypted like any attachment and uploaded to Cloudinary as ciphertext. Today profile pictures are uploaded unencrypted with a signed upload; that path (`utils/cloudinary.ts`, `/media/picture-signature`) is replaced.
- `access` views stop returning name, bio and avatar; the client fills them in after decrypting. Search by name (`/search`) moves to the client, over contacts it can decrypt.
- Migration: existing users have plaintext profiles. Each client, on next sign-in, generates its profile key, uploads the blob and deletes the plaintext columns; a later migration drops them. Until all clients have upgraded the server still serves plaintext for those users, so this has to ship in two steps.

What it does not hide: that a username exists, its friends and its chats.

Cost: about a week. It touches `access`, `friend`, `user`, notifications (push text must not contain names the server cannot read) and every place the client shows a name.

## Phase 2: private contact discovery

Goal: finding someone does not tell the server who you are looking for.

An honest limit first: the server must be able to look a handle up, or it cannot route anything. There are three options, and only the first can be built without trusted hardware:

1. **Keep username lookup, make it uniform.** Lookup is already by exact username only (`friend.service.ts` `findByUsername`; a friend request takes `receiverUsername`), with no email, phone or partial matching. What is left to do: rate limit it, and make the responses for unknown and unavailable usernames identical. The server still learns which usernames a person looks up. This is what we can do honestly.
2. **Hashed lookup.** Clients send a truncated hash of the handle. It hides nothing from a server that can hash a guess; it only costs it a little. Not worth the complexity.
3. **Private set intersection or a hardware enclave** (as Signal does with SGX). Needs infrastructure Render does not offer.

Plan: option 1, documented as a limit, not as private discovery. The requirement's wording ("private contact discovery") would stay marked **not met**.

Cost: one day.

## Phase 3: sealed sender

Goal: the server cannot see who sent a given message.

Today `POST /mls/chats/:id/messages` is authenticated by the sender's session, and the server uses that to decide who may post (`assertCanPost`), to rate limit, and to exclude the sender from delivery. Sealing the sender means the server cannot do the first two per person. The design that works:

- Each recipient chat has a **delivery token** derived from the group (MLS exporter, label `privy:delivery`). A message is posted with the token and no session. The server checks the token, not the person.
- The sender's device identity already travels inside the MLS ciphertext, so receivers still authenticate the sender.
- Consequences to accept: the server can no longer stop a removed member from posting until the group epoch changes (their token stops working at the next epoch, which a removal always causes); abuse limits move from per person to per chat and per network address; the network address still reveals a lot unless the client connects through a relay.
- `Delivery.senderDeviceId` is dropped. Read receipts and typing already travel inside the encryption.

What it does not hide: the sender's network address, the timing, and who receives (the server must deliver to devices). Real sender anonymity needs a mixnet or relay and is not on the table.

Cost: two weeks, and it changes the delivery API and its tests across server and client. This is the riskiest phase.

## Order

1. Phase 1 (largest privacy gain for the least risk).
2. Phase 2 (mostly deleting features and documenting).
3. Phase 3 only after phase 1, and only if you want it, because of what it takes from server-side abuse control.

After each phase `docs/E2EE.md` row §12 is updated to say what is and is not met. The row would still not read "Met" after all three: network addresses, timing and the chat graph stay visible.

## Questions that need an answer

1. Is it acceptable that people who are not contacts see only a username, and that friend requests no longer show a name or picture?
2. For phase 3, is losing per-person abuse control on posting acceptable?
