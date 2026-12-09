# Privy protocol

What the app does on the wire and on the device. It has not been reviewed by anyone outside the project. Status against the requirements is in `E2EE.md`.

## Parties and trust

The **server** authenticates sign-ins, orders and relays messages, stores ciphertext until delivered and publishes keys. It is not trusted with content, with group membership or to name anyone's key. A **device** is one browser profile. An **account** is a person, with any number of devices.

Not protected against: a server that sends altered web client code, a compromised device, and analysis of who talks to whom and when.

## Primitives

| Use | Algorithm |
|---|---|
| Group protocol | MLS 1.0 (RFC 9420), `ts-mls` 2.0.0 |
| Cipher suite | `MLS_256_XWING_AES256GCM_SHA512_Ed25519` (X-Wing = X25519 + ML-KEM-768; private-use code point) |
| Account and device signatures | Ed25519 |
| Key derivation outside MLS | HKDF-SHA-512 |
| Symmetric encryption outside MLS | AES-256-GCM, random 96-bit IV |
| Passphrase backup | Argon2id (19 MiB, 2 passes, 1 lane) |
| Key log | SHA-256 Merkle tree as in RFC 6962 |

Randomness comes from the Web Crypto generator.

## Padding

`pad(x)` is a 4-byte big-endian length, `x`, then zeros, up to 256 bytes or, above that, the next multiple of `2^max(8, floor(log2(n)) - 3)` where `n = len(x) + 4`. It is applied to MLS application plaintext and to files.

## Identity

- Each account has an Ed25519 key pair made on its first device.
- Each device has its own MLS signature key. Its MLS basic credential is `{userId, deviceId, accountKey, signature}`, the signature being by the account key over `privy:device:v1|userId|deviceId|deviceKey`.
- Members reject a credential that is not so certified, pin the first account key seen for each user, and reject a group holding two account keys for one user.
- A different key later is a **change**: shown to the user; for a contact marked verified, refused until approved.
- **Safety number**: SHA-512 of `privy:safety:v1|id:key|id:key` (lower user id first), as twelve groups of five digits. The QR form is `PRIVYSAFE:1:<own user id>:<sixty digits>`.

## Key transparency

- On each new account key the server appends `(index, userId, key)` to one log. A leaf is `SHA-256(0x00 || "privy:key-log:v1|index|userId|key")`, a node `SHA-256(0x01 || left || right)`.
- A client downloads all entries, recomputes the root, requires it to extend what it saw before and to equal the server's, and refuses any account key absent from the log.
- A client warns if the newest entry for its own user is not its own key.
- Each sent message carries the sender's tree head `{size, root}`; a recipient whose log disagrees at that size warns.

## Conversations

- Every chat, including one-to-one, is an MLS group. The group id is `privy:chat:<chat id>:<random>`; a welcome naming another chat is refused.
- Devices publish single-use key packages (20, refilled below 10) and one last-resort package. Lifetime 90 days.
- The server accepts one commit per epoch. A commit is saved locally as pending, and adopted only once the server has taken it. External commits and proposals from non-members are rejected.
- A device adds another only if it already agrees the person belongs, or its user is adding them now. It removes devices the server reports revoked and people no longer in the chat. Every commit refreshes the committer's keys; a device that has not committed to a group for seven days does so, with no other change, the next time it uses it.
- Group state is saved before its output leaves the device. All work on a group runs under one lock per account.
- A device that cannot apply a commit asks to be removed and added again.

## Messages

MLS application messages carrying `pad(JSON)` with a per-sender sequence number `seq`; gaps are shown to the user. Kinds:

| `t` | Contents |
|---|---|
| `message` | id, time, type, content (text, attachments), quote, forwarded flag, lifetime, key log head |
| `reaction`, `pin`, `delete` | target message id. Deleting another's message is honoured only from a group admin |
| `receipt` | delivered or read, message ids |
| `details` | a group's name, description, inline picture and version |

**Group details**: changes are honoured from admins, the higher version winning. A newly added device accepts what the member who added it passes on, until an admin's copy replaces it. Pictures must be inline JPEG, PNG or WebP of at most 40,000 characters.

Which users are admins is decided by the server.

## Files

A random 256-bit key per file. `pad(file)` is encrypted with AES-GCM, additional data `file`; a preview with the same key, a new IV and additional data `preview`. Key, IVs, name, type and size travel inside the message.

