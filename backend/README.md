# Axiaway API server

The real backend for the Axiaway app: accounts, profiles, road reports, people nearby, rides (trips and
bookings), chat and live trips, for many users at once. The app talks to it through `src/services/live/`
when built with `EXPO_PUBLIC_BACKEND=live`; without it the app keeps using the built-in demo backend.

- **Database:** plain PostgreSQL 16 with PostGIS. Runs on Supabase or any Postgres host.
- **Server:** TypeScript on Node 22 (the HTTP code uses web `Request`/`Response`, so Deno and Bun work too).
- **Rules:** the same as the demo backend (`src/services/mock/`), which stays the behaviour reference; the
  server imports the app's own input checks, privacy helpers and rules from `src/`.
- **Design and decisions:** `docs/BACKEND_PLAN.md`, `docs/DECISIONS.md` ("Backend"), and the build plan
  `docs/superpowers/plans/2026-12-14-backend.md`.

## Run it on your computer

1. Install PostgreSQL 16 with PostGIS
   (Ubuntu: `sudo apt-get install postgresql-16 postgresql-16-postgis-3`; macOS: `brew install postgresql@16 postgis`).
2. Run `npm install` in the project's main folder first: the server uses code and packages of the app (without it,
   it stops with "Cannot find module 'zod'"). Then create the local database (role `axiaway`, password `axiaway`,
   **local only**) and apply the migrations:
   ```bash
   cd backend
   npm install
   npm run db:local
   ```
   On a Mac with Homebrew's PostgreSQL you will likely need `PSQL_ADMIN=psql npm run db:local` (not tried).
3. Start the server (restarts on changes):
   ```bash
   DATABASE_URL=postgres://axiaway:axiaway@127.0.0.1:5432/axiaway_dev \
   AXIAWAY_PEPPER=local-dev-pepper-change-me-0123456789 \
   CORS_ORIGINS=http://localhost:8081 \
   npm run dev
   ```
   Sign-in codes are printed in the server's output (`OTP_SENDER=log`, development only).
4. Run the app against it:
   ```bash
   EXPO_PUBLIC_BACKEND=live EXPO_PUBLIC_API_URL=http://localhost:8787 npx expo start
   ```
   On a phone, use your computer's address on the Wi-Fi network instead of `localhost`.

## Tests

```bash
cd backend
npm test            # every test file gets its own fresh database (needs the local Postgres above)
npm run typecheck
npm run lint
```

`test/live-adapter.test.ts` runs the app's own live services against the server, end to end.
`test/schema-safety.test.ts` fails if any table can be reached by anyone but the server.

## Settings (environment variables)

