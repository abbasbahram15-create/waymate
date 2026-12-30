/**
 * Rides, rider side (docs/BACKEND_PLAN.md §4, behaviour of the rider methods of src/services/mock/rides.ts and
 * trips.ts) and `getLiveTrip`: finding drivers and trips, asking for a seat, cancelling, my bookings, rating.
 *
 * - Drivers are found and measured by their PUBLIC base (the 500 m grid cell centre), never the exact point;
 *   distances are rounded to 100 m and never 0 (`roundDistance`). Drivers who blocked me, whom I blocked,
 *   suspended ones, myself, rejected ones and drivers who do not share their area never show up.
 * - `requestBooking` takes the pair lock with the driver (serialises it with a block), then locks the trip (like
 *   every writer), then checks seats and "one active request per
 *   rider and trip" under that lock, so a double tap or two riders for the last seat cannot get past it.
 * - Dates and times are Baghdad wall-clock values; "now" and "today" come from `ctx`.
 */
import { MAX_BOOKING_DAYS_AHEAD, PRIVACY_GRID_M } from '@/config/app';
import { ServiceError } from '@/services/contracts';
import type { BaseKind, DriverSummary, ID, LocalDate } from '@/services/types';
import { distanceM, isInIraq } from '@/utils/geo';
import { roundDistance, snapToGrid } from '@/utils/privacy';
import { addDays, dayOffset, timeOfDayOf } from '@/utils/time';
import { leavesByMs } from '@/utils/trip-window';
import { parseInput, schemas } from '@/utils/validation';

import { requireEnabled } from '../core/app-config';
import type { RequestContext } from '../core/context';
import { newUuid } from '../core/crypto';
import { requireUuid } from '../core/ids';
import { RATE_LIMITS, rateLimit } from '../core/rate-limit';
import {
  bookingThread,
  cancelBookingRecord,
  emitBookingChanged,
  lockBooking,
  lockTrip,
  postSystem,
  seatsLeft,
} from '../ops';
import { lockPair } from '../ops/bookings';
import type { RidesHandlers } from '../rpc/registry';
import {
  ACTIVE_BOOKING,
  blockedBy,
  blockedEitherWay,
  type BookingRow,
  bookingContextsFromRows,
  bookingView,
  buildBookingContexts,
  buildLiveTrip,
  buildTrips,
  driverViewFrom,
  hiddenUserIds,
  loadDriverData,
  type ReviewRow,
  reviewViewsFromRows,
  SEAT_HOLDING,
  type TripRow,
  tripViewsFromRows,
} from '../views';

export type RiderMethods =
  | 'listNearbyDrivers'
  | 'getDriver'
  | 'listDriverTrips'
  | 'listDriverReviews'
  | 'getTrip'
  | 'requestBooking'
  | 'cancelBooking'
  | 'listMyBookings'
  | 'getBooking'
  | 'rateBooking'
  | 'getLiveTrip';

/** The most bases looked at in one search (the nearest ones). */
const MAX_BASES_PER_SEARCH = 600;
/** Trips shown per driver in a search. */
const NEXT_TRIPS = 3;
/** Reviews shown on a driver's profile. */
const MAX_REVIEWS = 50;

const GRID_M = PRIVACY_GRID_M.driverBase;

// --- helpers ----------------------------------------------------------------------------------

/** 'HH:mm' (the database may answer 'HH:mm:ss'). */
const hhmm = (time: string) => time.slice(0, 5);

/** The fields `src/utils/trip-window.ts` works with (`leavesByMs`: latest moment the driver may still leave). */
function timesOf(trip: Pick<TripRow, 'date' | 'departure_time' | 'flex_minutes'>) {
  return { date: trip.date, departureTime: trip.departure_time, flexMinutes: trip.flex_minutes };
}

/** Scheduled, inside the booking window (today … +7 days) and not yet gone. */
function isBookable(ctx: RequestContext, trip: TripRow): boolean {
  if (trip.status !== 'scheduled') return false;
  const offset = dayOffset(trip.date, new Date(ctx.now()));
  return offset >= 0 && offset <= MAX_BOOKING_DAYS_AHEAD && leavesByMs(timesOf(trip)) > ctx.now();
}

/**
 * A driver (or any user) the viewer may see: exists, is not suspended, and no block either way. The viewer
 * always sees themself. Everything else is `not_found`, so a blocked driver looks like one that does not exist.
 */
