-- Axiaway database, first version (docs/BACKEND_PLAN.md §3).
--
-- Plain PostgreSQL 15+ with PostGIS 3, so it runs on Supabase (Frankfurt) or any host in Iraq.
-- Everything lives in the private schema `app`: it is not exposed by Supabase's REST API, every table has
-- row level security on with NO policies, and the client roles get no privileges. Only the API server
-- (connecting as the schema owner) reads and writes, and it shapes every answer for one viewer.
--
-- Conventions
-- - ids are uuid (the contract's ID is an opaque string); times are timestamptz in UTC; a trip's date and
--   departure time are Baghdad wall-clock values (`date`, `time`), as in the app.
-- - Points are `<name>_lat`/`<name>_lng` columns; where we search by distance a stored, generated
--   `geography` column with a GiST index sits next to them.
-- - No business rule lives in SQL (no triggers): the rules are the shared TypeScript in src/services/rules
--   and src/utils, called by the server (one copy of the rules). The database keeps the invariants
--   it can check cheaply: types, ranges, uniqueness, foreign keys.
-- - Business times come from the server's clock (`ctx.now()`), never `now()` in SQL, so tests control time.

create schema if not exists extensions;
create extension if not exists postgis with schema extensions;

create schema if not exists app;
set search_path = app, extensions, public;

-- ---------------------------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------------------------

create table app.users (
  id uuid primary key default gen_random_uuid(),
  -- E.164 Iraqi mobile number. Private: only `getMe` returns it. Null after the account was deleted.
  phone_e164 text unique check (phone_e164 ~ '^\+9647[3-9][0-9]{8}$'),
  -- Empty until the profile is set up (then `isNewUser` is false on the next sign-in).
  display_name text not null default '' check (char_length(display_name) <= 40),
  alt_names jsonb not null default '{}'::jsonb check (jsonb_typeof(alt_names) = 'object'),
  avatar_color text not null check (avatar_color ~ '^#[0-9A-Fa-f]{6}$'),
  -- https URL, or a small data: URI from the web image picker (≤ 300 KB; moves to object storage later).
  avatar_url text check (char_length(avatar_url) <= 400000),
  languages text[] not null default array['en'] check (languages <@ array['en', 'ar', 'ckb'] and cardinality(languages) between 1 and 3),
  rating_sum integer not null default 0 check (rating_sum >= 0),
  rating_count integer not null default 0 check (rating_count >= 0),
  reputation integer not null default 0 check (reputation >= 0),
  home_place jsonb check (home_place is null or jsonb_typeof(home_place) = 'object'),
  work_place jsonb check (work_place is null or jsonb_typeof(work_place) = 'object'),
  -- Privacy settings the server needs once the app sends them (additive contract change, later).
  visibility text not null default 'visible' check (visibility in ('visible', 'anonymous', 'ghost')),
  share_driver_area boolean not null default true,
  member_since timestamptz not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  -- Suspended users cannot sign in and are hidden from lists, presence and search.
  suspended_at timestamptz,
  -- Deleted accounts are anonymised (no phone, name, avatar, places); their rows stay so the other side
  -- of past chats and bookings keeps a consistent history.
  deleted_at timestamptz
);

create table app.user_blocks (
  blocker_id uuid not null references app.users (id) on delete cascade,
  blocked_id uuid not null references app.users (id) on delete cascade,
  created_at timestamptz not null,
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on app.user_blocks (blocked_id);

create table app.user_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references app.users (id) on delete cascade,
  target_id uuid not null references app.users (id) on delete cascade,
  reason text not null check (reason in ('harassment', 'unsafe_driving', 'no_show', 'scam', 'inappropriate', 'fake_profile', 'other')),
  details text check (char_length(details) <= 500),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null,
  check (reporter_id <> target_id)
);
create index user_reports_open_idx on app.user_reports (created_at) where status = 'open';

-- ---------------------------------------------------------------------------------------------
-- Sign-in: one-time codes and sessions
-- ---------------------------------------------------------------------------------------------

create table app.otp_requests (
  id uuid primary key default gen_random_uuid(), -- the contract's requestId
  phone_hash text not null,                       -- HMAC(pepper, phone): limits and lockouts use this
  -- Needed to sign the person in once the code is right; the row is deleted a day later (cron cleanup).
  phone_e164 text not null check (phone_e164 ~ '^\+9647[3-9][0-9]{8}$'),
  code_hash text not null,                        -- HMAC(pepper, id || code)
  channel text not null check (channel in ('whatsapp', 'sms')),
  attempts integer not null default 0 check (attempts >= 0),
  -- A switch of channel ("send by SMS instead") was used for this number's current code.
  switched boolean not null default false,
  ip_hash text,
  created_at timestamptz not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  -- Replaced by a newer code for the same number (only the newest code is valid).
  replaced_at timestamptz
);
create index otp_requests_phone_idx on app.otp_requests (phone_hash, created_at desc);

create table app.otp_lockouts (
  phone_hash text primary key,
  locked_until timestamptz not null
);

create table app.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app.users (id) on delete cascade,
  token_hash text not null unique,                -- SHA-256 of the bearer token; the token is only on the phone
  created_at timestamptz not null,
  last_seen_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index sessions_user_idx on app.sessions (user_id);

-- Push tokens (milestone M5 sends through the outbox below).
create table app.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app.users (id) on delete cascade,
  expo_push_token text not null unique,
  platform text not null check (platform in ('ios', 'android', 'web')),
  language text not null default 'en' check (language in ('en', 'ar', 'ckb')),
  created_at timestamptz not null,
  last_seen_at timestamptz not null
);
create index devices_user_idx on app.devices (user_id);

