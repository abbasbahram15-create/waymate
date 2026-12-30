# Axiaway: backend plan

Written 14 December 2026. Goal: replace the in-process demo backend (`src/services/mock/`) with a real server that implements the **same interfaces** (`src/services/contracts.ts`, shapes in `src/services/types.ts`), so the app only flips `EXPO_PUBLIC_BACKEND=live`. No screen changes. Costs and vendor choices come from `docs/COSTS.md`; this plan does not change them.

> **As built (14 Dec 2026):** the plan below was written before the server was built. The server is the Node package `backend/` (setup, settings and routes: `backend/README.md`), the app's adapter is `src/services/live/`, and the reasons for every difference are in `docs/DECISIONS.md` ("Backend"). In short: plain Postgres + PostGIS and our own sessions instead of Supabase Auth, Edge Functions and Realtime; live updates by polling; one RPC route instead of one endpoint per method. Not built yet: push notifications, the routing and search gateway (OSRM, Photon), the admin panel and the real WhatsApp/SMS sender.

## 1. Principles

1. **The contract is the spec.** Additive changes only. The live adapter lives in `src/services/live/` and is selected in `src/services/index.ts` (today it always builds the mock; `createLiveServices` is the one new branch). Routing and geocoding keep their OSM clients, pointed at our own servers by `EXPO_PUBLIC_OSRM_URL` and `EXPO_PUBLIC_PHOTON_URL`.
2. **Privacy is enforced on the server.** Clients never read tables. Every response is built field by field for one viewer, exactly as `src/services/mock/views.ts` does (section 5).
3. **One copy of the rules.** The server imports the pure TypeScript that already exists: `src/services/rules/` (report lifetimes, `applyVote`, `shouldRemove`, reputation levels), `src/utils/privacy.ts` (grid snapping, plate masking), `src/utils/validation.ts` (zod schemas, `sanitizeText`, `LIMITS`), `src/utils/geo.ts`. Do not rewrite them in SQL; call them from the server code.
4. **Same tests on both backends** (section 13).
5. **Survives internet cuts** (section 11): idempotent writes, no hard dependency on realtime.

## 2. Recommended stack

Consistent with COSTS section 4.

| Part | Choice | Notes |
|---|---|---|
| Database, auth, realtime, storage | **Supabase Pro** (Postgres + PostGIS), **Frankfurt** (no Middle East region), custom domain `api.<our domain>` | $25-$35/month at pilot. The custom domain lets us move fast if a country blocks `supabase.co`. Free plan only while building (no backups, pauses after a week idle). |
| API logic | **TypeScript package `backend/`** deployed as **Supabase Edge Functions**; hot reads as Postgres functions | The code that imports `src/services/rules`, `src/utils/*`. If Edge Function limits or latency hurt, the same package runs as a small Node service on the OSRM server; contract tests make it swappable. |
| Routing | **OSRM** with Geofabrik Iraq extract (88 MB) | Hetzner or DigitalOcean 8 GB droplet ($7-$48/month); spare server at growth. |
| Place search | **Photon** (Iraq-only index, ar/ckb/en names) on the same server | Optional capped Google search fallback through our server only. |
| Phone map | Google Maps on phones with Google's free traffic layer (keys restricted to the app; **no Map ID**) | Web preview keeps MapLibre + OpenFreeMap. |
| Login codes | WhatsApp first (Meta Cloud API at $0.0079 a code, or OTPIQ about 25 IQD), SMS fallback (OTPIQ, BulkSMS Iraq; Infobip for emergencies) | Plugged in through the Supabase Send SMS Hook or our own Edge Function (section 7). |
| Push | Expo push service + FCM (Android) and APNs (iOS, key from the Apple account) | $0. |
| Cron / queues | `pg_cron` + `pg_net` or Edge Function schedules; outbox table for push | |
| Backups | Supabase daily backups + **weekly copy to Cloudflare R2** | Point-in-time recovery only at 50k+ users ($100/month). |
| Admin panel | Private web app (Cloudflare Pages) on Supabase Auth with a staff role and MFA | Section 10. |
| Monitoring | Sentry free, UptimeRobot free, Supabase logs and advisors | |

Not chosen on purpose: Firebase Auth SMS ($0.22 a code), Twilio ($0.55 a code), streaming everyone's position (over $10,000/month at 100k users), Google routing for every request.

New app dependencies at M1 (install with `npx expo install`, one person touches `package.json`, note in DECISIONS.md): a Supabase or plain fetch client. Push tokens also need the EAS project id in `app.config.ts` (`extra.eas.projectId`, created by `eas init`); it is not there yet.

> **As built (14 Dec 2026):** the app got no Supabase client. It talks to `POST /v1/rpc/<service>.<method>` with plain `fetch` (`src/services/live/`); `expo-image-manipulator` was added for profile photos (DECISIONS). The server runs as a Node 22 process (`npm start` in `backend/`), not as Edge Functions; its HTTP code uses web `Request`/`Response`, so Deno and Bun still work. Documents and photos are kept by the server itself (`DOCUMENT_STORE`; the `app.avatars` table), not in Supabase Storage. Backups, R2 copies, monitoring and the admin app are not set up.

## 3. Data model