async function requireVisibleUser(ctx: RequestContext, viewerId: ID, userId: ID, what: string): Promise<void> {
  if (userId === viewerId) return;
  const [user] = await ctx.tx<{ suspended_at: string | null }[]>`select suspended_at from app.users where id = ${userId}::uuid`;
  if (!user || user.suspended_at) throw new ServiceError('not_found', `No such ${what}`);
  if (await blockedEitherWay(ctx, viewerId, userId)) throw new ServiceError('not_found', `No such ${what}`);
}

/** A booking I am the rider or the driver of (others get `not_found`). */
async function myBooking(ctx: RequestContext, bookingArg: unknown, meId: ID): Promise<BookingRow> {
  const id = requireUuid(parseInput(schemas.id, bookingArg), 'Booking');
  const [booking] = await ctx.tx<BookingRow[]>`select * from app.bookings where id = ${id}::uuid`;
  if (!booking || (booking.rider_id !== meId && booking.driver_id !== meId)) throw new ServiceError('not_found', 'No such booking');
  return booking;
}

// --- listNearbyDrivers ------------------------------------------------------------------------

async function nearbyDrivers(ctx: RequestContext, me: ID, queryArg: unknown): Promise<DriverSummary[]> {
  const q = parseInput(schemas.nearbyDriversQuery, queryArg);
  // 30 / minute, so repeated queries cannot triangulate a base.
  await rateLimit(ctx, `drivers:${me}`, RATE_LIMITS.driverSearches, 'Too many searches');
  const minSeats = q.minSeats ?? 1;
  const hidden = [...(await hiddenUserIds(ctx, me))];

  // Bases whose PUBLIC centre is near the search centre (a 1 % margin: the exact test below uses the app's
  // own distance function, so the answer matches the demo backend).
  const bases = await ctx.tx<{ user_id: ID; kind: BaseKind; approx_lat: number; approx_lng: number }[]>`
    select b.user_id, b.kind, b.approx_lat, b.approx_lng
    from app.driver_bases b
    join app.drivers d on d.user_id = b.user_id
    join app.users u on u.id = b.user_id
    where st_dwithin(
            b.approx_geog,
            st_makepoint(${q.center.longitude}::float8, ${q.center.latitude}::float8)::geography,
            ${q.radiusM * 1.01 + 1}::float8)
      and u.suspended_at is null and u.deleted_at is null
      and u.share_driver_area
      and d.verification <> 'rejected'
      and (not ${q.verifiedOnly === true}::boolean or d.verification = 'verified')
      and b.user_id <> ${me}::uuid
      and b.user_id <> all(${hidden}::uuid[])
    order by st_distance(
               b.approx_geog,
               st_makepoint(${q.center.longitude}::float8, ${q.center.latitude}::float8)::geography),
             b.user_id, b.kind
    limit ${MAX_BASES_PER_SEARCH}::int`;

  // The nearest public base of each driver.
  const nearest = new Map<ID, { d: number; kind: BaseKind }>();
  for (const base of bases) {
    const centre = snapToGrid({ latitude: base.approx_lat, longitude: base.approx_lng }, GRID_M);
    const d = distanceM(q.center, centre);
    if (d > q.radiusM) continue;
    const known = nearest.get(base.user_id);
    if (!known || d < known.d) nearest.set(base.user_id, { d, kind: base.kind });
  }
  if (nearest.size === 0) return [];

  // Their bookable trips with free seats, filtered like the demo backend.
  const today = ctx.today();
  const trips = await ctx.tx<(TripRow & { seats_taken: number })[]>`
    select t.*,
           coalesce((select sum(b.seats) from app.bookings b
                     where b.trip_id = t.id and b.status = any(${[...SEAT_HOLDING]}::text[])), 0)::int as seats_taken
    from app.trips t
    where t.driver_id = any(${[...nearest.keys()]}::uuid[])
      and t.status = 'scheduled'
      and t.date between ${today}::date and ${addDays(today, MAX_BOOKING_DAYS_AHEAD)}::date
      and (${q.date ?? null}::date is null or t.date = ${q.date ?? null}::date)
    order by t.date, t.departure_time, t.id`;
  const perDriver = new Map<ID, TripRow[]>();
  for (const t of trips) {
    if (leavesByMs(timesOf(t)) <= ctx.now()) continue;
    if (q.timeOfDay && q.timeOfDay !== 'any' && timeOfDayOf(hhmm(t.departure_time)) !== q.timeOfDay) continue;
    if (t.seats_total - t.seats_taken < minSeats) continue;
    const list = perDriver.get(t.driver_id) ?? [];
    if (list.length < NEXT_TRIPS) list.push(t);
    perDriver.set(t.driver_id, list);
  }
  if (perDriver.size === 0) return [];

  const [driverData, tripViews] = await Promise.all([
    loadDriverData(ctx, [...perDriver.keys()]),
    tripViewsFromRows(ctx, me, [...perDriver.values()].flat()),
  ]);
  const results: DriverSummary[] = [];
  for (const [driverId, driverTrips] of perDriver) {
    const near = nearest.get(driverId);
    const driver = driverViewFrom(ctx, driverData, driverId, { showPlate: false });
    if (!near || !driver) continue;
    results.push({
      driver,
      distanceM: roundDistance(near.d),
      nearestBase: near.kind,
      nextTrips: driverTrips.map((t) => tripViews.get(t.id)).filter((v) => v !== undefined),
    });
  }
  return results.sort((a, b) => a.distanceM - b.distanceM || (b.driver.profile.rating ?? 0) - (a.driver.profile.rating ?? 0));
}