-- ---------------------------------------------------------------------------------------------
-- Drivers
-- ---------------------------------------------------------------------------------------------

create table app.drivers (
  user_id uuid primary key references app.users (id) on delete cascade,
  make text not null check (char_length(make) between 1 and 40),
  model text not null check (char_length(model) between 1 and 40),
  color text not null check (char_length(color) between 1 and 30),
  color_hex text check (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  year integer check (year between 1970 and 2100),
  -- Full plate: the driver themself, and riders while their booking is confirmed. Never in lists.
  plate_full text not null check (char_length(plate_full) between 2 and 30),
  -- Upper-case letters and digits only (Arabic-Indic digits normalised): one car, one driver.
  plate_key text not null unique,
  seats integer not null check (seats between 1 and 6),
  has_air_conditioning boolean not null,
  verification text not null default 'unverified' check (verification in ('unverified', 'pending', 'verified', 'rejected')),
  rejection_reason text,
  bio text check (char_length(bio) <= 280),
  completed_trips integer not null default 0 check (completed_trips >= 0),
  reliability real not null default 1 check (reliability between 0 and 1),
  response_minutes integer check (response_minutes >= 0),
  smoking_allowed boolean not null default false,
  luggage_ok boolean not null default true,
  preference_note text check (char_length(preference_note) <= 140),
  permit_expires_on date,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

-- Public part of a driver's home / work: the 500 m grid cell centre and a neighbourhood name.
create table app.driver_bases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app.drivers (user_id) on delete cascade,
  kind text not null check (kind in ('home', 'work')),
  -- The driver's own name for the area; null = named from the map in each viewer's language.
  area_name text check (char_length(area_name) between 1 and 120),
  approx_lat double precision not null check (approx_lat between -90 and 90),
  approx_lng double precision not null check (approx_lng between -180 and 180),
  approx_radius_m integer not null default 600 check (approx_radius_m between 100 and 5000),
  approx_geog geography(Point, 4326) generated always as (st_setsrid(st_makepoint(approx_lng, approx_lat), 4326)::geography) stored,
  unique (user_id, kind)
);
create index driver_bases_geog_idx on app.driver_bases using gist (approx_geog);

-- Exact point of a base: owner only (`getMyDriverProfile`). Kept apart so no public query can reach it.
create table app.driver_bases_private (
  base_id uuid primary key references app.driver_bases (id) on delete cascade,
  exact_lat double precision not null check (exact_lat between -90 and 90),
  exact_lng double precision not null check (exact_lng between -180 and 180)
);

create table app.verification_docs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app.drivers (user_id) on delete cascade,
  kind text not null check (kind in ('driving_license', 'taxi_permit', 'vehicle_registration', 'national_id')),
  -- Path in the private document store (never a public URL).
  storage_path text not null,
  content_type text not null,
  size_bytes integer not null check (size_bytes > 0),
  status text not null default 'submitted' check (status in ('submitted', 'accepted', 'rejected', 'superseded')),
  created_at timestamptz not null,
  reviewed_by uuid,
  reviewed_at timestamptz
);
create index verification_docs_user_idx on app.verification_docs (user_id, created_at desc);

