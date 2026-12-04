# Deploying

Render runs the two apps (`render.yaml`), Neon holds the database, Cloudinary holds encrypted files and Cloudflare provides TURN. These steps have not been run against live accounts; free-tier terms change, so check them.

Read the status in [E2EE.md](E2EE.md) before launching to real users.

## 1. Neon

Create a project. Copy two connection strings:

- `DATABASE_URL`: the **pooled** one. Add `&pgbouncer=true`.
- `DIRECT_URL`: the **direct** one. Migrations run over it at each start.

## 2. Cloudinary

- From the dashboard: cloud name, API key and API secret, for the API service.
- Create an **unsigned** upload preset, restricted to images with a size limit, for profile pictures. These pictures are **not** encrypted (group pictures are, and do not go there).
- The free plan refuses raw files above 10 MB, so attachments are limited to 10 MB there. On a larger plan raise `MAX_UPLOAD_MB` and `NEXT_PUBLIC_MAX_FILE_MB` together (the app supports up to 25).

## 3. STUN and TURN

Cloudflare Realtime TURN: create a TURN key and set `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_API_TOKEN` on the API. Callers receive credentials valid for 12 hours; the token stays on the server. At the time of writing the free allowance was 1,000 GB.

Any other provider works through `STUN_URL`, `TURN_URL` (comma separated), `TURN_USERNAME` and `TURN_CREDENTIAL`.

## 4. Render

1. New, Blueprint, and select the repository.
2. Enter the values marked `sync: false`. `FRONTEND_URL` is the web service's address and `NEXT_PUBLIC_API_URL` the API's, both without a trailing slash.
3. `NEXT_PUBLIC_*` values are built into the web app: redeploy it after changing one.

The API checks its settings at start and refuses a `JWT_SECRET` under 32 characters or a missing `FRONTEND_URL`. Health check: `/health`.

## 5. Optional integrations

- Google sign-in: set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_CALLBACK_URL=https://<api>/auth/google/callback`.
- Browser push: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
- Email and SMS: `SMTP_URL`, `MAIL_FROM`, `TWILIO_*`.

## Limits of this setup

- The migration to MLS removes messages, old keys and stories from an existing database.
- Encrypted files are deleted from the server after 30 days.

- Free Render services sleep after 15 minutes without traffic and take about a minute to wake. While asleep, scheduled and disappearing messages, story expiry and missed-call timeouts wait.
- Run **one** API instance: the scheduler, rate limits, presence and call heartbeats are held in memory.