## Calls

- Offers, answers and candidates are encrypted with the MLS exporter secret (label `privy:call`, context `call:<call id>`), which also serves as additional data.
- The **call code** is eight digits (six bytes from the exporter, read as a number, modulo 10^8; label `privy:call-code`, context: call id and both DTLS fingerprints, sorted).
- One-to-one media is DTLS-SRTP between the two browsers, possibly through a TURN relay.

## Group calls

Each participant holds one connection to a forwarding server (Cloudflare Realtime SFU), which the API drives. Audio is Opus and video VP8. DTLS-SRTP protects each hop; the frames inside are encrypted end to end.

- **Sender key**: MLS exporter secret of the chat's group, label `privy:media`, context `<call id>|<user id>|<device id>|<join key>`, used for AES-256-GCM. The join key is 128 random bits chosen by the API each time someone joins, and keys change with every epoch of the group.
- A receiver derives a key only for a device its own group state lists as a member.
- **Frame**: clear header, ciphertext and tag, signature (64 bytes), IV (12 bytes), epoch (4), header length (1), version `2`. The clear header is 1 byte of Opus, or 10 (key frame) or 3 bytes of VP8. Additional data is the header followed by epoch, length and version.
- **Signature**: Ed25519 by the sender's device signature key, the one in that device's leaf of the MLS group, over `"privy:frame:v2|"`, the sender id (`<user id>:<device id>:<join key>`), a zero byte, then the clear header, ciphertext and tag, and the trailer. Every member holds every sender's frame key, so the key alone cannot say who sent a frame. A receiver takes the public key from its own group state, never from the server, and drops a frame whose signature does not verify before decrypting it. A frame is also refused if the server delivers it in another sender's place, because the sender id is signed.
- **IV**: 4 random bytes per join, then an 8-byte frame counter. A receiver accepts a counter once, within a window of 4096.
- A frame that cannot be sealed is not sent; one that cannot be opened is not played.
- Removing a member makes a new epoch, whose keys they cannot derive. The API also stops forwarding to and from them.
- The **call code** is eight digits from the exporter, derived the same way (label `privy:call-code`, context `<call id>|group`). It matches for everyone holding the same group keys.

Cost: 64 bytes per frame, which is about 25 kbit/s more for a sender's audio (50 frames a second), and one signature check per received frame. A device key is used here as well as for MLS; the label above keeps the two apart.

## Stories

A random key encrypts the content (additional data `privy:status:v2|<author>`): `{ text?, file?, background? }`, where `background` is one of a fixed list of colours behind a status of words alone, and anything else is ignored. Text and drawings added to a picture are painted into it before it is encrypted. It is sealed with HPKE to each contact's story key, an X-Wing pair derived from the account secret and signed by the account key. The author signs `privy:status:v2|author|iv|ciphertext|mediaId` with the account key.

A reply to a story is an ordinary message in the chat with its author, whose quote has the id `status:<story id>`. Views and likes are not encrypted: the server records who saw or liked which story, and when, and tells only the author.

## Linking a device

1. The new device generates a 128-bit secret, shown as a QR code or 26 characters, and an X-Wing key pair.
2. It sends the public key with `HMAC-SHA-512(HKDF(secret, "privy:link:proof:v1"), "privy:link:v1|userId|publicKey")`, truncated to 256 bits.
3. The trusted device, given the code, checks the proof, then returns the account secret and references to the encrypted history. They are under AES-GCM with key `HKDF(hpke_secret || secret, "privy:link:bundle:v1")`.
4. The new device checks the account key against the published one, then joins each group with its own device key.

Requests last ten minutes and can be collected once.

## Storage

- **Server**: account data, contacts, who is in which chat and with what role, device names and public keys, key packages, undelivered ciphertext (deleted on acknowledgement, or after 30 days), encrypted files (30 days), the account secret sealed with the passphrase (additional data `privy:account-backup:v1`), call and notification records, the key log.
- **Device**: messages, group states, pins and group details in IndexedDB, encrypted under a non-extractable AES key. Logging out discards that key; the passphrase recovers a wrapped copy. A device removed by its owner erases its store when told, whether it is told at once or on its next request. A hostile one can ignore this.

## Changing this

Strings beginning `privy:` bind ciphertext or signatures to a purpose. Changing one breaks existing data.