-- Files uploaded before `submitVerification` names them (one-time use, owner only).
create table app.uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app.users (id) on delete cascade,
  purpose text not null check (purpose in ('verification')),
  storage_path text not null unique,
  content_type text not null,
  size_bytes integer not null check (size_bytes > 0),
  created_at timestamptz not null,
  used_at timestamptz
);
create index uploads_user_idx on app.uploads (user_id, created_at desc);

-- ---------------------------------------------------------------------------------------------
-- Chat threads (before trips and bookings, which point at them)
-- ---------------------------------------------------------------------------------------------

create table app.threads (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct', 'trip_group')),
  trip_id uuid,
  booking_id uuid,
  -- Direct threads: the two user ids sorted and joined with ':' (one thread per pair).
  direct_key text unique,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check ((kind = 'direct') = (direct_key is not null))
);

create table app.thread_participants (
  thread_id uuid not null references app.threads (id) on delete cascade,
  user_id uuid not null references app.users (id) on delete cascade,
  joined_at timestamptz not null,
  -- Everything up to this instant was read by this participant.
  last_read_at timestamptz,
  muted boolean not null default false,
  hidden boolean not null default false,
  primary key (thread_id, user_id)
);
create index thread_participants_user_idx on app.thread_participants (user_id);

-- ---------------------------------------------------------------------------------------------
-- Trips and bookings
-- ---------------------------------------------------------------------------------------------

