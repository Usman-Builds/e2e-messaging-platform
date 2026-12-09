# Preparing for an independent audit

An audit needs people outside the project, so this document cannot make one happen. It is what to hand an auditor, so the money and time go on review and not on finding their way around.

## What to ask for

1. **Cryptographic protocol review** of `PROTOCOL.md` and the code that implements it, including the choices that are ours and not from a standard:
   - the cipher suite `MLS_256_XWING_AES256GCM_SHA512_Ed25519`, which uses a private-use code point;
   - device certificates, account key pinning and the key transparency log (`client/src/lib/messaging/keylog.ts`, `server/src/modules/mls/key-log.service.ts`);
   - device linking and the passphrase backup (`messaging/link.ts`, Argon2id parameters);
   - the group call frame format (`client/src/lib/calls/frames.ts`): per-sender keys from the MLS exporter, per-frame Ed25519 signatures, IV and replay handling;
   - encrypted files and stories (`lib/files.ts`, the story key sealing).
2. **Review of the MLS library** `ts-mls` 2.0.0 as used here. It is pinned. This is the largest single dependency on the security of messages.
3. **Web application security test** of the API and client: authentication, sessions, two-factor, authorisation, the content security policy, cross-site scripting, the service worker, and anything that could let the server operator or an attacker ship code that reads keys.
4. **Server review** that it cannot add a member or device, cannot read content, and keeps nothing it says it deletes.

## What to give them

- This repository at a tagged commit, and `docs/E2EE.md` (claims and known gaps), `docs/PROTOCOL.md` (wire format), `docs/PLAN.md` (departures and limits), `CLAUDE.md` (architecture).
- A disposable environment: `docker compose up -d` in `code/server` starts PostgreSQL; `docs/DEPLOY.md` covers the rest. Call tests need Cloudflare Realtime credentials of their own.
- The test suites, which show what is already checked: `npm test` and `npm run test:integration` in `code/client`, `npm test` and `npm run test:e2e` in `code/server`.

## Known gaps the auditor should not have to find

These are in `docs/E2EE.md`: the server sees the chat graph, timing and network addresses; profiles are readable by the server (plan in `docs/METADATA.md`); the media server sees call participants and frame sizes; web delivery means the server operator could ship altered code; no independent log auditors exist for key transparency.

## Order of work

Audit the protocol and `ts-mls` first, because a flaw there changes the rest. A bounty (`SECURITY.md`) is worth opening after the first audit's findings are fixed, so that it is not spent on what an auditor would find.

## Reproducible builds

`code/client/scripts/build-manifest.mjs` prints a hash of every file the web build serves, and the build id is fixed by `BUILD_ID`, so two builds of one commit can be compared. See `docs/REPRODUCIBLE.md` for what is and is not reproducible.