| Variable | Needed | What it does |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string. |
| `AXIAWAY_PEPPER` | yes | Secret, at least 32 characters. Keys the hashes of phone numbers, sign-in codes and IP addresses. Keep it secret and never change it (stored hashes would stop matching). |
| `PUBLIC_URL` | production | The public https address of this API, for example `https://api.example.com` (no trailing slash). The server puts it in the profile photo links it hands out (`<PUBLIC_URL>/v1/avatars/<id>`). **Required in production, and it must be `https`:** the server refuses to start without it. Elsewhere it defaults to `http://localhost:<PORT>`. |
| `PORT` | no | Default 8787. |
| `CORS_ORIGINS` | for the web app | Comma-separated web origins allowed to call the API. Phones need none. |
| `OTP_SENDER` | no | `log` prints sign-in codes (development). Production refuses to start until a real WhatsApp/SMS provider is added. |
| `REVIEWER_LOGINS` | no | `+9647XXXXXXXXX:123456` pairs: fixed codes for the App Store / Play reviewers' test numbers. No message is sent for them. |
| `DOCUMENT_STORE` | no | Where driver documents are kept: `fs:<folder>` (default `fs:./.data/documents`). Use private storage in production. |
| `CRON_SECRET` | for clean-up | Secret for `POST /v1/cron/cleanup` (header `X-Cron-Secret`). Without it the route answers 403. Call it every 10 minutes. |
| `TRUST_PROXY` | behind a proxy | `1` when every request reaches the server through a proxy or load balancer you run or trust. The server then takes the caller's address (used for the per-address rate limits) from the proxy's headers instead of the connection. Leave it off (the default) when clients connect directly, and never turn it on when requests can bypass the proxy: callers could then choose their own address. |
| `TRUST_PROXY_HOPS` | with `TRUST_PROXY` | How many proxies sit in front of the server (whole number of at least 1, default 1). Proxies *append* to `X-Forwarded-For`, so the first entry is whatever the caller wrote. The server counts this many entries from the **right**: with 1 it uses the last entry, the one your own proxy added. A header with fewer entries than this is not trusted, and the connection's address is used. |
| `CLIENT_IP_HEADER` | no | With `TRUST_PROXY`: the name of a header your proxy sets itself and overwrites, for example `cf-connecting-ip` (Cloudflare) or `fly-client-ip` (Fly.io). When it is set and present, its value is the caller's address and `X-Forwarded-For` is not read. |
| `DB_POOL_MAX` | no | Database connections (default 10). |
| `DB_PREPARE` | no | `0` for Supabase's transaction pooler (port 6543); default `1`. |
| `SESSION_TTL_DAYS` | no | Sign-in lifetime, extended while used (default 60). |
| `LOG_LEVEL` | no | `debug` for more detail; anything else is `info`. |
| `NODE_ENV` | production | `production` turns on the production checks above (https `PUBLIC_URL`, a real sign-in code provider, no test mode). |
| `AXIAWAY_TEST_MODE` | tests only | Used by the test suite: fake clock header and `/v1/test/*` routes. The server refuses to start with it when `NODE_ENV=production`. |

## How it talks to the app

- `POST /v1/rpc/<service>.<method>` with `{ "args": [...] }`, one method per contract method in
  `src/services/contracts.ts`. Answers `{ "data": … }` or `{ "error": { code, message, retryAfterS?, details? } }`.
- `Authorization: Bearer <token>` (sessions are random tokens, stored only as hashes), `X-Axiaway-Lang`
  (`en`, `ar`, `ckb`: names the server makes come in that language), `Idempotency-Key` on bookings, trips and
  reports so a retry after a lost answer never doubles them.
- `POST /v1/upload`: driver documents as raw bytes (5 MB at most), then sent as `upload:<id>`. Signed-in
  callers only: without a valid sign-in the answer is **401 before the body is read**, so nobody can make the
  server take in 5 MB without being known. The server waits up to 120 s for the whole request (the app waits 60 s,
  `LIMITS.uploadTimeoutMs`), and 15 s for the headers.
- `GET /v1/avatars/<id>`: a profile photo. No sign-in (image tags cannot send tokens); the ids are random and a
  new photo gets a new id, so answers are cached for a year. Other people see a profile photo as
  `<PUBLIC_URL>/v1/avatars/<id>`, never as what the sender typed. See "Profile photos" below.
- `GET /v1/health` for uptime checks (503 when the database does not answer).
- `POST /v1/cron/cleanup` with `X-Cron-Secret`: see "Clean-up" below.

Each call is one database transaction; rate limits, sign-in code checks and booking seat counts are enforced
in the database, so several server instances can run side by side.

Each call takes a shared lock on its user, so one person's own calls never wait for each other; deleting an
account takes the exclusive lock, waits for that person's running calls, and any call that starts after it is
answered `unauthorized`. Live polls take no lock. A call that runs longer than 10 s is cancelled by the database.

### Live updates

The app asks `realtime.poll` every few seconds while it is open (no open connections to keep). An answer
is `{ events, cursor }`, and the app sends the cursor back with its next poll.

- The cursor is opaque to the app. It is the text `<xid>:<id>`: the number of the database transaction that
  wrote the event, and the event's own number. A first poll without a cursor returns no events and a cursor
  for "now"; screens load their current data themselves.
- Events become visible **only once every older transaction on the database server (any database on it) has ended**. This keeps
  the order of the events the same as the order they were committed, so a poll can never skip one. The price: a
  transaction that stays open delays everybody's live updates until it ends (a delay, never a loss). See
  "Going live". At most 200 events come back per poll; a full page tells the app to poll again at once.