create table app.trips (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references app.drivers (user_id) on delete cascade,
  date date not null,                       -- Baghdad calendar date
  departure_time time not null,             -- Baghdad wall clock, minutes precision
  flex_minutes integer not null default 0 check (flex_minutes between 0 and 60),
  -- A start or end at the driver's home / work is stored as its 500 m grid cell centre (never exact).
  from_label text not null check (char_length(from_label) between 1 and 120),
  from_lat double precision not null,
  from_lng double precision not null,
  from_base_kind text check (from_base_kind in ('home', 'work')),
  to_label text not null check (char_length(to_label) between 1 and 120),
  to_lat double precision not null,
  to_lng double precision not null,
  to_base_kind text check (to_base_kind in ('home', 'work')),
  seats_total integer not null check (seats_total between 1 and 6),
  status text not null default 'scheduled' check (status in ('scheduled', 'in_progress', 'completed', 'cancelled')),
  note text check (char_length(note) <= 140),
  repeat_weekdays smallint[] check (repeat_weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  series_id uuid,
  group_thread_id uuid references app.threads (id) on delete set null,
  cancel_reason text check (char_length(cancel_reason) <= 140),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  started_at timestamptz,
  completed_at timestamptz
);
create index trips_driver_date_idx on app.trips (driver_id, date, departure_time);
create index trips_scheduled_idx on app.trips (date, departure_time) where status = 'scheduled';
create index trips_series_idx on app.trips (series_id) where series_id is not null;

create table app.bookings (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references app.trips (id) on delete cascade,
  driver_id uuid not null references app.drivers (user_id) on delete cascade,
  rider_id uuid not null references app.users (id) on delete cascade,
  seats integer not null check (seats between 1 and 6),
  -- Exact pickup: the rider always; the driver only once the booking is confirmed (completed, no_show).
  pickup_label text not null check (char_length(pickup_label) between 1 and 120),
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  dropoff_label text check (char_length(dropoff_label) between 1 and 120),
  dropoff_lat double precision,
  dropoff_lng double precision,
  note text check (char_length(note) <= 140),
  status text not null default 'requested' check (status in ('requested', 'confirmed', 'declined', 'cancelled', 'completed', 'no_show')),
  cancelled_by text check (cancelled_by in ('rider', 'driver')),
  cancel_reason text check (char_length(cancel_reason) <= 140),
  -- What the two agreed in chat; a note only, the app never handles money.
  agreed_price jsonb check (agreed_price is null or jsonb_typeof(agreed_price) = 'object'),
  thread_id uuid references app.threads (id) on delete set null,
  picked_up_at timestamptz,
  rating_by_rider smallint check (rating_by_rider between 1 and 5),
  rating_by_driver smallint check (rating_by_driver between 1 and 5),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (rider_id <> driver_id),
  check ((dropoff_lat is null) = (dropoff_lng is null))
);
-- One active request or booking per rider and trip.
create unique index bookings_one_active_idx on app.bookings (trip_id, rider_id) where status in ('requested', 'confirmed');
create index bookings_trip_idx on app.bookings (trip_id);
create index bookings_rider_idx on app.bookings (rider_id, created_at desc);
create index bookings_driver_idx on app.bookings (driver_id, created_at desc);

alter table app.threads
  add constraint threads_trip_fk foreign key (trip_id) references app.trips (id) on delete set null,
  add constraint threads_booking_fk foreign key (booking_id) references app.bookings (id) on delete set null;

create table app.reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references app.bookings (id) on delete cascade,
  author_id uuid not null references app.users (id) on delete cascade,
  subject_id uuid not null references app.users (id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  comment text check (char_length(comment) <= 500),
  created_at timestamptz not null,
  unique (booking_id, author_id),
  check (author_id <> subject_id)
);
create index reviews_subject_idx on app.reviews (subject_id, created_at desc);

-- Where the driver is during a started trip: riders on that trip only, at full precision, trip day only.
create table app.trip_live (
  trip_id uuid primary key references app.trips (id) on delete cascade,
  driver_lat double precision,
  driver_lng double precision,
  driver_heading real,
  updated_at timestamptz not null
);

-- ---------------------------------------------------------------------------------------------
-- Messages
-- ---------------------------------------------------------------------------------------------

create table app.messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references app.threads (id) on delete cascade,
  sender_id uuid references app.users (id) on delete set null, -- null = system message
  kind text not null check (kind in ('text', 'price_offer', 'location', 'system')),
  text text check (char_length(text) <= 1000),
  price_offer jsonb check (price_offer is null or jsonb_typeof(price_offer) = 'object'),
  location jsonb check (location is null or jsonb_typeof(location) = 'object'),
  system_key text,
  system_params jsonb,
  -- Params that name a person (user ids), shown in each reader's script when the message is read.
  system_user_params jsonb,
  -- The sender's id for this message: a retry with the same client id returns the stored message.
  client_id text check (char_length(client_id) <= 100),
  created_at timestamptz not null,
  -- Insertion order: breaks ties between messages written at the same instant (a booking and its system message).
  seq bigint generated always as identity,
  check ((kind = 'system') = (sender_id is null and system_key is not null))
);
create index messages_thread_time_idx on app.messages (thread_id, created_at desc, seq desc);
create unique index messages_client_id_idx on app.messages (thread_id, sender_id, client_id) where client_id is not null;

