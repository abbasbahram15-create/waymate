/**
 * SQL fixtures: build a world straight in the test database (no HTTP sign-ups), then call views and
 * operations inside a real request context.
 *
 *   const sara = await insertUser(api, { displayName: 'Sara Ahmed' });
 *   const ali = await insertUser(api, { displayName: 'Ali Hassan' });
 *   const car = await insertDriver(api, ali.id);                       // + home (Karrada) and work (Mansour) bases
 *   const tripId = await insertTrip(api, ali.id, { from: { baseKind: 'home' } });
 *   const bookingId = await insertBooking(api, tripId, sara.id);       // requested
 *   const view = await withContext(api, { viewerId: ali.id }, (ctx) => buildBookings(ctx, ali.id, [bookingId]));
 *   const events = await takeEvents(api);                              // refs the operations emitted
 *
 * Defaults are sensible and every row gets a fresh `crypto.randomUUID()` id; times come from the test clock
 * (`api.clock`), so tests stay deterministic. Each helper writes and commits at once (use `api.reset()` in
 * `beforeEach` for a clean world). Private values (phone, exact base points, plate, exact pickup) are distinct
 * strings and numbers, so privacy tests can search serialized answers for them.
 */
import { randomUUID } from 'node:crypto';

import { PRIVACY_GRID_M } from '@/config/app';
import type {
  BaseKind,
  BookingStatus,
  Currency,
  ID,
  LanguageCode,
  LatLng,
  MessageKind,
  Place,
  PriceOffer,
  ReportType,
  ReportVote,
  ThreadKind,
  TripStatus,
  VerificationStatus,
} from '@/services/types';
import { snapToGrid } from '@/utils/privacy';
import { addDays, todayInBaghdad } from '@/utils/time';

import { RequestContext } from '../src/core/context';
import type { EventRef } from '../src/core/events';
import { directKey } from '../src/core/ids';
import { KARRADA, MANSOUR, type TestBackend } from './harness';

const AVATAR_COLORS = ['#2A5BB8', '#C8323C', '#2E7D4F', '#E8762C', '#6E4B33'];
let counter = 0;
const next = () => {
  counter += 1;
  return counter;
};

const now = (api: TestBackend) => api.clock.iso();

/** Tomorrow in Baghdad by the test clock (the product's main case). */
export function tomorrow(api: TestBackend): string {
  return addDays(todayInBaghdad(new Date(api.clock.now())), 1);
}

/** Today in Baghdad by the test clock. */
export function today(api: TestBackend): string {
  return todayInBaghdad(new Date(api.clock.now()));
}

/** A point `dLat`/`dLng` degrees away (handy for "exact" points that are not grid cell centres). */
export function offset(p: LatLng, dLat: number, dLng: number): LatLng {
  return { latitude: p.latitude + dLat, longitude: p.longitude + dLng };
}

// --- people -----------------------------------------------------------------------------------

export interface UserOptions {
  displayName?: string;
  altNames?: Partial<Record<LanguageCode, string>>;
  avatarColor?: string;
  avatarUrl?: string | null;
  languages?: LanguageCode[];
  ratingSum?: number;
  ratingCount?: number;
  reputation?: number;
  /** E.164; default: a fresh number from `api.nextPhone()`. null = none (deleted accounts). */
  phone?: string | null;
  homePlace?: Place | null;
  workPlace?: Place | null;
  memberSince?: string;
  suspended?: boolean;
  /** Marks the account deleted now (the name stays in the row, so tests can check it never shows). */
  deleted?: boolean;
}

export interface UserFixture {
  id: ID;
  phone: string | null;
  displayName: string;
}