// --- getTrip ----------------------------------------------------------------------------------

/** The driver and anyone with a booking on the trip see it; everyone else needs no block with the driver. */
async function canSeeTrip(ctx: RequestContext, me: ID, trip: TripRow): Promise<boolean> {
  if (trip.driver_id === me) return true;
  const [mine] = await ctx.tx`select 1 from app.bookings where trip_id = ${trip.id}::uuid and rider_id = ${me}::uuid limit 1`;
  if (mine) return true;
  const [driver] = await ctx.tx<{ suspended_at: string | null }[]>`select suspended_at from app.users where id = ${trip.driver_id}::uuid`;
  if (!driver || driver.suspended_at) return false;
  return !(await blockedEitherWay(ctx, me, trip.driver_id));
}

// --- handlers ---------------------------------------------------------------------------------

export const riderHandlers: Pick<RidesHandlers, RiderMethods> = {
  listNearbyDrivers: {
    auth: 'user',
    async run(ctx, query) {
      return nearbyDrivers(ctx, ctx.requireViewer(), query);
    },
  },

  getDriver: {
    auth: 'user',
    async run(ctx, driverArg) {
      const me = ctx.requireViewer();
      const id = requireUuid(parseInput(schemas.id, driverArg), 'Driver');
      await requireVisibleUser(ctx, me, id, 'driver');
      const data = await loadDriverData(ctx, [id]);
      // The full plate only for the driver themself.
      const view = driverViewFrom(ctx, data, id, { showPlate: me === id });
      if (!view) throw new ServiceError('not_found', 'No such driver');
      return view;
    },
  },

  listDriverTrips: {
    auth: 'user',
    async run(ctx, driverArg, fromArg) {
      const me = ctx.requireViewer();
      const id = requireUuid(parseInput(schemas.id, driverArg), 'Driver');
      const from: LocalDate = fromArg === undefined ? ctx.today() : parseInput(schemas.localDate, fromArg);
      const [driver] = await ctx.tx`select 1 from app.drivers where user_id = ${id}::uuid`;
      if (!driver) throw new ServiceError('not_found', 'No such driver');
      await requireVisibleUser(ctx, me, id, 'driver');
      const today = ctx.today();
      const rows = await ctx.tx<TripRow[]>`
        select * from app.trips
        where driver_id = ${id}::uuid and date >= ${from}::date
          and (status = 'in_progress'
               or (status = 'scheduled' and date between ${today}::date and ${addDays(today, MAX_BOOKING_DAYS_AHEAD)}::date))
        order by date, departure_time, id`;
      const open = rows.filter((t) => t.status === 'in_progress' || isBookable(ctx, t));
      const views = await tripViewsFromRows(ctx, me, open);
      return open.map((t) => views.get(t.id)).filter((v) => v !== undefined);
    },
  },

  listDriverReviews: {
    auth: 'user',
    async run(ctx, driverArg) {
      const me = ctx.requireViewer();
      const id = requireUuid(parseInput(schemas.id, driverArg), 'Driver');
      await requireVisibleUser(ctx, me, id, 'driver');
      const hidden = [...(await hiddenUserIds(ctx, me))];
      const rows = await ctx.tx<ReviewRow[]>`
        select * from app.reviews
        where subject_id = ${id}::uuid and author_id <> ${id}::uuid and author_id <> all(${hidden}::uuid[])
        order by created_at desc, id
        limit ${MAX_REVIEWS}::int`;
      return reviewViewsFromRows(ctx, rows);
    },
  },

  getTrip: {
    auth: 'user',
    async run(ctx, tripArg) {
      const me = ctx.requireViewer();
      const id = requireUuid(parseInput(schemas.id, tripArg), 'Trip');
      const [trip] = await ctx.tx<TripRow[]>`select * from app.trips where id = ${id}::uuid`;
      if (!trip || !(await canSeeTrip(ctx, me, trip))) throw new ServiceError('not_found', 'No such trip');
      const view = (await buildTrips(ctx, me, [id])).get(id);
      if (!view) throw new ServiceError('not_found', 'No such trip');
      return view;
    },
  },

  requestBooking: {
    auth: 'user',
    idempotent: true,
    async run(ctx, input) {
      const me = ctx.requireViewer();
      const data = parseInput(schemas.bookingRequest, input);
      const tripId = requireUuid(data.tripId, 'Trip');
      await requireEnabled(ctx, 'bookings_enabled', 'Bookings are paused for now');
      // The pair lock with the driver comes before the block check and before the trip lock (a block takes it too,
      // then settles the open requests): a request next to a block that is being made either commits first and is
      // settled by it, or sees the block. The driver of a trip never changes, so reading it unlocked is safe.
      const [owner] = await ctx.tx<{ driver_id: ID }[]>`select driver_id from app.trips where id = ${tripId}::uuid`;
      if (!owner) throw new ServiceError('not_found', 'No such trip');
      await lockPair(ctx, me, owner.driver_id);
      // Then the trip (the order every writer uses); all checks below see a stable trip.
      const trip = await lockTrip(ctx, tripId);
      if (!trip) throw new ServiceError('not_found', 'No such trip');
      const [driver] = await ctx.tx<{ suspended_at: string | null }[]>`select suspended_at from app.users where id = ${trip.driver_id}::uuid`;
      const iBlockedDriver = (await blockedBy(ctx, me, [trip.driver_id])).has(trip.driver_id);
      // A driver who blocked me (or is suspended) looks like a trip that does not exist.
      if (!driver || driver.suspended_at || (!iBlockedDriver && (await blockedEitherWay(ctx, me, trip.driver_id)))) {
        throw new ServiceError('not_found', 'No such trip');
      }
      if (trip.driver_id === me) throw new ServiceError('forbidden', 'You cannot book your own trip');
      if (iBlockedDriver) throw new ServiceError('blocked', 'You blocked this driver');
      if (!isBookable(ctx, trip)) throw new ServiceError('conflict', 'This trip is no longer open for booking');
      if (!isInIraq(data.pickup.location)) {
        throw new ServiceError('invalid_input', 'Pickups are inside Iraq', { details: { field: 'pickup.location' } });
      }
      if (data.dropoff?.location && !isInIraq(data.dropoff.location)) {
        throw new ServiceError('invalid_input', 'Drop-offs are inside Iraq', { details: { field: 'dropoff.location' } });
      }
      // Double taps and repeated requests: one active request per rider and trip.
      const [existing] = await ctx.tx<{ id: ID }[]>`
        select id from app.bookings
        where trip_id = ${trip.id}::uuid and rider_id = ${me}::uuid and status = any(${[...ACTIVE_BOOKING]}::text[])
        limit 1`;
      if (existing) {
        throw new ServiceError('conflict', 'You already asked for a seat on this trip', { details: { bookingId: existing.id } });
      }
      const left = await seatsLeft(ctx, trip);
      if (data.seats > left) throw new ServiceError('seats_unavailable', 'Not enough free seats', { details: { seatsLeft: left } });
      await rateLimit(ctx, `booking:${me}`, RATE_LIMITS.bookingRequests, 'Too many booking requests');

      const now = ctx.nowIso();
      const [booking] = await ctx.tx<BookingRow[]>`
        insert into app.bookings
          (id, trip_id, driver_id, rider_id, seats, pickup_label, pickup_lat, pickup_lng, dropoff_label, dropoff_lat,
           dropoff_lng, note, status, created_at, updated_at)
        values (
          ${newUuid()}::uuid, ${trip.id}::uuid, ${trip.driver_id}::uuid, ${me}::uuid, ${data.seats}::int,
          ${data.pickup.label}, ${data.pickup.location.latitude}::float8, ${data.pickup.location.longitude}::float8,
          ${data.dropoff?.label ?? null}, ${data.dropoff?.location?.latitude ?? null}::float8,
          ${data.dropoff?.location?.longitude ?? null}::float8, ${data.note ?? null}, 'requested',
          ${now}::timestamptz, ${now}::timestamptz)
        returning *`;
      const thread = await bookingThread(ctx, booking);
      await postSystem(ctx, thread.id, 'system.bookingRequested', { seats: booking.seats }, { name: me });
      emitBookingChanged(ctx, booking);
      return bookingView(ctx, { ...booking, thread_id: thread.id }, me);
    },
  },

  cancelBooking: {
    auth: 'user',
    async run(ctx, bookingArg, reasonArg) {
      const me = ctx.requireViewer();
      const found = await myBooking(ctx, bookingArg, me);
      const why = parseInput(schemas.reason, reasonArg);
      // Trip, then booking: a cancel and an answer at the same moment take turns.
      const locked = await lockBooking(ctx, found.id);
      if (!locked) throw new ServiceError('not_found', 'No such booking');
      const { booking } = locked;
      if (booking.status === 'cancelled') return bookingView(ctx, booking, me);
      if (!(ACTIVE_BOOKING as readonly string[]).includes(booking.status) || booking.picked_up_at) {
        throw new ServiceError('conflict', 'This booking can no longer be cancelled');
      }
      const cancelled = await cancelBookingRecord(ctx, booking.id, booking.rider_id === me ? 'rider' : 'driver', why);
      return bookingView(ctx, cancelled, me);
    },
  },

  listMyBookings: {
    auth: 'user',
    async run(ctx) {
      const me = ctx.requireViewer();
      const rows = await ctx.tx<BookingRow[]>`
        select * from app.bookings where rider_id = ${me}::uuid order by created_at desc, id desc`;
      const contexts = await bookingContextsFromRows(ctx, me, rows);
      return rows.map((b) => contexts.get(b.id)).filter((c) => c !== undefined);
    },
  },

  getBooking: {
    auth: 'user',
    async run(ctx, bookingArg) {
      const me = ctx.requireViewer();
      const booking = await myBooking(ctx, bookingArg, me);
      const view = (await buildBookingContexts(ctx, me, [booking.id])).get(booking.id);
      if (!view) throw new ServiceError('not_found', 'No such booking');
      return view;
    },
  },

  rateBooking: {
    auth: 'user',
    async run(ctx, bookingArg, starsArg, commentArg) {
      const me = ctx.requireViewer();
      const found = await myBooking(ctx, bookingArg, me);
      const input = parseInput(schemas.rating, { stars: starsArg, comment: commentArg });
      const locked = await lockBooking(ctx, found.id);
      if (!locked) throw new ServiceError('not_found', 'No such booking');
      const { booking } = locked;
      if (booking.status !== 'completed') throw new ServiceError('conflict', 'Only completed rides can be rated');
      const asRider = booking.rider_id === me;
      if ((asRider ? booking.rating_by_rider : booking.rating_by_driver) !== null) {
        throw new ServiceError('conflict', 'You already rated this ride');
      }
      const subjectId = asRider ? booking.driver_id : booking.rider_id;
      const now = ctx.nowIso();
      // `for share`: an account deletion of the subject running at the same time either finishes first (and
      // we see it) or waits for us (and then removes the rating and review we write).
      const [subject] = await ctx.tx<{ deleted_at: string | null }[]>`
        select deleted_at from app.users where id = ${subjectId}::uuid for share`;
      if (asRider) {
        await ctx.tx`update app.bookings set rating_by_rider = ${input.stars}::smallint, updated_at = ${now}::timestamptz where id = ${booking.id}::uuid`;
      } else {
        await ctx.tx`update app.bookings set rating_by_driver = ${input.stars}::smallint, updated_at = ${now}::timestamptz where id = ${booking.id}::uuid`;
      }
      // A person who deleted their account is not rated any more (their rating and reviews are gone): the
      // booking only records that this side is done, so the app stops asking.
      if (!subject?.deleted_at) {
        await ctx.tx`
          update app.users
          set rating_sum = rating_sum + ${input.stars}::int, rating_count = rating_count + 1, updated_at = ${now}::timestamptz
          where id = ${subjectId}::uuid`;
        await ctx.tx`
          insert into app.reviews (id, booking_id, author_id, subject_id, stars, comment, created_at)
          values (${newUuid()}::uuid, ${booking.id}::uuid, ${me}::uuid, ${subjectId}::uuid, ${input.stars}::smallint,
                  ${input.comment ?? null}, ${now}::timestamptz)`;
      }
      emitBookingChanged(ctx, booking);
    },
  },

  getLiveTrip: {
    auth: 'user',
    async run(ctx, tripArg) {
      const me = ctx.requireViewer();
      const id = requireUuid(parseInput(schemas.id, tripArg), 'Trip');
      // People on the trip only (driver, riders holding a seat); anyone else gets `not_found`.
      const state = await buildLiveTrip(ctx, me, id);
      if (!state) throw new ServiceError('not_found', 'No such trip');
      return state;
    },
  },
};