-- ---------------------------------------------------------------------------------------------
-- Community: road reports, traffic, people nearby
-- ---------------------------------------------------------------------------------------------

create table app.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references app.users (id) on delete cascade,
  type text not null check (type in ('traffic', 'police', 'accident', 'hazard', 'checkpoint', 'closure')),
  subtype text,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  geog geography(Point, 4326) generated always as (st_setsrid(st_makepoint(lng, lat), 4326)::geography) stored,
  heading real check (heading >= 0 and heading < 360),
  road_name text check (char_length(road_name) <= 120),
  note text check (char_length(note) <= 140),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  last_confirmed_at timestamptz,
  still_there_count integer not null default 0 check (still_there_count >= 0),
  not_there_count integer not null default 0 check (not_there_count >= 0),
  thanks_count integer not null default 0 check (thanks_count >= 0),
  removed_at timestamptz,
  removed_reason text check (removed_reason in ('reporter', 'voted_away', 'moderator'))
);
create index reports_geog_idx on app.reports using gist (geog);
create index reports_live_idx on app.reports (expires_at) where removed_at is null;
create index reports_reporter_idx on app.reports (reporter_id, created_at desc);

create table app.report_votes (
  report_id uuid not null references app.reports (id) on delete cascade,
  user_id uuid not null references app.users (id) on delete cascade,
  vote text not null check (vote in ('still_there', 'not_there')),
  -- This person's "still there" already extended the report (each person extends it once).
  extended boolean not null default false,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  primary key (report_id, user_id)
);

create table app.report_thanks (
  report_id uuid not null references app.reports (id) on delete cascade,
  user_id uuid not null references app.users (id) on delete cascade,
  created_at timestamptz not null,
  primary key (report_id, user_id)
);

-- Slow stretches of road, built from traffic reports and speed samples of at least 3 different people.
create table app.traffic_segments (
  id uuid primary key default gen_random_uuid(),
  severity text not null check (severity in ('moderate', 'heavy', 'standstill')),
  path geography(LineString, 4326) not null,
  speed_kmh real check (speed_kmh >= 0),
  delay_s integer check (delay_s >= 0),
  -- Where it came from (`report:<id>` or `samples:<cell>`), so it is updated instead of duplicated.
  source_key text not null unique,
  updated_at timestamptz not null,
  expires_at timestamptz not null
);
create index traffic_segments_path_idx on app.traffic_segments using gist (path);
create index traffic_segments_expiry_idx on app.traffic_segments (expires_at);

-- Anonymous speed samples: no user id and only a 300 m cell, kept 24 hours. `contributor` is a
-- per-hour salted hash, enough to count distinct people (k-anonymity) and useless to follow one.
create table app.traffic_samples (
  id bigint generated always as identity primary key,
  cell text not null,
  cell_lat double precision not null,
  cell_lng double precision not null,
  heading real,
  speed_kmh real not null check (speed_kmh between 0 and 400),
  contributor text not null,
  sampled_at timestamptz not null
);
create index traffic_samples_cell_idx on app.traffic_samples (cell, sampled_at desc);
create index traffic_samples_time_idx on app.traffic_samples (sampled_at);

-- People nearby. Unlogged (not written to the WAL, emptied by a crash: fine for 2-minute data).
-- Only the 300 m cell centre is stored, never the exact position; the public id rotates.
create unlogged table app.presence (
  user_id uuid primary key references app.users (id) on delete cascade,
  handle uuid not null,
  handle_rotates_at timestamptz not null,
  cell_lat double precision not null,
  cell_lng double precision not null,
  geog geography(Point, 4326) generated always as (st_setsrid(st_makepoint(cell_lng, cell_lat), 4326)::geography) stored,
  heading real,
  kind text not null check (kind in ('driver', 'taxi')),
  avatar_color text not null,
  last_seen_at timestamptz not null
);
create index presence_geog_idx on app.presence using gist (geog);
create index presence_seen_idx on app.presence (last_seen_at);

