/**
 * Database rows as the views read them, and batched loaders: each takes a list of ids and answers with a
 * `Map` in ONE query, so a list of N items costs a constant number of round trips (no N+1).
 *
 * Rows are internal: responses are always built field by field by the view functions, never spread from a
 * row. Loaders of other people's data never select private columns (phone, places): `loadMeRow` is the
 * owner's own loader.
 */
import type {
  BaseKind,
  BookingStatus,
  Currency,
  ID,
  LanguageCode,
  MessageKind,
  Place,
  PriceOffer,
  ReportType,
  ReportVote,
  ThreadKind,
  TripStatus,
  VerificationStatus,
} from '@/services/types';

import type { RequestContext } from '../core/context';
import { groupBy, SEAT_HOLDING, uniqueIds } from './shared';

// --- people -----------------------------------------------------------------------------------

/** Public columns of `app.users` (never the phone or places), plus the user's driver verification. */
export interface UserRow {
  id: ID;
  display_name: string;
  alt_names: Partial<Record<LanguageCode, string>> | null;
  avatar_color: string;
  avatar_url: string | null;
  languages: string[];
  rating_sum: number;
  rating_count: number;
  reputation: number;
  member_since: string;
  suspended_at: string | null;
  deleted_at: string | null;
  /** Verification of the user's driver profile; null when they have none. */
  driver_verification: VerificationStatus | null;
}

/** The owner's own row: public columns plus phone and places. */
export interface MeRow extends UserRow {
  phone_e164: string | null;
  home_place: Place | null;
  work_place: Place | null;
}

export async function loadUsers(ctx: RequestContext, ids: Iterable<ID | null | undefined>): Promise<Map<ID, UserRow>> {
  const list = uniqueIds(ids);
  if (!list.length) return new Map();
  const rows = await ctx.tx<UserRow[]>`
    select u.id, u.display_name, u.alt_names, u.avatar_color, u.avatar_url, u.languages, u.rating_sum,
           u.rating_count, u.reputation, u.member_since, u.suspended_at, u.deleted_at,
           d.verification as driver_verification
    from app.users u
    left join app.drivers d on d.user_id = u.id
    where u.id = any(${list}::uuid[])`;
  return new Map(rows.map((r) => [r.id, r]));
}

export async function loadMeRow(ctx: RequestContext, userId: ID): Promise<MeRow | null> {
  const list = uniqueIds([userId]);
  if (!list.length) return null;
  const [row] = await ctx.tx<MeRow[]>`
    select u.id, u.display_name, u.alt_names, u.avatar_color, u.avatar_url, u.languages, u.rating_sum,
           u.rating_count, u.reputation, u.member_since, u.suspended_at, u.deleted_at,
           d.verification as driver_verification, u.phone_e164, u.home_place, u.work_place
    from app.users u
    left join app.drivers d on d.user_id = u.id
    where u.id = ${list[0]}::uuid`;
  return row ?? null;
}

// --- drivers ----------------------------------------------------------------------------------

export interface DriverRow {
  user_id: ID;
  make: string;
  model: string;
  color: string;
  color_hex: string | null;
  year: number | null;
  /** Full plate: only the driver themself and riders of a confirmed booking may see it. */
  plate_full: string;
  seats: number;
  has_air_conditioning: boolean;
  verification: VerificationStatus;
  bio: string | null;
  completed_trips: number;
  reliability: number;
  response_minutes: number | null;
  smoking_allowed: boolean;
  luggage_ok: boolean;
  preference_note: string | null;
}

/** Public part of a base: the 500 m grid cell centre and the driver's own name for the area. */
export interface BaseRow {
  id: ID;
  user_id: ID;
  kind: BaseKind;
  area_name: string | null;
  approx_lat: number;
  approx_lng: number;
  approx_radius_m: number;
}

/** Owner only: the base with its exact point (`app.driver_bases_private`). */
export interface PrivateBaseRow extends BaseRow {
  exact_lat: number | null;
  exact_lng: number | null;
}

export async function loadDrivers(ctx: RequestContext, ids: Iterable<ID | null | undefined>): Promise<Map<ID, DriverRow>> {
  const list = uniqueIds(ids);
  if (!list.length) return new Map();
  const rows = await ctx.tx<DriverRow[]>`
    select user_id, make, model, color, color_hex, year, plate_full, seats, has_air_conditioning, verification, bio,
           completed_trips, reliability, response_minutes, smoking_allowed, luggage_ok, preference_note
    from app.drivers
    where user_id = any(${list}::uuid[])`;
  return new Map(rows.map((r) => [r.user_id, r]));
}

