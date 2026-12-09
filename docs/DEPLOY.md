# Deploying

Render runs the two apps (`render.yaml`), Neon holds the database, Cloudinary holds encrypted files and Cloudflare provides TURN and the media server for group calls. The deployment steps have not been run against live accounts (the call services have, from a local machine); free-tier terms change, so check them.

Read the status in [E2EE.md](E2EE.md) before launching to real users.

## 1. Neon

Create a project in the same region as the services (`render.yaml` says Singapore). Copy two connection strings:

- `DATABASE_URL`: the **pooled** one. Add `&pgbouncer=true`.
- `DIRECT_URL`: the **direct** one. Migrations run over it at each start.

## 2. Cloudinary

- From the dashboard: cloud name, API key and API secret, for the API service.
- No upload preset is needed. The API signs each profile picture upload, which allows image files only and one picture per account. These pictures are **not** encrypted (group pictures are, and do not go there).
- The free plan refuses raw files above 10 MB, so attachments are limited to 10 MB there. On a larger plan raise `MAX_UPLOAD_MB` and `NEXT_PUBLIC_MAX_FILE_MB` together (the app supports up to 25).

## 3. Calls: TURN and group calls

Cloudflare Realtime needs a payment method before either can be set up. At the time of writing 1,000 GB a month was free, shared between the two, then $0.05 per GB. There is no hard spending limit for it: set a budget alert (Manage Account, Billing, Billable Usage).

Cloudflare Realtime TURN: create a TURN key and set `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_API_TOKEN` on the API. Callers receive credentials valid for 12 hours; the token stays on the server. At the time of writing the free allowance was 1,000 GB.

Any other provider works through `STUN_URL`, `TURN_URL` (comma separated), `TURN_USERNAME` and `TURN_CREDENTIAL`.

Group calls: create a Realtime **SFU app** and set `CLOUDFLARE_SFU_APP_ID` and `CLOUDFLARE_SFU_APP_SECRET` on the API. Group chats show no call buttons while these are empty. `GROUP_CALL_MAX_PARTICIPANTS` (default 8) and `GROUP_CALL_MAX_MINUTES` (default 120) bound usage; they do not cap the bill.

## 4. Render

1. New, Blueprint, and select the repository. It creates the **Privy** project with a `production` environment holding both services.
2. Enter the values marked `sync: false`. `FRONTEND_URL` is the web service's address and `NEXT_PUBLIC_API_URL` the API's, both without a trailing slash.
3. `NEXT_PUBLIC_*` values are built into the web app: redeploy it after changing one.

The API checks its settings at start and refuses a `JWT_SECRET` under 32 characters or left as the example placeholder, or a missing `FRONTEND_URL`. Two-factor secrets are stored sealed under a key derived from `JWT_SECRET`, or from `DATA_KEY` if you set one; changing either one makes them unreadable and those users must set up 2FA again, so set `DATA_KEY` once and keep it. Health check: `/health`.

## 5. Optional integrations

- Google sign-in: set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_CALLBACK_URL=https://<api>/auth/google/callback`.
- Browser push: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
- Email and SMS: `SMTP_URL`, `MAIL_FROM`, `TWILIO_*`. Setting `SMTP_URL` and `MAIL_FROM` also turns on email confirmation: a new account cannot sign in until its owner opens the link mailed to it, and sign-up answers the same for an address that already has an account. Accounts that exist when the feature first ships count as confirmed; ones created while mail was off must confirm (the sign-in page offers to resend the link). `EMAIL_VERIFICATION=off` keeps mail without the requirement. An account that was asked to confirm and has not within 24 hours is deleted, so an address cannot be held by someone who does not own it; accounts made while mail was off are never deleted this way.

## Limits of this setup

- The migration to MLS removes messages, old keys and stories from an existing database.
- Encrypted files are deleted from the server after 30 days.

- Free Render services sleep after 15 minutes without traffic and take about a minute to wake. While asleep, scheduled and disappearing messages, story expiry and call timeouts wait.
- Run **one** API instance: the scheduler, rate limits, presence and call heartbeats are held in memory.