-- ---------------------------------------------------------------------------------------------
-- Delivery: realtime events, push outbox
-- ---------------------------------------------------------------------------------------------

-- Events shaped for one recipient (ServiceEvent JSON), written in the same transaction as the change.
-- The app reads them with `realtime.poll` (cursor = id), which survives internet cuts; a push channel
-- (Supabase Realtime or websockets) can be added on top without changing what is stored.
create table app.user_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references app.users (id) on delete cascade,
  event jsonb not null,
  created_at timestamptz not null
);
create index user_events_user_idx on app.user_events (user_id, id);
create index user_events_time_idx on app.user_events (created_at);

create table app.notification_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references app.users (id) on delete cascade,
  kind text not null,
  -- Text keys and params only (no exact location, phone or full name); built in the recipient's language when sent.
  payload jsonb not null,
  send_after timestamptz not null,
  sent_at timestamptz,
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null
);
create index notification_outbox_due_idx on app.notification_outbox (send_after) where sent_at is null;

-- ---------------------------------------------------------------------------------------------
-- Server plumbing: rate limits, idempotency, configuration, audit
-- ---------------------------------------------------------------------------------------------

-- Sliding-window rate limits (same rules as src/utils/rate-limit.ts). Rejected attempts are not recorded.
create table app.rate_hits (
  key text not null,
  at timestamptz not null
);
create index rate_hits_key_idx on app.rate_hits (key, at desc);
create index rate_hits_time_idx on app.rate_hits (at);

-- A retried write with the same Idempotency-Key returns the first answer (internet cuts, exam days).
create table app.idempotency_keys (
  user_id uuid not null references app.users (id) on delete cascade,
  key text not null check (char_length(key) between 8 and 100),
  method text not null,
  request_hash text not null,
  response jsonb not null,
  created_at timestamptz not null,
  primary key (user_id, key)
);
create index idempotency_keys_time_idx on app.idempotency_keys (created_at);

-- Server-side switches. Old app versions stay installed, so the server keeps its own copy of
-- `ENABLED_REPORT_TYPES` and the kill switches (docs/BACKEND_PLAN.md §11).
create table app.app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

insert into app.app_config (key, value) values
  ('enabled_report_types', '["traffic", "police", "accident", "hazard", "checkpoint", "closure"]'),
  ('signups_enabled', 'true'),
  ('reports_enabled', 'true'),
  ('bookings_enabled', 'true'),
  -- Founder decision pending (BACKEND_PLAN §15.3): may a driver who is not verified yet post trips?
  -- true keeps the demo's behaviour; riders still filter with "Verified only".
  ('unverified_drivers_can_post', 'true');

-- Append-only record of staff and security actions (admin panel, milestone M7).
create table app.audit_log (
  id bigint generated always as identity primary key,
  actor text not null,          -- 'system', 'user:<id>' or 'staff:<id>'
  action text not null,
  target text,
  reason text,
  details jsonb,
  created_at timestamptz not null
);
create index audit_log_time_idx on app.audit_log (created_at);

-- ---------------------------------------------------------------------------------------------
-- Lock everything down for client roles
-- ---------------------------------------------------------------------------------------------

do $$
declare
  t record;
begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t.tablename);
  end loop;
end $$;

revoke all on schema app from public;
revoke all on all tables in schema app from public;
revoke all on all sequences in schema app from public;
alter default privileges in schema app revoke all on tables from public;
alter default privileges in schema app revoke all on sequences from public;

-- Supabase's client roles: no access at all (they exist only on Supabase).
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on schema app from %I', r);
      execute format('revoke all on all tables in schema app from %I', r);
      execute format('revoke all on all sequences in schema app from %I', r);
      execute format('revoke all on all functions in schema app from %I', r);
    end if;
  end loop;
end $$;
