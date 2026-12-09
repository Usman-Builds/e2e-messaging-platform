# Security policy

Privy is an end-to-end encrypted messenger. It has **not** had an independent security audit, and its MLS library (`ts-mls`) says it has not either. Do not rely on it for anything where a failure could harm someone. Status against the requirements: `docs/E2EE.md`.

## Reporting a problem

Report privately, not in a public issue or pull request.

- Use **GitHub's private vulnerability reporting**: the repository's *Security* tab, then *Report a vulnerability*.

Please include what you found, how to reproduce it, what an attacker gains, and the commit you tested. We aim to answer within 7 days and to fix or explain within 90. Tell us if you plan to publish, and we will agree a date.

## In scope

- The client (`Code/client`) and API (`Code/server`) as deployed from `master`.
- Anything that lets the server, another user or a network attacker read messages, files, stories or call media, forge a sender, add a member or device without a member's signed change, or defeat key verification, key transparency, device linking or the passphrase backup.
- The wire formats in `docs/PROTOCOL.md`, including the group call frame format, which has had no outside review.
- Authentication, sessions, two-factor and authorisation on the API.

## Out of scope

- Findings already listed as limits in `docs/E2EE.md` and `docs/PLAN.md`, such as the server seeing who talks to whom, profile names being readable, and the risk inherent in web-delivered code.
- Denial of service by volume, spam and social engineering.
- Vulnerabilities in Render, Neon, Cloudinary or Cloudflare themselves; report those to the vendor.
- Reports from automated scanners with no demonstrated impact.

## Testing rules

Test only with accounts you created. Do not read or change other people's data, and stop as soon as you have shown the problem. Do not run load tests against the live service.

## Rewards

There is no cash reward programme. We will credit you in the fix and in release notes if you wish. A paid bounty needs funding and a platform, which the project does not have yet; `docs/E2EE.md` lists it as still missing.

## Supported versions

Only the latest commit on `master`.