Postgres + PostGIS (`geography(Point,4326)` for points, `geography(LineString,4326)` for traffic, GiST indexes). All ids are `uuid` (the contract's `ID` is an opaque string). All tables have RLS on with **no policy for `anon`/`authenticated`** except where listed; the API uses the service role. Times are `timestamptz` (UTC); `LocalDate`/`LocalTime` are stored as `date`/`time` in Asia/Baghdad.

| Table | Key columns | Source type |
|---|---|---|
| `users` | id, `phone_e164` (unique, private), display_name, alt_names jsonb, avatar_color, avatar_path, languages[], rating_sum, rating_count, reputation, home_place jsonb, work_place jsonb, visibility (`visible`/`anonymous`/`ghost`), share_driver_area, member_since, suspended_at, deleted_at | `Me`, `PublicProfile` |
| `user_blocks` | blocker_id, blocked_id (PK both) | block/unblock |
| `user_reports` | id, reporter_id, target_id, reason (`ReportUserReason`), details, status, created_at | `reportUser` |
| `otp_requests` | id (= requestId), phone_hash, code_hash (HMAC with pepper), channel, attempts, created_at, expires_at, consumed_at, ip_hash | auth |
| `otp_lockouts` | phone_hash, locked_until | auth |
| `devices` | id, user_id, expo_push_token, platform, language, created_at, last_seen_at | push |
| `drivers` | user_id (PK), vehicle (make, model, color, color_hex, year, seats, has_ac), `plate_full` (private), verification (`unverified`/`pending`/`verified`/`rejected`), rejection_reason, bio, completed_trips, reliability, response_minutes, prefs (smoking, luggage, note), permit_expires_on | `DriverProfile`, `Vehicle` |
| `driver_bases` | id, user_id, kind (`home`/`work`), area_name, **`approx_center`** (grid-snapped, 500 m), approx_radius_m | `DriverBase` (public) |
| `driver_bases_private` | base_id (PK), `exact` geography | `DriverBasePrivate` (owner only) |
| `verification_docs` | id, user_id, kind (`driving_license`/`taxi_permit`/`vehicle_registration`/`national_id`), storage_path (private bucket), status, reviewed_by, reviewed_at | `submitVerification` |
| `trips` | id, driver_id, date, departure_time, flex_minutes, from_label, from_location (snapped if a base), from_base_kind, to_*, seats_total, status (`scheduled`/`in_progress`/`completed`/`cancelled`), note, repeat_weekdays[], series_id, group_thread_id, created_at | `Trip` |
| `bookings` | id, trip_id, driver_id, rider_id, seats, `pickup_label`, `pickup_location` (exact), dropoff_label, dropoff_location, note, status (`requested`/`confirmed`/`declined`/`cancelled`/`completed`/`no_show`), cancelled_by, cancel_reason, agreed_price jsonb, thread_id, picked_up_at, rating_by_rider, rating_by_driver, created_at, updated_at. Unique (trip_id, rider_id) while active | `Booking` |
| `reviews` | id, booking_id, author_id, subject_id, stars 1..5, comment, created_at. Unique (booking_id, author_id) | `Review` |
| `threads` | id, kind (`direct`/`trip_group`), title, trip_id, booking_id, direct_key (unique sorted pair), updated_at | `ChatThread` |
| `thread_participants` | thread_id, user_id, last_read_at, muted, hidden | read state |
| `messages` | id, thread_id, sender_id (null = system), kind (`text`/`price_offer`/`location`/`system`), text, price_offer jsonb, location jsonb, system_key, system_params jsonb, system_user_params jsonb, client_id (unique with thread_id and sender_id), created_at | `ChatMessage` |
| `reports` | id, reporter_id, type, subtype, `location`, heading, road_name, note, created_at, expires_at, last_confirmed_at, still_there_count, not_there_count, thanks_count, removed_at | `HazardReport` |
| `report_votes` | report_id, user_id, vote, extended boolean (a "still there" extends only once) | votes |
| `report_thanks` | report_id, user_id | thanks |
| `traffic_segments` | id, severity, geometry linestring, speed_kmh, delay_s, updated_at, expires_at | `TrafficSegment` |
| `traffic_samples` | cell (grid id), way_id, speed_kmh, sampled_at (no user id, no exact position; deleted after 24 h) | aggregation |
| `presence` (unlogged) | session_handle, user_id (server only), `cell_center` (snapped 300 m), heading, kind (`driver`/`taxi`), avatar_color, handle_rotates_at, last_seen_at. TTL 2 min | `NearbyUser` |
| `notification_outbox` | id, user_id, kind, payload, send_after, sent_at | push |
| `staff_users`, `moderation_actions`, `audit_log` | staff_id, role; actor, action, target, reason, created_at (append only) | section 10 |
| `app_config` | key, value jsonb (`enabled_report_types`, limits, kill switches) | section 11 |

Derived values (average rating, seats booked, `completedTrips`, `reliability`, unread count) are computed in the API or kept by triggers, never trusted from the client. A confirmed or completed booking holds seats (`SEAT_HOLDING` in `views.ts`: confirmed, completed, no_show).

> **As built (14 Dec 2026):** table and column names differ in places. Sessions are `app.sessions` (token hash, 60 days sliding). Profile photos: `users.avatar_url` holds `avatar:<id>` and the cleaned picture is in `app.avatars` (not `avatar_path`). Added tables: `user_events` (per-recipient event refs for polling), `report_mutes`, `trip_live` (the driver's live point), `uploads`, `document_deletions`, `idempotency_keys`, `rate_hits` (all rate limits, in Postgres), `avatars`. `traffic_samples.geog` is generated from the cell centre only. `devices` and `notification_outbox` exist, but nothing writes to them yet. Row level security is on for every table and every client role has no access (`backend/test/schema-safety.test.ts` fails otherwise); only the server's own database role reads them.

## 4. Contracts mapped to endpoints

Transport: HTTPS JSON. `POST /v1/<name>` (Edge Function) or `rpc/<name>` (SQL function) with `Authorization: Bearer <session token>`. The adapter turns failures into `ServiceError(code, { retryAfterS, details })`: 400 `invalid_input`, 401 `unauthorized`, 403 `forbidden`/`blocked`, 404 `not_found`, 409 `conflict`/`seats_unavailable`, 429 `rate_limited`/`too_many_attempts`, 400 `code_invalid`, 410 `code_expired`; no response is `network`. Body: `{ code, message, retryAfterS?, details? }`. Every input is validated with the same zod schemas and `sanitizeText` limits (`LIMITS`: name 2-40, note 140, message 1000, label 120, bio 280, review 500).

> **As built (14 Dec 2026):** one route for every method, `POST /v1/rpc/<service>.<method>` with `{ "args": [...] }`, answering `{ "data" }` or `{ "error": { code, message, retryAfterS?, details? } }` with the statuses above; each call is one database transaction. Other routes: `POST /v1/upload` (signed-in callers only, 401 before the body is read), `GET /v1/avatars/<id>`, `GET /v1/health`, `POST /v1/cron/cleanup`. The names in the `Endpoint` columns below (`get_me`, `booking-request`, …) are the plan's; the server uses the contract's own method names. Rate limits are all in `RATE_LIMITS` (`backend/src/core/rate-limit.ts`) and, besides the ones named below, include: typing 60/min, driver searches 30/min, new profile photos 20/day, block and unblock 30/hour together, wrong login codes 5 per 15 min per number. Every input timestamp must be strict ISO-8601 with a zone (`schemas.isoDateTime`).

"Rules" below are what the mock already enforces (and the server must), plus items marked **new**.

### AuthService
| Method | Endpoint | Server rules |
|---|---|---|
| `getSession` | token kept in SecureStore; `GET /auth/v1/user` | Invalid, expired or suspended user returns null. Do not sign out on a network failure. |
| `requestCode(phone, {channel})` | Edge `auth-request-code` | Section 7. Returns `{requestId, expiresInS: 300, resendInS: 60, channel}`; never `demoCode`. |
| `verifyCode(requestId, code)` | Edge `auth-verify-code` | Section 7. Creates the user on first success (`isNewUser`). |
| `signOut` | `POST /auth/v1/logout` | Revokes the refresh token; removes this device's push token. |
| `deleteAccount` | Edge `account-delete` | Section 11. |

> **As built (14 Dec 2026):** sessions are our own (opaque 32-byte tokens, stored as SHA-256), so `signOut` revokes the session and there is no refresh token. Deleting an account takes an exclusive per-user lock: it waits for that person's running calls, and a call that starts later answers `unauthorized`. Sign-in codes are sent after the answer, in the background (a failed send withdraws the code and the resend wait). See section 7.

### ProfileService
| Method | Endpoint | Server rules |
|---|---|---|
| `getMe` | `get_me` | Owner only; includes phone. |
| `updateMe` | `update_me` | Whitelisted fields only; text sanitised; places inside Iraq; avatar upload to storage (data URI max 300 KB). |
| `getPublicProfile` | `get_public_profile` | `not_found` if either side blocked the other. Never phone, exact places. |
| `block` / `unblock` | `block_user` / `unblock_user` | Cannot block self. `userId` may be a reporter handle (section 5). Block hides their threads, trips, reports, presence both ways. |
| `listBlocked` | `list_blocked` | Public profiles only. |
| `reportUser` | `report_user` | 10/hour. Cannot report self. Accepts reporter handle. Goes to moderation queue. |

> **As built (14 Dec 2026):** `updateMe` also takes `visibility` and `shareDriverArea` (additive `UpdateMeInput` fields; the app sends them once per start and on every change). A photo arrives as a data URI of at most 300 000 characters (the app resizes it first), is checked as a real JPEG or PNG of at most 2048 px, stripped of metadata, stored in `app.avatars`, and other people see it as `<PUBLIC_URL>/v1/avatars/<id>`. `block` and `reportUser` with a `reporter:<reportId>` handle: a **block** through a handle is a *report mute* (`app.report_mutes`): it hides only that person's road reports and never says who they are; it is listed as `reporter:<id>` and unblocked with the same handle. A normal block settles open requests between the two (a request the driver just accepted stays) under a per-pair lock, and block/unblock are limited to 30 an hour.

### ReportsService
| Method | Endpoint | Server rules |
|---|---|---|
| `listNear(center, radiusM)` | `list_reports_near` (SQL, PostGIS `ST_DWithin`) | Not expired or removed; type in `enabled_report_types`; excludes blocked reporters; viewer-shaped (`mine`, `myVote`, `iThanked`, opaque reporter id). Radius capped (**new**, e.g. 25 km). |
| `listTraffic` | `list_traffic` | Aggregated segments only (section 5). |
| `create` | Edge `report-create` | 1 per 30 s and 10 per hour per user. Type must be enabled (else `invalid_input`). Subtype must belong to the type. Location inside Iraq. `expires_at = now + REPORT_LIFETIME_MIN[type]`. +5 reputation. **New:** reject if the reporter's last presence fix is far from the report (e.g. over 2 km) once presence exists, to cut fake reports. |
| `vote` | `report_vote` | One vote per user; change replaces. Cannot vote on own report. Uses `applyVote` from `rules/`; "still there" extends only the first time per user; early removal when `shouldRemove` (not-there at least still-there + 3). Reputation +1 to reporter per still-there. |
| `thank` | `report_thank` | Once per user; not own report. +1 reputation. |
| `remove` | `report_remove` | Reporter only (`forbidden` otherwise). |

> **As built (14 Dec 2026):** radius is capped at 25 km (`MAX_AREA_RADIUS_M`); reports of people the viewer muted are hidden like blocked ones. The plan's presence check on `create` is built: once the reporter has shared a position in the last 5 minutes, a report more than 2.5 km (`REPORT_MAX_DISTANCE_M`) from it is `invalid_input` (the stored position is the 300 m cell centre).

### PresenceService
| Method | Endpoint | Server rules |
|---|---|---|
| `listNearby` | `list_nearby` | Snapped 300 m positions, rotating handles, no ghost users, no blocked users, kind `taxi` only for verified drivers who share their area. Client polls every 30-60 s (COSTS). |
| `updateMyLocation` | `presence_update` | Ghost mode: store nothing. Otherwise snap to 300 m on arrival, store in `presence`, rotate the public handle every 10-15 min. Rate limit **new**: 1 per 20 s per user. Speed sample (if any) goes only to `traffic_samples`, with no user id. |

> **As built (14 Dec 2026):** one position per 4 s per user (not 20 s). While a driver has a started trip, `profile.updateMyLocation` also stores the full-precision point for that trip (`app.trip_live`, never part of presence): the app keeps sending positions during its own started trip even in ghost mode, and the server keeps nothing else of a ghost's position.

### RidesService
| Method | Endpoint | Server rules |
|---|---|---|
| `listNearbyDrivers` | `list_nearby_drivers` | Distance from the query centre to the nearest **approximate** base centre, rounded to 100 m (`roundDistance`, never 0); `nextTrips` max 3 with free seats; filters date, timeOfDay, minSeats, verifiedOnly; drivers who blocked or are blocked by the viewer hidden; suspended hidden. |
| `getDriver` | `get_driver` | Public bases only; plate masked. `not_found` if hidden. |
| `listDriverTrips` | `list_driver_trips` | Scheduled trips from `fromDate`; hidden if blocked. |
| `listDriverReviews` | `list_driver_reviews` | Author public profiles. |
| `getTrip` | `get_trip` | Riders list: full public profile if the viewer is on the trip, first name only otherwise. `groupThreadId` only for people on the trip. |
| `requestBooking` | Edge `booking-request` | Idempotency key. Not own trip; not blocked either way; trip `scheduled` and in the bookable window (today to +7 days); pickup inside Iraq; one active request per rider per trip (`conflict`); `seats` at most seats left (`seats_unavailable`). Creates `requested` booking, system message, push to driver. |
| `cancelBooking` | `booking_cancel` | Rider or driver; only active and not picked up. Frees seats. System message, push. Affects driver reliability if the driver cancels a confirmed one. |
| `listMyBookings`, `getBooking` | `list_my_bookings`, `get_booking` | Rider or driver of that booking only. Views in section 5. |
| `rateBooking` | `booking_rate` | Only `completed` bookings; once per side; stars 1-5; updates rating sums. |
| `getMyDriverProfile` | `get_my_driver_profile` | Owner: exact bases and full plate. |
| `upsertDriverProfile` | `driver_upsert` | Bases inside Iraq; **plate unique** across drivers (`conflict`); seats 1-6; snap and store `approx_center`; exact goes to the private table; area name from reverse geocoding or the driver's own. |
| `submitVerification` | Edge `verification-submit` | Adapter first uploads each local `uri` to the private bucket through a signed upload URL (`verification-upload-url`), then submits paths. Required kinds: driving_license, taxi_permit, vehicle_registration (`invalid_input` with `missing` list); national_id optional; size and type limits. Status becomes `pending`. Never auto-verifies (the demo does). |
| `listMyTrips` | `list_my_trips` | Soonest first. |
| `postTrip` | Edge `trip-post` | Driver profile exists, not `rejected`; unverified drivers: decision for the founder (see section 15). Date today to +7; time not in the past; seats at most the car's; from/to inside Iraq; base endpoints snapped to 500 m; no overlapping own trip (`conflict`); repeat weekdays create the series. Creates the group thread. |
| `updateTrip`, `cancelTrip` | `trip_update`, `trip_cancel` | Owner only; `scheduled` only; seats not below seats already held (`seats_unavailable`); cancel notifies riders. |
| `listTripBookings` | `list_trip_bookings` | Driver of the trip only. |
| `respondToBooking` | `booking_respond` | Driver only; `requested` only (`conflict` if answered); trip `scheduled`; **in one transaction with a row lock on the trip** so seats cannot be oversold; accept creates/opens the chat, system message, push; exact pickup is released only now. |
| `startTrip` | `trip_start` | Driver; `scheduled`; **only on the trip's own day in Asia/Baghdad** (the mock allows one day early; the live server must not). Starts live location sharing for riders on the trip. |
| `markPickedUp` | `booking_picked_up` | Driver; booking `confirmed`; trip `in_progress`. |
| `completeTrip` | `trip_complete` | Driver; `in_progress`; bookings become `completed` (unpicked become `no_show`); bump `completedTrips` and reliability. |
| `getLiveTrip` | `get_live_trip` | People on the trip only. Driver position is exposed from `startTrip` until completion, at full precision to confirmed riders on that trip, nobody else. ETA computed server-side. |

> **As built (14 Dec 2026):** **start window.** `startTrip` follows one rule shared with the app (`src/utils/trip-window.ts`): on the trip's own Baghdad day, from 2 h before departure even the evening before, and until 3 h after departure + flexibility even after midnight; outside it `conflict` with `details.reason` `too_early` / `too_late`. **Cleanup ends trips:** a started trip is live for at most 12 h, then the clean-up completes it (accepted riders not picked up count as completed, not no-show); a scheduled trip whose window closed is cancelled as if the driver cancelled. A driver's position is shown only while it is at most 15 min old. `confirmBooking` answers `blocked` (neutral message) if either side blocked the other. `listNearbyDrivers` leaves out drivers who turned off "share my area", and other views show no bases for them. People not on a trip see its riders as first name + `rider:<bookingId>` (never the user id). Rating a person whose account was deleted is accepted but not counted (no review, no rating sum), so the app stops asking.

### ChatService
| Method | Endpoint | Server rules |
|---|---|---|
| `listThreads`, `getThread` | `list_threads`, `get_thread` | Participants only (`not_found` otherwise). Participants as public profiles. |
| `listMessages` | `list_messages` | Participants only; `before`/`limit` cursor; `status` computed per viewer (sent, delivered, read). |
| `send` | Edge `message-send` | 20 per minute per user. Not blocked either way (`blocked`). Text sanitised, 1000 chars. `price_offer` only in a direct chat and only about an active booking of that chat. De-duplicated by `clientId` (a retry returns the same message). Push to the others unless muted, thread open, or `chatMessages` off. |
| `markRead` | `thread_mark_read` | Updates `last_read_at`; broadcasts read state. |
| `openDirectThread` | `thread_open_direct` | Not self; other exists and has not blocked me; finds or creates by `direct_key`. |
| `respondToPriceOffer` | `price_offer_respond` | Only the **other** person (`forbidden` for own offer); pending only (`conflict`); booking still active; accept writes `bookings.agreed_price` and a `priceAgreed` system message. |
| `setTyping` | Realtime broadcast only | Ephemeral, not stored, rate limited by the channel. |

> **As built (14 Dec 2026):** typing is a stored event like the others (`typing` refs in `app.user_events`), limited to 60 a minute per user and not delivered after 10 s.

### Routing, geocoding, realtime
| Method | Endpoint | Server rules |
|---|---|---|
| `RoutingService.route` | `GET /route` on the gateway in front of OSRM (`route/v1/driving`, steps, geojson, alternatives) | Valid JWT; per-user limit **new** (about 30 route requests/min); coordinates inside Iraq; response cached by rounded origin/destination. Later: speed overrides from our traffic data. |
| `GeocodingService.search` / `reverse` | `GET /geocode/search`, `/geocode/reverse` in front of Photon | Valid JWT; Iraq bbox; limit and query length capped (`LIMITS.searchQuery` 200); per-user limit **new** (about 60/min); optional Google fallback through our server with a monthly cap. |
| `RealtimeService.subscribe` | Supabase Realtime channels | Section 6. |

> **As built (14 Dec 2026):** there is no gateway for routing and geocoding in this server: the app keeps its OSM clients (`EXPO_PUBLIC_OSRM_URL`, `EXPO_PUBLIC_PHOTON_URL`), and the per-user limits listed here are not built. `RealtimeService.subscribe` is `realtime.poll`, see section 6.

## 5. Per-viewer privacy views, enforced on the server

Rule: **a response is built field by field from records for one viewer, never spread from a row** (`definedOnly` pattern in `views.ts`). Tables holding private data have no client access at all, so an API bug cannot leak through a direct query.

| Data | What others get | What the owner or a confirmed party gets | How |
|---|---|---|---|
| Driver base | `approxCenter` snapped to the **500 m** grid (`PRIVACY_GRID_M.driverBase`), radius 600 m, neighbourhood name | Exact point in `driver_bases_private` (`getMyDriverProfile` only) | Snap **on write** with the shared `snapToGrid` so the exact point is never in a public table; test vectors identical to `src/utils/geo.test.ts`. |
| Trip start at a base | Snapped centre (non-base starts such as "my location" are snapped at post time too) | Same | Snapped when stored. |
| Driver plate | `plateMasked` (`maskPlate`: all but the last two digits) | Full `plate` for the driver, and for the rider only while their booking is `confirmed` | Plate only in `drivers.plate_full`; view builder checks booking status. |
| Rider pickup/drop-off | Driver sees area name + 500 m snapped point while `requested` | Exact point and label once `confirmed` (or `completed`/`no_show`), and always for the rider | Same switch as `bookingView`. |
| Phone number | Nobody | Owner via `getMe` only | Column never selected by any other view; masked in logs (`maskPhone`). |
| Reporter identity | Alias (`publicAlias`), reputation, colour; `reporter.id` is an **opaque handle** `reporter:<reportId>` | Own reports show the real id and `mine: true` | `block` and `reportUser` resolve the handle on the server (`resolveUserRef`); a handle of a removed report is `not_found`. |
| Trip riders | First name and avatar colour, no avatar image | Full public profiles for the driver and riders on the trip | `firstNameProfile` vs `publicProfile`. |
| Nearby users | Position snapped to **300 m** (`PRIVACY_GRID_M.nearbyUser`), handle rotating every 10-15 min, no ghost users | nothing more | Snap on arrival; exact position never stored; `presence` is unlogged and TTL 2 min. |
| Traffic | Segments with severity, speed and delay only | same | Built from the `traffic` reports plus speed samples bucketed per road segment and 5 minutes; a segment is published only with data from **at least 3 different users** (**new**, k-anonymity); samples hold no user id and are deleted after 24 h; no per-user trace is ever kept. |
| Verification documents | Nobody (staff only) | Owner sees status and rejection reason | Private bucket, signed URLs of a few minutes for staff. |
| Live driver position | Riders on that trip only, trip day only | Driver | Per-trip private channel (section 6). |

Distances in driver lists are computed from approximate centres and rounded to 100 m steps, never "0 m". Search radii and result counts are capped so repeated queries cannot triangulate a base (**new**: limit nearby-driver queries per user, e.g. 30/min).

> **As built (14 Dec 2026):** the rules are implemented in `backend/src/views/` (see `backend/src/views/README.md`). Differences from the table: the reporter handle also drives *report mutes*, not only blocks; riders of a trip shown to outsiders carry `rider:<bookingId>`; `users.share_driver_area = false` hides a driver's bases from everyone but themself; a started trip's position is hidden after 12 h or when older than 15 min; profile photos are re-created by the server (metadata removed) and served from `<PUBLIC_URL>/v1/avatars/<id>`; the traffic layer needs speed samples of at least 3 different people in a 300 m cell (the plan's k-anonymity), in cells rather than road segments; there are no 5 km tiles.

## 6. Realtime events

`ServiceEvent` (types.ts) maps to Supabase Realtime **Broadcast on private channels**, sent by server code after each write. Do not stream raw table changes: they would carry unshaped rows.

| Event | Channel | Payload |
|---|---|---|
| `message.upserted`, `thread.upserted`, `typing` | `user:<id>` for each participant (typing: `thread:<id>`) | Message/thread shaped for that recipient (read state differs per viewer). |
| `booking.upserted`, `trip.upserted`, `me.updated` | `user:<id>` | Booking shaped for the driver or the rider (pickup precision differs). |
| `live.updated` | `trip:<id>` (private, members only) | Driver position every ~5 s while `in_progress`; ETA per rider. |
| `report.upserted`, `report.removed` | `geo:<tile>` (public tiles of about 5 km; the client joins the tiles around the map) | Viewer-neutral report; the client keeps its own `mine`/`myVote` (check `src/services/queries/realtime-sync.ts` when building the adapter). Blocked reporters filtered by the client from the opaque id list it already gets from `listNear`, or by re-fetch. |
| `traffic.updated` | `geo:<tile>` | Aggregated segments. |
| `presence.updated` | **Not streamed.** Poll `listNearby` every 30-60 s | COSTS: streaming everyone is the expensive option. |

Channel authorisation: Realtime policies allow `user:<own id>`, `trip:<id>` for members, `thread:<id>` for participants. Free tier limits on concurrent connections and messages (COSTS section 4): keep the Supabase spending limit on until about 8,000-10,000 users, then switch to billing alerts. The app must work without realtime: it also refetches on focus and reconnect (already the case with TanStack Query).

> **As built (14 Dec 2026):** **not built as written.** There are no Supabase Realtime channels, tiles or broadcasts. Handlers store a small reference per recipient (`app.user_events`), and `realtime.poll(after)` builds each event for that reader when they ask (privacy is decided at read time, so one person's view is never sent to another). The app polls every 4 s while open (`src/services/live/realtime.ts`), the first poll without a cursor means "from now", and area data (reports, traffic, people nearby) is refetched by the app every 20-60 s instead of being pushed. The cursor is the opaque text `<xid>:<id>` (transaction id and row id): events are returned only once every older transaction on the database server has ended, so order is commit order and none is skipped; a long-open transaction delays everyone's updates until it ends (never loses them; hence "Going live" in `backend/README.md`: end idle transactions, never leave one open). A cursor this database never issued (for example from before a restore) is `invalid_input` and the app restarts from "now". Events are kept 3 days. Supabase Realtime can later be added as a wake-up signal only. Reasons: DECISIONS "Backend".

## 7. Auth: phone code by WhatsApp, SMS fallback

Contract: `requestCode(phone, {channel})` then `verifyCode(requestId, code)` (`OtpChannel = 'whatsapp' | 'sms'`).

Flow:
1. Normalise with `normalizeIraqiPhone`; accept **+964 mobile numbers only**.
2. Check limits (table below), then create a 6-digit code (CSPRNG), store only an HMAC of it (with a server pepper) in `otp_requests` with a 300 s expiry; return `requestId`.
3. Send: default WhatsApp (authentication template); **SMS** if WhatsApp is not available for the number, delivery is not confirmed in about 20 s (COSTS), or the user asks for SMS (`opts.channel`). The result's `channel` says what was used. A one-time switch of channel is allowed inside the 60 s resend window, as the mock does.
4. `verifyCode`: constant-time compare, single use, max 5 wrong tries per request, then the **number is locked for 15 minutes** (`too_many_attempts` with `retryAfterS`; the lockout is checked first, so even a correct code during it is refused).
5. On success: find or create the user, return `Session {userId, token, expiresAt}` and `isNewUser`. The token is a Supabase JWT; the refresh token stays in SecureStore with the access token.

| Limit | Value | Source |
|---|---|---|
| Code requests per number | 1 per 60 s, 5 per hour | mock `codeResend`, `codeHourly` |
| Wrong codes per request | 5, then 15 min lockout | `MAX_CODE_ATTEMPTS`, `LOCKOUT_S` |
| Code lifetime | 300 s | `CODE_TTL_S` |
| Per IP and per device | e.g. 10 requests/hour **(new)** | SMS pumping defence |
| Daily spend cap per channel | alarm and hard stop **(new)** | fraud and cost |
| Meta WhatsApp until business verified | 250 recipients per day | COSTS section 4 (OTPIQ has no such limit) |

Implementation choice, decided in a one-day spike at M2: (a) Supabase Auth phone OTP with the **Send SMS Hook** calling our WhatsApp/SMS adapter (least code; check that the channel choice and a `requestId` can be carried), or (b) our own `otp_requests` flow in Edge Functions that mints the Supabase session itself (full control of channel and lockout). Either way the provider is behind one small interface (`OtpSender.send(phone, code, channel)`), so changing provider (OTPIQ, Meta, BulkSMS Iraq, Infobip) is configuration.

Also: fixed test numbers and codes for **Apple and Google reviewers** (COSTS section 5), enabled by a flag and removed from production later; suspended users cannot verify; sign-out and deletion revoke refresh tokens; an expired or revoked session makes the app leave signedIn (already handled by the app).

> **As built (14 Dec 2026):** option (b) was built: our own `otp_requests` flow and sessions, no Supabase Auth. The provider sits behind `OtpSender` (`backend/src/core/otp-sender.ts`); only a test sender and a log sender exist, so production refuses to start until a real WhatsApp/SMS one is added. Details differing from the flow: the code is sent in the background after the answer (a number with an account and one without answer the same, and a paused sign-up for an unknown number sends nothing); a failed send withdraws the code and removes the resend wait but keeps the hourly count; wrong codes count per request (5, then 15 min lockout) and also per number (5 per 15 min across all codes of that number); 30 requests an hour per IP address, where the address comes from `TRUST_PROXY`, `TRUST_PROXY_HOPS` or `CLIENT_IP_HEADER`; reviewer numbers come from `REVIEWER_LOGINS`.

## 8. Push notifications and reminders

- **Local reminders stay local**: 20:00 the evening before and 30 minutes before departure, Baghdad time (`src/services/notifications.ts`). They work offline, during internet cuts. The server only needs to **tell the app when a booking changes** (declined, cancelled, trip cancelled) so the app cancels the local reminders.
- **Remote push** via Expo push + FCM/APNs, from `notification_outbox` processed by an Edge Function every few seconds:
  - booking requested (to driver), accepted or declined (to rider), cancelled (to the other side), trip cancelled or started (to riders);
  - new chat message (not when muted, thread open, or `chatMessages` off);
  - "someone confirmed your report" (when `reportConfirmations` is on), batched.
- Device registration: the app sends its Expo push token and language after permission (`devices` table); one row per device; deleted on sign-out, on `DeviceNotRegistered` receipts, and on account deletion.
- Text is built in the **recipient's language** (en/ar/ckb) and carries **no exact location, phone or full name**. Tap target `data.url` such as `/bookings/<id>` (already handled by the app's notification-tap code).
- Silent in the app's style: no sound; Android channel `ride-reminders` and a message channel without sound.
- Respect the user's notification settings on the server, not only on the device.

> **As built (14 Dec 2026):** nothing of this section is built: no push sending, no device registry calls and no outbox worker. The tables exist, and account deletion clears them. Booking changes reach the open app through `realtime.poll`.

## 9. Maps, routing and geocoding in production

The public servers used today are **for development only**: `router.project-osrm.org`, `photon.komoot.io`, and OpenFreeMap tiles for the web preview. They must not carry production traffic (COSTS section 4 and sources; the OSRM demo server is not allowed for real apps; Photon and Nominatim block heavy use).

| Need | Production | Cost (COSTS) | Notes |
|---|---|---|---|
| Phone map | Google Maps + free traffic layer | $0, needs a Google billing account | Lock keys to the app (package + SHA-1, bundle id); enable only the services used; daily limits and budget alerts. **No Map ID.** If Google refuses an Iraq billing account or its terms do not allow our use, fall back to MapLibre + OpenFreeMap (offline capable, no live traffic). |
| Web map | MapLibre + OpenFreeMap for the preview | $0 | If the web app gets real traffic, self-host tiles (estimate, not priced in COSTS). |
| Routes | OSRM on our server, Iraq extract from Geofabrik, rebuilt monthly (daily data available) | $7-$48/month, main + spare at growth ($20-$100), 2-3 servers at 100k ($20-$300) | Behind the gateway (TLS, JWT check, rate limit, cache). Hetzner's cheapest plan has limited new customers since June 2026: DigitalOcean 8 GB is $48. |
| Place search | Photon, Iraq-only index with Arabic, Kurdish and English names, same server | $0 extra | Index build and monthly refresh are real work (M6). Curated places in the app remain the offline fallback. |
| Search fallback | Google Places through **our server only**, 1 in 10 searches at most, monthly cap | $0-$390 at 10k users | A stolen client key then cannot cost money. |
| Better ETAs | Update route times from our own drivers' speeds and jam reports; optionally Google traffic ETA only on tap ($10 per 1,000 after 5,000 free a month) | optional | Later. |

Client change: set `EXPO_PUBLIC_OSRM_URL` and `EXPO_PUBLIC_PHOTON_URL` (and the web map style variables) in the `preview` and `production` EAS profiles; `src/config/app.ts` already reads them. Keep the `osm` client's debounce, cache and timeout. Attribution "map data (c) OpenStreetMap contributors" stays in About.

> **As built (14 Dec 2026):** not built: no OSRM, Photon or gateway. Section 9 is still the plan.

## 10. Driver verification and moderation tools

A private **admin web app** (COSTS section 5.5), on Supabase Auth with staff roles (`reviewer`, `moderator`, `admin`), MFA required, IP allow-list if possible, every action written to `audit_log`.

> **As built (14 Dec 2026):** not built. Moderation reports exist only as rows (`user_reports`, `audit_log`); nothing reads them yet.

- **Driver queue**: pending drivers with documents shown from the private bucket through short-lived signed URLs; check licence, taxi permit, vehicle registration against the plate and name; approve (sets `verified`, `permit_expires_on`) or reject with a reason the driver sees; push to the driver. Re-check when a permit expires; revoke on complaint. Target reply time to set with the founder (for example 24 h).
- **Complaints and user reports** (`user_reports`): queue with reason, chat context for the reported pair (access logged), actions: warn, hide a report or user, suspend (sign-in blocked, hidden from lists and presence, push token removed), ban the phone number, restore.
- **Report moderation**: list of flagged or heavily "not there" reports; remove; reporter reputation penalty; fake-report patterns per user.
- **Dashboards**: sign-ups, active users, reports per hour, OTP cost per channel, booking funnel, open queue sizes.
- **Complaint channel and liaison officer** are CMC requirements (COSTS section 7): the admin panel is where complaints are logged and answered; the founder names the liaison officer.
- Support tools: look up a user by phone (staff only, logged), export or delete a user's data on request.

## 11. Iraq specifics

- **Exam-day internet shutdowns.** Shutdowns happen on national exam days. Design for them, not around them:
  - All write calls are **idempotent**: `clientId` for messages (already in the contract), an idempotency key header for `requestBooking`, `postTrip`, `report-create`. A retry after reconnect never duplicates.
  - The app already persists the query cache for 24 h and keeps unsent chat messages as `failed`, retryable; local reminders need no network. The server must not make this worse: no short-lived tokens that force sign-in after a cut (refresh tokens last weeks; keep the user signed in on a network error), no "must be online within N minutes" rules for trip day, and `startTrip`/`markPickedUp` should accept a client timestamp within a sane window **(new)**.
  - After a cut ends many clients reconnect together: jittered backoff in the adapter, cursor-based message fetch, rate limits that return `retryAfterS`.
  - Show nothing alarming when offline; the UI already has "offline, showing saved trips" states.
- **Hosting region.** Supabase in **Frankfurt** (no Middle East region; Gulf data centres had war damage in 2026). Own domain in front so the address can move if `supabase.co` is blocked (blocks happened in the UAE, Yemen, India). The CMC rules may require data inside Iraq "where necessary" (COSTS section 7, lawyer question 1). Keep the system portable to protect that option: plain Postgres + PostGIS, S3-compatible storage, no Supabase-only features in business logic. If data must stay in Iraq, the stack moves to a local host and server costs change.
- **Police and checkpoint reports.** Legally sensitive (COSTS section 7, lawyer question 6; the Waze ban debate in October 2026; Apple's rule limits checkpoint alerts). The client switch is `ENABLED_REPORT_TYPES` in `src/config/app.ts`. The server needs its own copy, `app_config.enabled_report_types`, because old app versions stay installed: `report-create` rejects a disabled type (`invalid_input`, as the mock does), and `list_reports_near` and realtime stop returning existing reports of that type. Keep both lists equal; decide with the lawyer **before store submission**. Softer wording ("traffic control") is a translation change only.
- **Licensing and law** to settle with the lawyer before launch: CMC on-demand platform licence or the startup exemption (up to 5,000 users), Kurdistan Region rules, transport permits, only licensed taxis carry paying passengers, terms and privacy policy in three languages.
- **Phone numbers and networks:** Asiacell, Zain, Korek; SMS sender "Axiaway" must be registered with Asiacell (5-10 working days); test codes on all three networks.
- **Account deletion** (store requirement): `account-delete` anonymises the user (name "Deleted user", phone and avatar removed, bases, documents, devices, blocks, presence deleted), cancels future trips and bookings with notice to the other side, keeps chat and booking rows without personal data for the other participants, and revokes sessions. Also reachable from a public web page.
- **Money:** none. The server never records payment; `agreed_price` is a note, as in the app.

> **As built (14 Dec 2026):** `auth.deleteAccount` anonymises the user in one transaction and also removes report mutes (both ways), stored events and the person's uploads (files are removed right after the commit, failures are queued in `document_deletions` and retried by the clean-up). Exact places in rows that stay are reduced to the 500 m cell. The public web page is not built.

## 12. Security

- **Secrets**: only a public API URL and publishable key reach the app bundle. Service-role key, OTP provider tokens, Meta token, Expo access token, Google server keys live in Edge Function secrets and EAS secrets; nothing in git (`.env*.local` is ignored). Rotate on staff changes. Google Maps keys restricted to the app and limited by quota.
- **RLS**: on for every table, deny by default; no policies for client roles on private tables; Realtime channel policies only (section 6). SQL functions `SECURITY DEFINER` with a fixed `search_path`. pgTAP tests prove a second user cannot read or write anything of the first. Run Supabase advisors (`get_advisors`) before each release.
- **Input**: zod on every endpoint; sanitise text (control and bidi-override characters removed, NFC); chat is never rendered as HTML; reject coordinates outside Iraq's bounds (`IRAQ_BOUNDS`); body size limits; image type and size checks.
- **Abuse**: rate limits above (server-side, per user and per IP; in Postgres or at the gateway), block lists, report credibility, auto-expiry, account suspension, kill switches in `app_config` (disable signups, reports, bookings).
- **Logs**: redact phone, token and coordinates like `src/utils/logger.ts`; no request bodies logged; staff access to chats logged.
- **Audits**: independent security check (COSTS: 10-20 senior hours) before launch; dependency audit in CI; re-test privacy views after any change to a view builder.
- **Backups**: Supabase daily, plus weekly dump to Cloudflare R2 (encrypted); written restore drill, tested once before launch; PITR later. Storage buckets for documents backed up separately.
- **Transport**: HTTPS only; HSTS on the custom domain.

> **As built (14 Dec 2026):** secrets come from environment variables (`backend/README.md` lists them). `PUBLIC_URL` must be https in production. The server uses the client address only for rate limits, and only from the proxy headers named by `TRUST_PROXY`, `TRUST_PROXY_HOPS` and `CLIENT_IP_HEADER`; a request body above 1 MB (RPC) or 5 MB (uploads) is refused. pgTAP was not used: `schema-safety.test.ts` checks that no client role can reach any table.

## 13. Testing strategy: the same contract tests on mock and live

Today's backend tests live in `src/services/mock/*.test.ts` and call the mock directly. Turn them into a **contract suite** that only uses the `Services` interface:

> **As built (14 Dec 2026):** the contract suite was not built as `src/services/contract-tests/`. Instead `backend/test/` holds one fresh database per test file (vitest) and `backend/test/live-adapter.test.ts` runs the app's own `src/services/live/` services against the real server. The mock tests still run on the mock only. Time is controlled by the `X-Axiaway-Test-Now` header and a test clock (test mode only, refused in production). The privacy leak tests are in `privacy.test.ts` and `views.test.ts`; load tests, pgTAP and device QA are not done.

```
src/services/contract-tests/
  suite.ts          describeServicesContract(name, { create, users, clock, otp })
  mock.test.ts      runs the suite on createMockServices
  live.test.ts      runs the same suite on createLiveServices against local Supabase (supabase start), skipped without LIVE_TEST_URL
```

- The harness gives each test two or three **signed-in clients** (rider, driver, stranger) so privacy and permission tests are real two-party tests.
- **Time control:** a test-only server clock (header or function, disabled in production) for expiry, the 7-day window, trip-day rules and lockout windows; the mock already has a controllable clock.
- **OTP in tests:** the live test environment uses a test `OtpSender` that stores the code in a table the harness reads (replaces `demoCode`, which live never returns).
- **What the suite covers:** every method in section 4, each rule with an error code, rate limits (1/30 s and 10/h reports, 20 messages/min, code requests, lockout), seat races (two accepts at once), block checks in every list, idempotent retries.
- **Privacy leak tests:** seed known secrets (a phone, a full plate, an exact base, an exact pickup) and serialise every response for every other viewer; assert none of them appears, and that snapped values equal the golden vectors from `src/utils/geo.test.ts` and `privacy.test.ts`.
- **Database tests:** pgTAP for RLS and constraints.
- **Load:** k6 against staging: pilot (40 concurrent, 30,000 drives and 60,000 searches a month) then growth (400 concurrent) before raising limits; OSRM and Photon tested separately.
- **Device QA** with `EXPO_PUBLIC_BACKEND=live` on Asiacell, Zain and Korek phones: haptics, keep-awake, native maps, keyboard, push, camera, offline and reconnect.
- CI runs typecheck, lint, the mock suite always, the live suite on every backend change.

## 14. Milestones and rough effort

Developer hours, rough, with Claude writing most code. Lead times of third parties start in M0 and run in parallel.

| # | Milestone | Done when | Hours |
|---|---|---|---|
| M0 | Accounts and projects | Supabase, Cloudflare, server host, Expo/EAS, Apple, Google created; domain bought; staging project; `eas init`; CI | 6-10 |
| M1 | Schema, RLS, shared logic package, contract-test harness | Tables and PostGIS in migrations, `backend/` imports `rules` and `utils`, suite runs green on mock, empty live adapter wired to `EXPO_PUBLIC_BACKEND=live` | 20-30 |
| M2 | Auth | WhatsApp + SMS codes, limits, lockout, sessions, test numbers, delete account | 12-20 |
| M3 | Profiles, reports, presence, traffic | Sections 4 (Profile, Reports, Presence) pass the suite; aggregation with k-anonymity | 15-25 |
| M4 | Rides, bookings, chat | All rider and driver methods, seat transactions, chat and price offers; privacy leak tests green | 25-40 |
| M5 | Realtime, push, reminders | Channels, outbox, Expo push, device registry, app cancels reminders on change | 12-20 |
| M6 | Routing and search servers | OSRM and Photon with Iraq data behind the gateway, monthly refresh, spare plan, cost alarm | 12-20 |
| M7 | Admin panel, verification, moderation | Driver queue, complaints, suspensions, audit log, dashboards | 20-35 |
| M8 | Hardening and launch | Independent security check, load test, restore drill, real-device QA, store pages and privacy forms, closed pilot in 1-2 cities | 20-35 |
| | **Total** | about 2-4 months calendar (COSTS) | **142-235** (+10-20 senior security hours) |

Order: M0, M1, then M2, M3, M4 (M6 in parallel), M5, M7, M8. Third-party lead times to start in week 1: D-U-N-S (up to 30 days), Meta business verification, Asiacell sender name (5-10 working days), Google 12-tester rule if a personal Google account is used (14 days).

## 15. What the founder must provide

| Item | Why | Cost / lead time (COSTS) |
|---|---|---|
| Company (LLC) and a local lawyer | Apple and Google company accounts, CMC licence or exemption, terms, the 10 questions in COSTS section 7 | About $1,300-$4,500; weeks |
| D-U-N-S number | Required by Apple and Google for companies | Free, up to about 30 days. Never pay a middleman |
| Apple Developer account | iPhone publishing, TestFlight, push key (APNs) | $99/year |
| Google Play developer account | Android publishing | $25 once. Personal account: 12 testers for 14 days first |
| Business card that works for online dollar payments | Apple, Google, Supabase, hosting (Google does not take prepaid cards; some Iraqi cards fail abroad) | A foreign or company card may be needed |
| Google Cloud billing account | Needed even for the free map keys; Iraq may not be accepted at sign-up (use a company or a card from the UAE, Jordan or Turkey, or a reseller) | $0 + budget alerts |
| Domain (and `api.` subdomain) | Website, privacy page, email, API address | About $11/year `.com`; `.iq` optional (about $36-$40 from an Iraqi reseller) |
| Supabase organisation | Database, auth, realtime, storage | $25-$35/month, Frankfurt |
| Cloudflare account | Pages, DNS, R2 backups | About $1/month |
| Server host account (Hetzner or DigitalOcean) | OSRM and Photon | $7-$48/month |
| WhatsApp Business: Meta business verification, WhatsApp Business account, approved "authentication" template; **or** an OTPIQ account (works from day one) | WhatsApp login codes | $8-$22/month at pilot |
| SMS provider account (OTPIQ, BulkSMS Iraq) and sender name "Axiaway" registered with Asiacell | SMS fallback | 5-10 working days |
| Firebase project (free) and Expo account | Android push (FCM), builds, updates | $0 to start |
| Privacy policy and terms in Arabic, Kurdish, English; a public account-deletion page | Store requirements, CMC | $0-$300, lawyer review |
| Support email (replace the placeholder `SUPPORT_EMAIL`) and a named liaison officer | Store pages, CMC complaint channel | |
| Staff for the admin panel | Check driver documents, answer complaints, moderate | $0 (you) at pilot; $300-$600/month at growth |
| Two test phones (Android, iPhone), SIMs on Asiacell, Zain, Korek | Real-device QA | $0-$600 |
| Sentry and UptimeRobot free accounts | Monitoring | $0 |

Decisions needed from the founder:
1. Keep **police and checkpoint** reports? Keep the words? (after the lawyer, before store submission)
2. Is data allowed to be hosted abroad (Frankfurt), or must it stay in Iraq?
3. May an **unverified** driver post trips (riders default to "Verified only")? The mock lets any driver without a rejected profile post.
4. Who approves drivers, and in how many hours?
5. Pilot cities (1-2) and launch date; test accounts for the app reviewers.
6. Spending limits: Google (daily), SMS/WhatsApp (daily cap), Supabase (limit until about 8,000-10,000 users).
7. First-version account policy: one account per phone number; what happens to a phone number that is recycled.