- A cursor that is malformed, or that this database has not reached yet (for example from before a restore
  from backup), is answered `invalid_input`; the app then drops it and starts again from "now". Events in the
  gap are lost, and screens reload their data as after any fresh start.
- Typing signals older than 10 s are not delivered; typing and "stopped" share one limit of 60 a minute per user.

### Profile photos

The app resizes the photo on the phone (longest side 512, 384, then 256 pixels) and sends it as a JPEG or PNG
data URI of at most 300 000 characters. The server does not keep what was sent: it checks the picture is really a
JPEG or PNG (the bytes decide, not the label), refuses one wider or taller than 2048 pixels, removes everything
that is not needed to draw it (EXIF with the GPS position, text chunks, trailing data, and extra segments between
the scans of a progressive JPEG) and stores the clean bytes in the database. A refused photo is `invalid_input`
(`too_big` or `unsupported`). New photos are limited to 20 a day per user; broken pictures count too. Old stored
values that are not `avatar:<id>` (links or data from earlier versions) show as no photo.

### Background work and shutdown

Sign-in codes are **sent after the answer**: `auth.requestCode` commits, answers at once and hands the code to the
provider in the background. This keeps a transaction from staying open while the provider is slow, and makes
numbers with an account answer as fast as numbers without one. If the provider fails, the code is withdrawn and
the one-minute resend wait is removed so the person can ask again at once; the hourly count stays. On
`SIGTERM`/`SIGINT` the server stops accepting requests, waits up to 5 s for such background work, and then closes
the database.

### Clean-up

`POST /v1/cron/cleanup` (header `X-Cron-Secret`, every 10 minutes) answers the number of rows it dealt with per
kind. It:

- **ends trips nobody ended:** a started trip older than 12 hours is completed (riders not marked as picked up
  count as completed, not no-show, so both sides can rate); a scheduled trip whose start window closed is
  cancelled as if the driver cancelled it. Up to 200 of each kind per run, each in its own transaction with the
  usual chat messages and live updates (`tripsAutoCompleted`, `tripsExpired`); deletes live positions of trips
  that are not started (`tripLive`);
- deletes sign-in code rows after a day (they hold the phone number), expired lockouts, ended sessions after
  7 days, rate-limit counters and idempotency keys past their window, realtime events after 3 days, shared
  positions after 10 minutes, traffic samples after a day;
- deletes uploads never used in a verification request after a day (the files too), profile photos nobody
  uses after an hour, and files of deleted accounts that could not be removed right away (`documents`).

## Going live (needs your accounts — nothing has been created yet)

1. **Database:** a Postgres 16 with PostGIS (e.g. a Supabase project, region close to Iraq such as Frankfurt).
   Apply the migrations with `DATABASE_URL=… npm run migrate`. Turn on daily backups.
   **Keep transactions short:** set `idle_in_transaction_session_timeout` to about 30 s
   (`alter database <name> set idle_in_transaction_session_timeout = '30s'`), and **nobody should keep a
   transaction open on the production database** (no `begin;` left waiting in a SQL console, no long reports or
   migrations in one transaction). Live updates only become visible once every older transaction has ended, so
   one open transaction (in any database on that server) delays every user's live updates until it ends.
2. **Server:** any Node 22 host (a small VM, Fly.io, Railway, Render…) with the settings above, behind HTTPS.
   Set `PUBLIC_URL` to its https address, and `TRUST_PROXY` (with `TRUST_PROXY_HOPS` or `CLIENT_IP_HEADER`) when a
   proxy sits in front. Stop it with `SIGTERM` so running work finishes (up to 5 s) before the database closes.
3. **Sign-in codes:** a WhatsApp Business / SMS provider account (docs/COSTS.md §4); the sender is added to
   `src/core/otp-sender.ts` with its keys. Codes are sent in the background after the answer.
4. **Driver documents:** private storage (a Supabase Storage bucket or S3) in place of the local folder.
5. **Clean-up:** a scheduler calling `POST /v1/cron/cleanup` every 10 minutes (it also ends trips nobody ended).
6. **App builds:** `EXPO_PUBLIC_BACKEND=live` and `EXPO_PUBLIC_API_URL=https://…` in the store build profiles.