export async function insertUser(api: TestBackend, opts: UserOptions = {}): Promise<UserFixture> {
  const id = randomUUID();
  const n = next();
  const at = now(api);
  const phone = opts.phone === undefined ? api.nextPhone() : opts.phone;
  const displayName = opts.displayName ?? `Test User${n}`;
  await api.db`
    insert into app.users
      (id, phone_e164, display_name, alt_names, avatar_color, avatar_url, languages, rating_sum, rating_count,
       reputation, home_place, work_place, member_since, created_at, updated_at, suspended_at, deleted_at)
    values (
      ${id}::uuid, ${phone}, ${displayName}, ${api.db.json(opts.altNames ?? {})}::jsonb,
      ${opts.avatarColor ?? AVATAR_COLORS[n % AVATAR_COLORS.length]}, ${opts.avatarUrl ?? null},
      ${opts.languages ?? ['en']}::text[], ${opts.ratingSum ?? 0}::int, ${opts.ratingCount ?? 0}::int,
      ${opts.reputation ?? 0}::int,
      ${opts.homePlace ? api.db.json(opts.homePlace) : null}::jsonb, ${opts.workPlace ? api.db.json(opts.workPlace) : null}::jsonb,
      ${opts.memberSince ?? at}::timestamptz, ${at}::timestamptz, ${at}::timestamptz,
      ${opts.suspended ? at : null}::timestamptz, ${opts.deleted ? at : null}::timestamptz
    )`;
  return { id, phone, displayName };
}

/** `blockerId` blocks `blockedId`. */
export async function insertBlock(api: TestBackend, blockerId: ID, blockedId: ID): Promise<void> {
  await api.db`
    insert into app.user_blocks (blocker_id, blocked_id, created_at)
    values (${blockerId}::uuid, ${blockedId}::uuid, ${now(api)}::timestamptz)
    on conflict do nothing`;
}

// --- drivers ----------------------------------------------------------------------------------

export interface BaseInput {
  kind: BaseKind;
  /** The exact point (stored only in `driver_bases_private`; the public row gets its 500 m cell centre). */
  exact: LatLng;
  /** The driver's own name for the area; null/absent = named from the map per viewer. */
  areaName?: string | null;
  radiusM?: number;
}

export interface DriverOptions {
  make?: string;
  model?: string;
  color?: string;
  colorHex?: string | null;
  year?: number | null;
  plate?: string;
  seats?: number;
  hasAirConditioning?: boolean;
  verification?: VerificationStatus;
  bio?: string | null;
  completedTrips?: number;
  reliability?: number;
  responseMinutes?: number | null;
  smokingAllowed?: boolean;
  luggageOk?: boolean;
  preferenceNote?: string | null;
  /** Default: home near Karrada and work near Mansour (exact points off the grid). [] = none. */
  bases?: BaseInput[];
}

export interface DriverFixture {
  userId: ID;
  plate: string;
  bases: { id: ID; kind: BaseKind; exact: LatLng; approx: LatLng; areaName: string | null }[];
}

/** Default exact base points: deliberately not grid cell centres, so a leak is visible. */
export const HOME_EXACT = offset(KARRADA, 0.00123, 0.00217);
export const WORK_EXACT = offset(MANSOUR, -0.00141, 0.00093);

export async function insertDriver(api: TestBackend, userId: ID, opts: DriverOptions = {}): Promise<DriverFixture> {
  const n = next();
  const at = now(api);
  const plate = opts.plate ?? `Baghdad ${String(482000 + n)}`;
  const plateKey = plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
  await api.db`
    insert into app.drivers
      (user_id, make, model, color, color_hex, year, plate_full, plate_key, seats, has_air_conditioning, verification,
       bio, completed_trips, reliability, response_minutes, smoking_allowed, luggage_ok, preference_note,
       created_at, updated_at)
    values (
      ${userId}::uuid, ${opts.make ?? 'Toyota'}, ${opts.model ?? 'Corolla'}, ${opts.color ?? 'white'},
      ${opts.colorHex ?? null}, ${opts.year === undefined ? 2019 : opts.year}::int, ${plate}, ${plateKey},
      ${opts.seats ?? 4}::int, ${opts.hasAirConditioning ?? true}, ${opts.verification ?? 'verified'},
      ${opts.bio === undefined ? 'Calm driver' : opts.bio}, ${opts.completedTrips ?? 0}::int, ${opts.reliability ?? 1}::real,
      ${opts.responseMinutes === undefined ? 5 : opts.responseMinutes}::int, ${opts.smokingAllowed ?? false},
      ${opts.luggageOk ?? true}, ${opts.preferenceNote ?? null}, ${at}::timestamptz, ${at}::timestamptz
    )`;
  const bases: DriverFixture['bases'] = [];
  const inputs = opts.bases ?? [
    { kind: 'home', exact: HOME_EXACT },
    { kind: 'work', exact: WORK_EXACT },
  ];
  for (const b of inputs) {
    const id = randomUUID();
    const approx = snapToGrid(b.exact, PRIVACY_GRID_M.driverBase);
    await api.db`
      insert into app.driver_bases (id, user_id, kind, area_name, approx_lat, approx_lng, approx_radius_m)
      values (${id}::uuid, ${userId}::uuid, ${b.kind}, ${b.areaName ?? null}, ${approx.latitude}::float8,
              ${approx.longitude}::float8, ${b.radiusM ?? 600}::int)`;
    await api.db`
      insert into app.driver_bases_private (base_id, exact_lat, exact_lng)
      values (${id}::uuid, ${b.exact.latitude}::float8, ${b.exact.longitude}::float8)`;
    bases.push({ id, kind: b.kind, exact: b.exact, approx, areaName: b.areaName ?? null });
  }
  return { userId, plate, bases };
}