/** Public bases per driver (home first). */
export async function loadBases(ctx: RequestContext, driverIds: Iterable<ID | null | undefined>): Promise<Map<ID, BaseRow[]>> {
  const list = uniqueIds(driverIds);
  if (!list.length) return new Map();
  const rows = await ctx.tx<BaseRow[]>`
    select id, user_id, kind, area_name, approx_lat, approx_lng, approx_radius_m
    from app.driver_bases
    where user_id = any(${list}::uuid[])
    order by user_id, kind`;
  return groupBy(rows, (r) => r.user_id);
}

/** The owner's bases with their exact points. Never call this for anyone but the owner. */
export async function loadPrivateBases(ctx: RequestContext, driverId: ID): Promise<PrivateBaseRow[]> {
  const list = uniqueIds([driverId]);
  if (!list.length) return [];
  return ctx.tx<PrivateBaseRow[]>`
    select b.id, b.user_id, b.kind, b.area_name, b.approx_lat, b.approx_lng, b.approx_radius_m,
           p.exact_lat, p.exact_lng
    from app.driver_bases b
    left join app.driver_bases_private p on p.base_id = b.id
    where b.user_id = ${list[0]}::uuid
    order by b.kind`;
}

// --- trips & bookings -------------------------------------------------------------------------

export interface TripRow {
  id: ID;
  driver_id: ID;
  date: string;
  departure_time: string;
  flex_minutes: number;
  from_label: string;
  from_lat: number;
  from_lng: number;
  from_base_kind: BaseKind | null;
  to_label: string;
  to_lat: number;
  to_lng: number;
  to_base_kind: BaseKind | null;
  seats_total: number;
  status: TripStatus;
  note: string | null;
  repeat_weekdays: number[] | null;
  series_id: ID | null;
  group_thread_id: ID | null;
  cancel_reason: string | null;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface AgreedPriceJson {
  amount?: unknown;
  currency?: unknown;
  per?: unknown;
  agreedAt?: unknown;
}

export interface BookingRow {
  id: ID;
  trip_id: ID;
  driver_id: ID;
  rider_id: ID;
  seats: number;
  /** Exact pickup: the rider always; the driver once the booking holds a seat. */
  pickup_label: string;
  pickup_lat: number;
  pickup_lng: number;
  dropoff_label: string | null;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  note: string | null;
  status: BookingStatus;
  cancelled_by: 'rider' | 'driver' | null;
  cancel_reason: string | null;
  agreed_price: AgreedPriceJson | null;
  thread_id: ID | null;
  picked_up_at: string | null;
  rating_by_rider: number | null;
  rating_by_driver: number | null;
  created_at: string;
  updated_at: string;
  /** When the driver accepted it (migration 0002); null if never accepted. */
  confirmed_at: string | null;
}

/** A booking that holds seats on a trip (what trip views need: seat counts and riders). */
export interface SeatRow {
  id: ID;
  trip_id: ID;
  rider_id: ID;
  seats: number;
  status: BookingStatus;
  created_at: string;
}

export async function loadTrips(ctx: RequestContext, ids: Iterable<ID | null | undefined>): Promise<Map<ID, TripRow>> {
  const list = uniqueIds(ids);
  if (!list.length) return new Map();
  const rows = await ctx.tx<TripRow[]>`select * from app.trips where id = any(${list}::uuid[])`;
  return new Map(rows.map((r) => [r.id, r]));
}

/** Seat-holding bookings per trip (confirmed, completed, no_show), oldest first. */
export async function loadSeatHolders(ctx: RequestContext, tripIds: Iterable<ID | null | undefined>): Promise<Map<ID, SeatRow[]>> {
  const list = uniqueIds(tripIds);
  if (!list.length) return new Map();
  const rows = await ctx.tx<SeatRow[]>`
    select id, trip_id, rider_id, seats, status, created_at
    from app.bookings
    where trip_id = any(${list}::uuid[]) and status = any(${[...SEAT_HOLDING]}::text[])
    order by trip_id, created_at, id`;
  return groupBy(rows, (r) => r.trip_id);
}

export async function loadBookings(ctx: RequestContext, ids: Iterable<ID | null | undefined>): Promise<Map<ID, BookingRow>> {
  const list = uniqueIds(ids);
  if (!list.length) return new Map();
  const rows = await ctx.tx<BookingRow[]>`select * from app.bookings where id = any(${list}::uuid[])`;
  return new Map(rows.map((r) => [r.id, r]));
}

export interface TripLiveRow {
  trip_id: ID;
  driver_lat: number | null;
  driver_lng: number | null;
  driver_heading: number | null;
  updated_at: string;
}

export async function loadTripLive(ctx: RequestContext, tripIds: Iterable<ID | null | undefined>): Promise<Map<ID, TripLiveRow>> {
  const list = uniqueIds(tripIds);
  if (!list.length) return new Map();
  const rows = await ctx.tx<TripLiveRow[]>`
    select trip_id, driver_lat, driver_lng, driver_heading, updated_at
    from app.trip_live
    where trip_id = any(${list}::uuid[])`;
  return new Map(rows.map((r) => [r.trip_id, r]));
}

// --- chat -------------------------------------------------------------------------------------

export interface ThreadRow {
  id: ID;
  kind: ThreadKind;
  trip_id: ID | null;
  booking_id: ID | null;
  direct_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface ParticipantRow {
  thread_id: ID;
  user_id: ID;
  joined_at: string;
  /** Everything up to this instant was read by this participant. */
  last_read_at: string | null;
}

export interface PriceOfferJson {
  amount?: unknown;
  currency?: unknown;
  per?: unknown;
  status?: unknown;
  bookingId?: unknown;
  respondedAt?: unknown;
}

export interface LocationJson {
  label?: unknown;
  location?: { latitude?: unknown; longitude?: unknown } | null;
}

export interface MessageRow {
  id: ID;
  thread_id: ID;
  /** null = system message. */
  sender_id: ID | null;
  kind: MessageKind;
  text: string | null;
  price_offer: PriceOfferJson | null;
  location: LocationJson | null;
  system_key: string | null;
  system_params: Record<string, unknown> | null;
  /** Params that name a person: user ids, shown in each reader's script. */
  system_user_params: Record<string, unknown> | null;
  client_id: string | null;
  created_at: string;
  seq: number;
}

export async function loadThreads(ctx: RequestContext, ids: Iterable<ID | null | undefined>): Promise<Map<ID, ThreadRow>> {
  const list = uniqueIds(ids);
  if (!list.length) return new Map();
  const rows = await ctx.tx<ThreadRow[]>`
    select id, kind, trip_id, booking_id, direct_key, created_at, updated_at
    from app.threads
    where id = any(${list}::uuid[])`;
  return new Map(rows.map((r) => [r.id, r]));
}

/** Participants per thread, in the order they joined. */
export async function loadParticipants(
  ctx: RequestContext,
  threadIds: Iterable<ID | null | undefined>,
): Promise<Map<ID, ParticipantRow[]>> {
  const list = uniqueIds(threadIds);
  if (!list.length) return new Map();
  const rows = await ctx.tx<ParticipantRow[]>`
    select thread_id, user_id, joined_at, last_read_at
    from app.thread_participants
    where thread_id = any(${list}::uuid[])
    order by thread_id, joined_at, user_id`;
  return groupBy(rows, (r) => r.thread_id);
}

export async function loadMessages(ctx: RequestContext, ids: Iterable<ID | null | undefined>): Promise<Map<ID, MessageRow>> {
  const list = uniqueIds(ids);
  if (!list.length) return new Map();
  const rows = await ctx.tx<MessageRow[]>`select * from app.messages where id = any(${list}::uuid[])`;
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * The newest message of each thread (ties broken by insertion order). One index probe per thread: a plain
 * `distinct on (thread_id)` would read every message of up to 300 chats (Postgres 16 has no skip scan).
 */
export async function loadLastMessages(
  ctx: RequestContext,
  threadIds: Iterable<ID | null | undefined>,
): Promise<Map<ID, MessageRow>> {
  const list = uniqueIds(threadIds);
  if (!list.length) return new Map();
  const rows = await ctx.tx<MessageRow[]>`
    select m.*
    from unnest(${list}::uuid[]) as t(id)
    cross join lateral (
      select * from app.messages where thread_id = t.id order by created_at desc, seq desc limit 1
    ) m`;
  return new Map(rows.map((r) => [r.thread_id, r]));
}

/** Messages not written by the viewer and newer than what they read (system messages count), per thread. */
export async function loadUnreadCounts(
  ctx: RequestContext,
  viewerId: ID | null,
  threadIds: Iterable<ID | null | undefined>,
): Promise<Map<ID, number>> {
  const list = uniqueIds(threadIds);
  if (!list.length || !viewerId) return new Map();
  const rows = await ctx.tx<{ thread_id: ID; n: number }[]>`
    select m.thread_id, count(*)::int as n
    from app.messages m
    join app.thread_participants p on p.thread_id = m.thread_id and p.user_id = ${viewerId}::uuid
    where m.thread_id = any(${list}::uuid[])
      and m.sender_id is distinct from ${viewerId}::uuid
      and (p.last_read_at is null or m.created_at > p.last_read_at)
    group by m.thread_id`;
  return new Map(rows.map((r) => [r.thread_id, r.n]));
}

// --- community --------------------------------------------------------------------------------

/** A report with what the views need about its reporter and the viewer's own vote and thanks. */
export interface ReportRow {
  id: ID;
  reporter_id: ID;
  type: ReportType;
  subtype: string | null;
  lat: number;
  lng: number;
  heading: number | null;
  road_name: string | null;
  note: string | null;
  created_at: string;
  expires_at: string;
  last_confirmed_at: string | null;
  still_there_count: number;
  not_there_count: number;
  thanks_count: number;
  removed_at: string | null;
  reporter_name: string;
  reporter_alt_names: Partial<Record<LanguageCode, string>> | null;
  reporter_reputation: number;
  reporter_avatar_color: string;
  reporter_deleted_at: string | null;
  my_vote: ReportVote | null;
  i_thanked: boolean;
}

export async function loadReports(
  ctx: RequestContext,
  viewerId: ID | null,
  ids: Iterable<ID | null | undefined>,
): Promise<Map<ID, ReportRow>> {
  const list = uniqueIds(ids);
  if (!list.length) return new Map();
  const viewer = viewerId ?? null;
  const rows = await ctx.tx<ReportRow[]>`
    select r.id, r.reporter_id, r.type, r.subtype, r.lat, r.lng, r.heading, r.road_name, r.note, r.created_at,
           r.expires_at, r.last_confirmed_at, r.still_there_count, r.not_there_count, r.thanks_count, r.removed_at,
           u.display_name as reporter_name, u.alt_names as reporter_alt_names, u.reputation as reporter_reputation,
           u.avatar_color as reporter_avatar_color, u.deleted_at as reporter_deleted_at,
           v.vote as my_vote, (t.user_id is not null) as i_thanked
    from app.reports r
    join app.users u on u.id = r.reporter_id
    left join app.report_votes v on v.report_id = r.id and v.user_id = ${viewer}::uuid
    left join app.report_thanks t on t.report_id = r.id and t.user_id = ${viewer}::uuid
    where r.id = any(${list}::uuid[])`;
  return new Map(rows.map((r) => [r.id, r]));
}

export interface ReviewRow {
  id: ID;
  booking_id: ID;
  author_id: ID;
  subject_id: ID;
  stars: number;
  comment: string | null;
  created_at: string;
}

export async function loadReviews(ctx: RequestContext, ids: Iterable<ID | null | undefined>): Promise<Map<ID, ReviewRow>> {
  const list = uniqueIds(ids);
  if (!list.length) return new Map();
  const rows = await ctx.tx<ReviewRow[]>`
    select id, booking_id, author_id, subject_id, stars, comment, created_at
    from app.reviews
    where id = any(${list}::uuid[])`;
  return new Map(rows.map((r) => [r.id, r]));
}

// --- json helpers -----------------------------------------------------------------------------

export function asCurrency(value: unknown): Currency | undefined {
  return value === 'IQD' || value === 'USD' ? value : undefined;
}

export function asPer(value: unknown): 'seat' | 'trip' | undefined {
  return value === 'seat' || value === 'trip' ? value : undefined;
}

export function asOfferStatus(value: unknown): PriceOffer['status'] | undefined {
  return value === 'pending' || value === 'accepted' || value === 'declined' || value === 'withdrawn' ? value : undefined;
}