// --- trips & bookings -------------------------------------------------------------------------

export interface EndpointInput {
  label?: string;
  /** Required unless `baseKind` is given (then the base's cell centre is used). */
  location?: LatLng;
  baseKind?: BaseKind;
}

export interface TripOptions {
  /** Default: tomorrow in Baghdad. */
  date?: string;
  departureTime?: string;
  flexMinutes?: number;
  /** Default: a typed street address near Karrada at an exact point (stored as given). */
  from?: EndpointInput;
  /** Default: "Al-Mansour Mall" at an exact point. */
  to?: EndpointInput;
  seatsTotal?: number;
  status?: TripStatus;
  note?: string | null;
  repeatWeekdays?: number[] | null;
  groupThreadId?: ID | null;
  createdAt?: string;
}

export const TRIP_FROM_LABEL = 'Street 62, house 14, Karrada';
export const TRIP_FROM_EXACT = offset(KARRADA, -0.00077, 0.00131);
export const TRIP_TO_EXACT = offset(MANSOUR, 0.00051, -0.00063);

async function endpointOf(
  api: TestBackend,
  driverId: ID,
  input: EndpointInput | undefined,
  fallback: { label: string; location: LatLng },
): Promise<{ label: string; location: LatLng; baseKind: BaseKind | null }> {
  if (input?.baseKind) {
    const [base] = await api.db<{ approx_lat: number; approx_lng: number; area_name: string | null }[]>`
      select approx_lat, approx_lng, area_name from app.driver_bases
      where user_id = ${driverId}::uuid and kind = ${input.baseKind}`;
    const location = base ? { latitude: base.approx_lat, longitude: base.approx_lng } : (input.location ?? fallback.location);
    return {
      label: input.label ?? base?.area_name ?? input.baseKind,
      location: snapToGrid(location, PRIVACY_GRID_M.driverBase),
      baseKind: input.baseKind,
    };
  }
  return { label: input?.label ?? fallback.label, location: input?.location ?? fallback.location, baseKind: null };
}

export async function insertTrip(api: TestBackend, driverId: ID, opts: TripOptions = {}): Promise<ID> {
  const id = randomUUID();
  const at = opts.createdAt ?? now(api);
  const from = await endpointOf(api, driverId, opts.from, { label: TRIP_FROM_LABEL, location: TRIP_FROM_EXACT });
  const to = await endpointOf(api, driverId, opts.to, { label: 'Al-Mansour Mall', location: TRIP_TO_EXACT });
  const status = opts.status ?? 'scheduled';
  await api.db`
    insert into app.trips
      (id, driver_id, date, departure_time, flex_minutes, from_label, from_lat, from_lng, from_base_kind,
       to_label, to_lat, to_lng, to_base_kind, seats_total, status, note, repeat_weekdays, group_thread_id,
       created_at, updated_at, started_at, completed_at)
    values (
      ${id}::uuid, ${driverId}::uuid, ${opts.date ?? tomorrow(api)}::date, ${opts.departureTime ?? '07:30'}::time,
      ${opts.flexMinutes ?? 10}::int, ${from.label}, ${from.location.latitude}::float8, ${from.location.longitude}::float8,
      ${from.baseKind}, ${to.label}, ${to.location.latitude}::float8, ${to.location.longitude}::float8, ${to.baseKind},
      ${opts.seatsTotal ?? 3}::int, ${status}, ${opts.note ?? null}, ${opts.repeatWeekdays ?? null}::smallint[],
      ${opts.groupThreadId ?? null}::uuid, ${at}::timestamptz, ${at}::timestamptz,
      ${status === 'in_progress' || status === 'completed' ? at : null}::timestamptz,
      ${status === 'completed' ? at : null}::timestamptz
    )`;
  return id;
}

export interface BookingOptions {
  seats?: number;
  /** Default: a typed address near Karrada at an exact point (distinct from the trip's start). */
  pickup?: { label: string; location: LatLng };
  /** Default: none. */
  dropoff?: { label: string; location?: LatLng } | null;
  note?: string | null;
  status?: BookingStatus;
  cancelledBy?: 'rider' | 'driver' | null;
  cancelReason?: string | null;
  agreedPrice?: { amount: number; currency: Currency; per: 'seat' | 'trip'; agreedAt: string } | null;
  threadId?: ID | null;
  pickedUpAt?: string | null;
  /** Default: now for bookings that hold a seat, else null. */
  confirmedAt?: string | null;
  ratingByRider?: number | null;
  ratingByDriver?: number | null;
  createdAt?: string;
}

export const PICKUP_LABEL = 'Bab Al-Sharqi, gate of building 9';
export const PICKUP_EXACT = offset(KARRADA, 0.00213, -0.00187);

export async function insertBooking(api: TestBackend, tripId: ID, riderId: ID, opts: BookingOptions = {}): Promise<ID> {
  const id = randomUUID();
  const at = opts.createdAt ?? now(api);
  const [trip] = await api.db<{ driver_id: ID }[]>`select driver_id from app.trips where id = ${tripId}::uuid`;
  if (!trip) throw new Error(`insertBooking: no trip ${tripId}`);
  const status = opts.status ?? 'requested';
  const holds = status === 'confirmed' || status === 'completed' || status === 'no_show';
  const pickup = opts.pickup ?? { label: PICKUP_LABEL, location: PICKUP_EXACT };
  const dropoff = opts.dropoff ?? null;
  await api.db`
    insert into app.bookings
      (id, trip_id, driver_id, rider_id, seats, pickup_label, pickup_lat, pickup_lng, dropoff_label, dropoff_lat,
       dropoff_lng, note, status, cancelled_by, cancel_reason, agreed_price, thread_id, picked_up_at,
       rating_by_rider, rating_by_driver, created_at, updated_at, confirmed_at)
    values (
      ${id}::uuid, ${tripId}::uuid, ${trip.driver_id}::uuid, ${riderId}::uuid, ${opts.seats ?? 1}::int,
      ${pickup.label}, ${pickup.location.latitude}::float8, ${pickup.location.longitude}::float8,
      ${dropoff?.label ?? null}, ${dropoff?.location?.latitude ?? null}::float8, ${dropoff?.location?.longitude ?? null}::float8,
      ${opts.note ?? null}, ${status}, ${opts.cancelledBy ?? null}, ${opts.cancelReason ?? null},
      ${opts.agreedPrice ? api.db.json(opts.agreedPrice) : null}::jsonb, ${opts.threadId ?? null}::uuid,
      ${opts.pickedUpAt ?? null}::timestamptz, ${opts.ratingByRider ?? null}::smallint, ${opts.ratingByDriver ?? null}::smallint,
      ${at}::timestamptz, ${at}::timestamptz,
      ${opts.confirmedAt === undefined ? (holds ? at : null) : opts.confirmedAt}::timestamptz
    )`;
  return id;
}

// --- chat -------------------------------------------------------------------------------------

export interface ThreadOptions {
  tripId?: ID | null;
  bookingId?: ID | null;
  createdAt?: string;
  /** Participants' read marks (default: none read anything). */
  lastReadAt?: Record<ID, string | null>;
}

/** A thread with these participants (a direct thread needs exactly two). */
export async function insertThread(api: TestBackend, kind: ThreadKind, participantIds: ID[], opts: ThreadOptions = {}): Promise<ID> {
  if (kind === 'direct' && participantIds.length !== 2) throw new Error('insertThread: a direct thread has two people');
  const id = randomUUID();
  const at = opts.createdAt ?? now(api);
  const key = kind === 'direct' ? directKey(participantIds[0], participantIds[1]) : null;
  await api.db`
    insert into app.threads (id, kind, trip_id, booking_id, direct_key, created_at, updated_at)
    values (${id}::uuid, ${kind}, ${opts.tripId ?? null}::uuid, ${opts.bookingId ?? null}::uuid, ${key},
            ${at}::timestamptz, ${at}::timestamptz)`;
  for (const userId of participantIds) {
    await api.db`
      insert into app.thread_participants (thread_id, user_id, joined_at, last_read_at)
      values (${id}::uuid, ${userId}::uuid, ${at}::timestamptz, ${opts.lastReadAt?.[userId] ?? null}::timestamptz)`;
  }
  return id;
}

export async function setLastRead(api: TestBackend, threadId: ID, userId: ID, iso: string | null): Promise<void> {
  await api.db`
    update app.thread_participants set last_read_at = ${iso}::timestamptz
    where thread_id = ${threadId}::uuid and user_id = ${userId}::uuid`;
}

export interface MessageOptions {
  kind?: MessageKind;
  text?: string | null;
  priceOffer?: { amount: number; currency: Currency; per: 'seat' | 'trip'; status?: PriceOffer['status']; bookingId?: ID };
  location?: { label?: string; location: LatLng };
  systemKey?: string;
  systemParams?: Record<string, string | number>;
  systemUserParams?: Record<string, ID>;
  clientId?: string | null;
  createdAt?: string;
}

/** A message (`senderId` null = system; give `systemKey` then). Bumps the thread's `updated_at`. */
export async function insertMessage(api: TestBackend, threadId: ID, senderId: ID | null, opts: MessageOptions = {}): Promise<ID> {
  const id = randomUUID();
  const at = opts.createdAt ?? now(api);
  const kind: MessageKind = opts.kind ?? (senderId ? (opts.priceOffer ? 'price_offer' : opts.location ? 'location' : 'text') : 'system');
  const text = opts.text === undefined ? (kind === 'text' ? `Hello ${next()}` : null) : opts.text;
  const offer = opts.priceOffer ? { status: 'pending', ...opts.priceOffer } : null;
  await api.db`
    insert into app.messages
      (id, thread_id, sender_id, kind, text, price_offer, location, system_key, system_params, system_user_params,
       client_id, created_at)
    values (
      ${id}::uuid, ${threadId}::uuid, ${senderId}::uuid, ${kind}, ${text},
      ${offer ? api.db.json(offer) : null}::jsonb, ${opts.location ? api.db.json(opts.location) : null}::jsonb,
      ${kind === 'system' ? (opts.systemKey ?? 'system.tripStarted') : (opts.systemKey ?? null)},
      ${opts.systemParams ? api.db.json(opts.systemParams) : null}::jsonb,
      ${opts.systemUserParams ? api.db.json(opts.systemUserParams) : null}::jsonb,
      ${opts.clientId ?? null}, ${at}::timestamptz
    )`;
  await api.db`update app.threads set updated_at = greatest(updated_at, ${at}::timestamptz) where id = ${threadId}::uuid`;
  return id;
}

// --- community --------------------------------------------------------------------------------

export interface ReportOptions {
  type?: ReportType;
  subtype?: string | null;
  location?: LatLng;
  heading?: number | null;
  roadName?: string | null;
  note?: string | null;
  createdAt?: string;
  /** Default: one hour after now. */
  expiresAt?: string;
  lastConfirmedAt?: string | null;
  stillThereCount?: number;
  notThereCount?: number;
  thanksCount?: number;
  removedAt?: string | null;
  removedReason?: 'reporter' | 'voted_away' | 'moderator' | null;
}

export async function insertReport(api: TestBackend, reporterId: ID, opts: ReportOptions = {}): Promise<ID> {
  const id = randomUUID();
  const at = opts.createdAt ?? now(api);
  const location = opts.location ?? offset(KARRADA, 0.0004, 0.0002);
  await api.db`
    insert into app.reports
      (id, reporter_id, type, subtype, lat, lng, heading, road_name, note, created_at, expires_at, last_confirmed_at,
       still_there_count, not_there_count, thanks_count, removed_at, removed_reason)
    values (
      ${id}::uuid, ${reporterId}::uuid, ${opts.type ?? 'police'}, ${opts.subtype ?? null},
      ${location.latitude}::float8, ${location.longitude}::float8, ${opts.heading ?? null}::real,
      ${opts.roadName ?? null}, ${opts.note ?? null}, ${at}::timestamptz,
      ${opts.expiresAt ?? new Date(api.clock.now() + 3_600_000).toISOString()}::timestamptz,
      ${opts.lastConfirmedAt ?? null}::timestamptz, ${opts.stillThereCount ?? 0}::int, ${opts.notThereCount ?? 0}::int,
      ${opts.thanksCount ?? 0}::int, ${opts.removedAt ?? null}::timestamptz, ${opts.removedReason ?? null}
    )`;
  return id;
}

export async function insertVote(api: TestBackend, reportId: ID, userId: ID, vote: ReportVote): Promise<void> {
  const at = now(api);
  await api.db`
    insert into app.report_votes (report_id, user_id, vote, extended, created_at, updated_at)
    values (${reportId}::uuid, ${userId}::uuid, ${vote}, ${vote === 'still_there'}, ${at}::timestamptz, ${at}::timestamptz)
    on conflict (report_id, user_id) do update set vote = excluded.vote, updated_at = excluded.updated_at`;
}

export async function insertThanks(api: TestBackend, reportId: ID, userId: ID): Promise<void> {
  await api.db`
    insert into app.report_thanks (report_id, user_id, created_at)
    values (${reportId}::uuid, ${userId}::uuid, ${now(api)}::timestamptz)
    on conflict do nothing`;
}

// --- request context and events ---------------------------------------------------------------

export interface ContextOptions {
  /** The signed-in user (null = signed out). */
  viewerId?: ID | null;
  /** Language of the request (`X-Axiaway-Lang`). Default English. */
  lang?: LanguageCode;
  /** Name in logs (default `test.fixture`). */
  method?: string;
}

/**
 * Runs `fn` in one transaction with a `RequestContext` like a real request (deps from `api.deps`, clock from
 * `api.clock`, `search_path` set): committed when `fn` resolves, rolled back when it throws. Events it emits
 * are stored in `app.user_events` at commit, as the request runner does (read them with `takeEvents`).
 */
export async function withContext<T>(api: TestBackend, opts: ContextOptions, fn: (ctx: RequestContext) => Promise<T>): Promise<T> {
  const result = await api.db.begin(async (tx) => {
    await tx`select set_config('search_path', 'app, extensions, public', true)`;
    const ctx = new RequestContext(api.deps, tx, {
      method: opts.method ?? 'test.fixture',
      nowMs: api.clock.now(),
      lang: opts.lang ?? 'en',
      ipHash: null,
      idempotencyKey: null,
      token: null,
    });
    ctx.viewerId = opts.viewerId ?? null;
    const value = await fn(ctx);
    const at = ctx.nowIso();
    for (const e of ctx.takeEvents()) {
      await tx`
        insert into app.user_events (user_id, event, created_at)
        values (${e.userId}::uuid, ${tx.json(e.ref)}::jsonb, ${at}::timestamptz)`;
    }
    return { value };
  });
  return (result as { value: T }).value;
}

export interface StoredEvent {
  id: number;
  /** Id of the transaction that stored it (decimal): with `id` it makes the poll cursor `<xid>:<id>`. */
  xid: string;
  userId: ID;
  ref: EventRef;
}

/** Stored event refs (oldest first), optionally for one user. */
export async function readEvents(api: TestBackend, userId?: ID): Promise<StoredEvent[]> {
  const rows = await api.db<{ id: number; xid: string; user_id: ID; event: EventRef }[]>`
    select id, xid::text as xid, user_id, event from app.user_events
    where ${userId ?? null}::uuid is null or user_id = ${userId ?? null}::uuid
    order by id`;
  return rows.map((r) => ({ id: r.id, xid: r.xid, userId: r.user_id, ref: r.event }));
}

/** All stored event refs (oldest first), deleting them: what happened since the last call. */
export async function takeEvents(api: TestBackend): Promise<StoredEvent[]> {
  const events = await readEvents(api);
  await api.db`delete from app.user_events`;
  return events;
}
