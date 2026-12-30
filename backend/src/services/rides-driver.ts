/**
 * Rides, driver side (docs/BACKEND_PLAN.md §4, behaviour of src/services/mock/rides.ts and trips.ts): the
 * driver's profile and documents, their trips, and answering booking requests along the trip's life
 * (start, pick-up, complete).
 *
 * - Every write that decides on seats or on a booking's state locks the trip first, then the booking
 *   (`lockTrip` / `lockBooking`), so two requests at once can neither oversell seats nor answer a request twice.
 * - Posting and moving trips of one driver are serialised with an advisory lock on the driver, so two requests
 *   at once cannot both pass the "30 minutes apart" check.
 * - A driver's home or work is public only as its 500 m grid cell and an area name; exact points live in
 *   `app.driver_bases_private` and only `getMyDriverProfile` reads them.
 * - Dates and times are Baghdad wall-clock values; "today" and "now" come from `ctx`.
 * - A trip is started inside its start window (`startWindowState`, src/utils/trip-window.ts, the rule the app
 *   shares): its own day, from 2 hours before departure, until 3 hours after the latest leaving time. A trip
 *   whose window closed unstarted is cancelled by the cleanup job (backend/src/core/cleanup.ts).
 */
import { MAX_BOOKING_DAYS_AHEAD, PRIVACY_GRID_M } from '@/config/app';
import { ServiceError } from '@/services/contracts';
import { CITIES } from '@/services/mock/areas';
import { MIN_TRIP_GAP_MIN } from '@/services/mock/trips';
import type { BaseKind, ID, LatLng, LocalDate, LocalTime, VerificationDocKind, VerificationStatus } from '@/services/types';
import { distanceM, isInIraq } from '@/utils/geo';
import { snapToGrid } from '@/utils/privacy';
import { addDays, dayOffset, toInstant, weekdayOf } from '@/utils/time';
import { startWindowState } from '@/utils/trip-window';
import { parseInput, schemas } from '@/utils/validation';

import { appConfig } from '../core/app-config';
import type { RequestContext } from '../core/context';
import { newUuid } from '../core/crypto';
import { isUniqueViolation } from '../core/errors';
import { requireUuid } from '../core/ids';
import { areaNameAt, KNOWN_AREA_RADIUS_M } from '../core/places';
import { RATE_LIMITS, rateLimit } from '../core/rate-limit';
import { claimUpload } from '../core/uploads';
import {
  cancelTripRecord,
  completeTripRecord,
  confirmBooking,
  declineBooking,
  emitMeChanged,
  emitTripChanged,
  lockBooking,
  lockTrip,
  pickUpRecord,
  seatsTaken,
  startTripRecord,
} from '../ops';
import type { RidesHandlers } from '../rpc/registry';
import {
  type BaseRow,
  baseAreaName,
  type BookingRow,
  bookingContextsFromRows,
  bookingView,
  buildMyDriverProfile,
  buildTrips,
  loadBases,
  type TripRow,
  tripViewsFromRows,
} from '../views';
import type { RiderMethods } from './rides-rider';

/** Documents a taxi driver must send (SPEC §5.6); a national id is optional. */
export const REQUIRED_DOCS: readonly VerificationDocKind[] = ['driving_license', 'taxi_permit', 'vehicle_registration'];

const GRID_M = PRIVACY_GRID_M.driverBase;

// --- helpers ----------------------------------------------------------------------------------

function requireBool(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new ServiceError('invalid_input', `Invalid ${field}`, { details: { field } });
  return value;
}

/** One car, one driver: letters and digits only, upper case, Arabic-Indic digits already normalised. */
export function plateKeyOf(plate: string): string {
  return plate.toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
}

const KNOWN_AREAS: readonly LatLng[] = CITIES.flatMap((city) => city.areas.map((a) => a.location));

/** A real neighbourhood is close by: its name (per reader's language) is the public label of a base. */
function hasKnownArea(p: LatLng): boolean {
  return KNOWN_AREAS.some((a) => distanceM(p, a) <= KNOWN_AREA_RADIUS_M);
}

/** A trip I drive: `not_found` for an unknown id, `forbidden` for somebody else's trip. */
async function myTrip(ctx: RequestContext, tripArg: unknown, meId: ID): Promise<TripRow> {
  const id = requireUuid(parseInput(schemas.id, tripArg), 'Trip');
  const [trip] = await ctx.tx<TripRow[]>`select * from app.trips where id = ${id}::uuid`;
  if (!trip) throw new ServiceError('not_found', 'No such trip');
  if (trip.driver_id !== meId) throw new ServiceError('forbidden', 'Only the driver can do this');
  return trip;
}

/** The same trip, locked for this transaction (decisions on its state are made on this copy). */
async function lockedTrip(ctx: RequestContext, trip: TripRow): Promise<TripRow> {
  const locked = await lockTrip(ctx, trip.id);
  if (!locked) throw new ServiceError('not_found', 'No such trip');
  return locked;
}

/** A booking I am the rider or the driver of (others get `not_found`). */
async function myBooking(ctx: RequestContext, bookingArg: unknown, meId: ID): Promise<BookingRow> {
  const id = requireUuid(parseInput(schemas.id, bookingArg), 'Booking');
  const [booking] = await ctx.tx<BookingRow[]>`select * from app.bookings where id = ${id}::uuid`;
  if (!booking || (booking.rider_id !== meId && booking.driver_id !== meId)) throw new ServiceError('not_found', 'No such booking');
  return booking;
}

async function tripViewOf(ctx: RequestContext, meId: ID, tripId: ID) {
  const view = (await buildTrips(ctx, meId, [tripId])).get(tripId);
  if (!view) throw new ServiceError('not_found', 'No such trip');
  return view;
}

/** Posting and moving trips of one driver wait for each other. */
async function lockDriverTrips(ctx: RequestContext, driverId: ID): Promise<void> {
  await ctx.tx`select pg_advisory_xact_lock(hashtextextended(${`driver-trips:${driverId}`}, 0))`;
}

/** The fields `src/utils/trip-window.ts` works with. */
function timesOf(trip: Pick<TripRow, 'date' | 'departure_time' | 'flex_minutes'>) {
  return { date: trip.date, departureTime: trip.departure_time, flexMinutes: trip.flex_minutes };
}

// --- trip rules -------------------------------------------------------------------------------

/** `invalid_input` unless the departure is in the future and inside the booking window (today … +7 days). */
function checkTripTiming(ctx: RequestContext, date: LocalDate, time: LocalTime): void {
  const offset = dayOffset(date, new Date(ctx.now()));
  if (offset < 0 || offset > MAX_BOOKING_DAYS_AHEAD) {
    throw new ServiceError('invalid_input', 'Trips can be posted for the next 7 days', { details: { field: 'date' } });
  }
  if (toInstant(date, time).getTime() <= ctx.now()) {
    throw new ServiceError('invalid_input', 'That time has already passed', { details: { field: 'departureTime' } });
  }
}

/** Another active trip of the driver departs within 30 minutes of this one. */
async function hasOverlap(ctx: RequestContext, driverId: ID, date: LocalDate, time: LocalTime, exceptId?: ID): Promise<boolean> {
  const [row] = await ctx.tx<{ found: boolean }[]>`
    select exists (
      select 1 from app.trips
      where driver_id = ${driverId}::uuid and date = ${date}::date
        and status in ('scheduled', 'in_progress')
        and (${exceptId ?? null}::uuid is null or id <> ${exceptId ?? null}::uuid)
        and abs(extract(epoch from (departure_time - ${time}::time)) / 60) < ${MIN_TRIP_GAP_MIN}::int
    ) as found`;
  return Boolean(row?.found);
}

interface StoredEndpoint {
  label: string;
  lat: number;
  lng: number;
  baseKind: BaseKind | null;
}

/**
 * How a trip endpoint is stored. The driver's home or work is replaced by its grid cell centre and area name;
 * any other start is snapped too (riders see where a trip starts only as an area); other ends stay as typed.
 */
function storeEndpoint(
  ctx: RequestContext,
  bases: readonly BaseRow[],
  input: { label: string; location: LatLng; baseKind?: BaseKind },
  role: 'from' | 'to',
): StoredEndpoint {
  if (input.baseKind) {
    const base = bases.find((b) => b.kind === input.baseKind);
    if (!base) {
      throw new ServiceError('invalid_input', 'No such base in the driver profile', { details: { field: `${role}.baseKind` } });
    }
    const cell = snapToGrid({ latitude: base.approx_lat, longitude: base.approx_lng }, GRID_M);
    return { label: baseAreaName(ctx, base), lat: cell.latitude, lng: cell.longitude, baseKind: base.kind };
  }
  if (!isInIraq(input.location)) {
    throw new ServiceError('invalid_input', 'Trips stay inside Iraq', { details: { field: `${role}.location` } });
  }
  if (role === 'from') {
    // The typed label may be an exact street address (reverse geocoding): riders get the area name.
    const cell = snapToGrid(input.location, GRID_M);
    return { label: areaNameAt(cell, ctx.lang), lat: cell.latitude, lng: cell.longitude, baseKind: null };
  }
  return { label: input.label, lat: input.location.latitude, lng: input.location.longitude, baseKind: null };
}

interface NewTripRow {
  driverId: ID;
  date: LocalDate;
  departureTime: LocalTime;
  flexMinutes: number;
  from: StoredEndpoint;
  to: StoredEndpoint;
  seatsTotal: number;
  note: string | null;
  repeatWeekdays: number[] | null;
  seriesId: ID | null;
}

async function insertTrip(ctx: RequestContext, t: NewTripRow): Promise<TripRow> {
  const now = ctx.nowIso();
  const [row] = await ctx.tx<TripRow[]>`
    insert into app.trips
      (id, driver_id, date, departure_time, flex_minutes, from_label, from_lat, from_lng, from_base_kind,
       to_label, to_lat, to_lng, to_base_kind, seats_total, status, note, repeat_weekdays, series_id,
       created_at, updated_at)
    values (
      ${newUuid()}::uuid, ${t.driverId}::uuid, ${t.date}::date, ${t.departureTime}::time, ${t.flexMinutes}::int,
      ${t.from.label}, ${t.from.lat}::float8, ${t.from.lng}::float8, ${t.from.baseKind},
      ${t.to.label}, ${t.to.lat}::float8, ${t.to.lng}::float8, ${t.to.baseKind},
      ${t.seatsTotal}::int, 'scheduled', ${t.note}, ${t.repeatWeekdays}::smallint[], ${t.seriesId}::uuid,
      ${now}::timestamptz, ${now}::timestamptz)
    returning *`;
  return row;
}

/**
 * The next occurrences of a repeating trip inside the booking window (days after the first trip, on the chosen
 * weekdays, in the future, not within 30 minutes of another trip of the driver).
 */
async function extendSeries(ctx: RequestContext, template: NewTripRow): Promise<TripRow[]> {
  const days = template.repeatWeekdays;
  if (!days?.length || !template.seriesId) return [];
  const created: TripRow[] = [];
  const today = ctx.today();
  for (let i = 0; i <= MAX_BOOKING_DAYS_AHEAD; i += 1) {
    const date = addDays(today, i);
    if (date <= template.date || !days.includes(weekdayOf(date))) continue;
    if (toInstant(date, template.departureTime).getTime() <= ctx.now()) continue;
    if (await hasOverlap(ctx, template.driverId, date, template.departureTime)) continue;
    created.push(await insertTrip(ctx, { ...template, date }));
  }
  return created;
}

// --- handlers ---------------------------------------------------------------------------------

export const driverHandlers: Omit<RidesHandlers, RiderMethods> = {
  getMyDriverProfile: {
    auth: 'user',
    async run(ctx) {
      return buildMyDriverProfile(ctx, ctx.requireViewer());
    },
  },

  upsertDriverProfile: {
    auth: 'user',
    async run(ctx, profileInput) {
      const me = ctx.requireViewer();
      const input = parseInput(schemas.driverProfile, profileInput);
      input.bases.forEach((b, i) => {
        if (!isInIraq(b.exact)) {
          throw new ServiceError('invalid_input', 'Bases are inside Iraq', { details: { field: `bases.${i}.exact` } });
        }
      });
      const plateKey = plateKeyOf(input.vehicle.plate);
      if (plateKey.length < 2) throw new ServiceError('invalid_input', 'Invalid plate', { details: { field: 'vehicle.plate' } });
      const plateConflict = () =>
        new ServiceError('conflict', 'This plate belongs to another driver', { details: { field: 'vehicle.plate' } });
      const [taken] = await ctx.tx`select 1 from app.drivers where plate_key = ${plateKey} and user_id <> ${me}::uuid`;
      if (taken) throw plateConflict();

      const now = ctx.nowIso();
      const v = input.vehicle;
      const [existing] = await ctx.tx<{ plate_key: string; verification: VerificationStatus }[]>`
        select plate_key, verification from app.drivers where user_id = ${me}::uuid for update`;
      try {
        if (existing) {
          // Documents were checked for the old car: another plate needs new documents.
          const carChanged = existing.plate_key !== plateKey && existing.verification !== 'unverified';
          await ctx.tx`
            update app.drivers set
              make = ${v.make}, model = ${v.model}, color = ${v.color}, color_hex = ${v.colorHex ?? null}, year = ${v.year ?? null}::int,
              plate_full = ${v.plate}, plate_key = ${plateKey}, seats = ${v.seats}::int,
              has_air_conditioning = ${v.hasAirConditioning}, bio = ${input.bio ?? null},
              smoking_allowed = ${input.preferences.smokingAllowed}, luggage_ok = ${input.preferences.luggageOk},
              preference_note = ${input.preferences.note ?? null},
              verification = ${carChanged ? 'unverified' : existing.verification},
              rejection_reason = case when ${carChanged}::boolean then null else rejection_reason end,
              updated_at = ${now}::timestamptz
            where user_id = ${me}::uuid`;
          if (carChanged) {
            await ctx.tx`
              update app.verification_docs set status = 'superseded'
              where user_id = ${me}::uuid and status = 'submitted'`;
          }
        } else {
          await ctx.tx`
            insert into app.drivers
              (user_id, make, model, color, color_hex, year, plate_full, plate_key, seats, has_air_conditioning,
               verification, bio, smoking_allowed, luggage_ok, preference_note, created_at, updated_at)
            values (${me}::uuid, ${v.make}, ${v.model}, ${v.color}, ${v.colorHex ?? null}, ${v.year ?? null}::int,
                    ${v.plate}, ${plateKey}, ${v.seats}::int, ${v.hasAirConditioning}, 'unverified', ${input.bio ?? null},
                    ${input.preferences.smokingAllowed}, ${input.preferences.luggageOk}, ${input.preferences.note ?? null},
                    ${now}::timestamptz, ${now}::timestamptz)`;
        }
      } catch (e) {
        if (isUniqueViolation(e, 'drivers_plate_key_key')) throw plateConflict();
        throw e;
      }

      // Bases: the public row holds the 500 m cell centre and an area name only; the exact point is private.
      for (const b of input.bases) {
        const approx = snapToGrid(b.exact, GRID_M);
        // A known neighbourhood names the base in each reader's language; the typed name is only used where
        // none is known, so a street address typed as "area" never becomes public.
        const areaName = hasKnownArea(b.exact) ? null : (b.areaName ?? null);
        const [base] = await ctx.tx<{ id: ID }[]>`
          insert into app.driver_bases (id, user_id, kind, area_name, approx_lat, approx_lng)
          values (${newUuid()}::uuid, ${me}::uuid, ${b.kind}, ${areaName}, ${approx.latitude}::float8, ${approx.longitude}::float8)
          on conflict (user_id, kind) do update
            set area_name = excluded.area_name, approx_lat = excluded.approx_lat, approx_lng = excluded.approx_lng
          returning id`;
        await ctx.tx`
          insert into app.driver_bases_private (base_id, exact_lat, exact_lng)
          values (${base.id}::uuid, ${b.exact.latitude}::float8, ${b.exact.longitude}::float8)
          on conflict (base_id) do update set exact_lat = excluded.exact_lat, exact_lng = excluded.exact_lng`;
      }
      await ctx.tx`
        delete from app.driver_bases
        where user_id = ${me}::uuid and kind <> all(${input.bases.map((b) => b.kind)}::text[])`;

      emitMeChanged(ctx, me);
      const mine = await buildMyDriverProfile(ctx, me);
      if (!mine) throw new ServiceError('not_found', 'No driver profile');
      return mine;
    },
  },

  submitVerification: {
    auth: 'user',
    async run(ctx, docsArg) {
      const me = ctx.requireViewer();
      const [driver] = await ctx.tx<{ verification: VerificationStatus }[]>`
        select verification from app.drivers where user_id = ${me}::uuid for update`;
      if (!driver) throw new ServiceError('conflict', 'Set up your driver profile first');
      const input = parseInput(schemas.verificationDocs, docsArg);
      const kinds = new Set(input.map((d) => d.kind));
      const missing = REQUIRED_DOCS.filter((k) => !kinds.has(k));
      if (missing.length) {
        throw new ServiceError('invalid_input', 'Some documents are missing', { details: { field: 'docs', missing } });
      }
      if (driver.verification === 'verified') return 'verified';

      // One document per kind (the last one sent); each upload is claimed once and belongs to this user.
      const latest = new Map(input.map((d) => [d.kind, d.uri] as const));
      const now = ctx.nowIso();
      for (const [kind, uri] of latest) {
        const upload = await claimUpload(ctx, uri);
        const [file] = await ctx.tx<{ content_type: string; size_bytes: number }[]>`
          select content_type, size_bytes from app.uploads where id = ${upload.id}::uuid`;
        await ctx.tx`
          update app.verification_docs set status = 'superseded'
          where user_id = ${me}::uuid and kind = ${kind} and status = 'submitted'`;
        await ctx.tx`
          insert into app.verification_docs (id, user_id, kind, storage_path, content_type, size_bytes, status, created_at)
          values (${newUuid()}::uuid, ${me}::uuid, ${kind}, ${upload.path}, ${file.content_type}, ${file.size_bytes}::int,
                  'submitted', ${now}::timestamptz)`;
      }
      // Never auto-verified: staff check the documents (admin panel).
      await ctx.tx`
        update app.drivers set verification = 'pending', rejection_reason = null, updated_at = ${now}::timestamptz
        where user_id = ${me}::uuid`;
      emitMeChanged(ctx, me);
      return 'pending';
    },
  },

  listMyTrips: {
    auth: 'user',
    async run(ctx) {
      const me = ctx.requireViewer();
      const today = ctx.today();
      // Yesterday's trips are looked at too: one that leaves late (23:50 + flexibility) can be started after
      // midnight, so it stays in the list while its start window is open.
      const rows = await ctx.tx<TripRow[]>`
        select * from app.trips
        where driver_id = ${me}::uuid and (date >= ${addDays(today, -1)}::date or status = 'in_progress')
        order by date, departure_time, id`;
      const trips = rows.filter(
        (t) => t.date >= today || t.status === 'in_progress' || (t.status === 'scheduled' && startWindowState(timesOf(t), ctx.now()) === 'open'),
      );
      const views = await tripViewsFromRows(ctx, me, trips);
      return trips.map((t) => views.get(t.id)).filter((v) => v !== undefined);
    },
  },

  postTrip: {
    auth: 'user',
    idempotent: true,
    async run(ctx, tripInput) {
      const me = ctx.requireViewer();
      const [driver] = await ctx.tx<{ verification: VerificationStatus; seats: number }[]>`
        select verification, seats from app.drivers where user_id = ${me}::uuid`;
      if (!driver) throw new ServiceError('forbidden', 'Set up your driver profile first');
      if (driver.verification === 'rejected') throw new ServiceError('forbidden', 'Driver documents were rejected');
      if (driver.verification !== 'verified' && !(await appConfig(ctx, 'unverified_drivers_can_post'))) {
        throw new ServiceError('forbidden', 'Only verified drivers can post trips');
      }
      const input = parseInput(schemas.newTrip, tripInput);
      checkTripTiming(ctx, input.date, input.departureTime);
      if (input.seatsTotal > driver.seats) {
        throw new ServiceError('invalid_input', 'More seats than the car has', { details: { field: 'seatsTotal' } });
      }
      await lockDriverTrips(ctx, me);
      if (await hasOverlap(ctx, me, input.date, input.departureTime)) {
        throw new ServiceError('conflict', 'You already have a trip at about this time');
      }
      const bases = (await loadBases(ctx, [me])).get(me) ?? [];
      const from = storeEndpoint(ctx, bases, input.from, 'from');
      const to = storeEndpoint(ctx, bases, input.to, 'to');
      await rateLimit(ctx, `trip:${me}`, RATE_LIMITS.tripPosts, 'Too many trips posted');

      const repeat = input.repeatWeekdays?.length ? input.repeatWeekdays : null;
      const template: NewTripRow = {
        driverId: me,
        date: input.date,
        departureTime: input.departureTime,
        flexMinutes: input.flexMinutes,
        from,
        to,
        seatsTotal: input.seatsTotal,
        note: input.note ?? null,
        repeatWeekdays: repeat,
        seriesId: repeat ? newUuid() : null,
      };
      const trip = await insertTrip(ctx, template);
      const more = await extendSeries(ctx, template);
      for (const t of [trip, ...more]) await emitTripChanged(ctx, t.id);
      return tripViewOf(ctx, me, trip.id);
    },
  },

  updateTrip: {
    auth: 'user',
    async run(ctx, tripArg, patchInput) {
      const me = ctx.requireViewer();
      const found = await myTrip(ctx, tripArg, me);
      const [driver] = await ctx.tx<{ seats: number }[]>`select seats from app.drivers where user_id = ${me}::uuid`;
      if (!driver) throw new ServiceError('forbidden', 'Set up your driver profile first');
      const patch = parseInput(schemas.tripPatch, patchInput);
      const raw = (typeof patchInput === 'object' && patchInput !== null ? patchInput : {}) as Record<string, unknown>;
      await lockDriverTrips(ctx, me);
      const trip = await lockedTrip(ctx, found);
      if (trip.status !== 'scheduled') throw new ServiceError('conflict', 'Only scheduled trips can be changed');

      const date = patch.date ?? trip.date;
      const time = patch.departureTime ?? trip.departure_time.slice(0, 5);
      if (patch.date !== undefined || patch.departureTime !== undefined) {
        checkTripTiming(ctx, date, time);
        if (await hasOverlap(ctx, me, date, time, trip.id)) {
          throw new ServiceError('conflict', 'You already have a trip at about this time');
        }
      }
      let seatsTotal = trip.seats_total;
      if (patch.seatsTotal !== undefined) {
        if (patch.seatsTotal > driver.seats) {
          throw new ServiceError('invalid_input', 'More seats than the car has', { details: { field: 'seatsTotal' } });
        }
        const taken = await seatsTaken(ctx, trip.id);
        if (patch.seatsTotal < taken) {
          throw new ServiceError('seats_unavailable', 'Riders already hold more seats', { details: { seatsTaken: taken } });
        }
        seatsTotal = patch.seatsTotal;
      }
      const bases = patch.from || patch.to ? ((await loadBases(ctx, [me])).get(me) ?? []) : [];
      const from = patch.from ? storeEndpoint(ctx, bases, patch.from, 'from') : null;
      const to = patch.to ? storeEndpoint(ctx, bases, patch.to, 'to') : null;
      const noteGiven = Object.hasOwn(raw, 'note');
      const repeatGiven = Object.hasOwn(raw, 'repeatWeekdays');
      const repeat = patch.repeatWeekdays?.length ? patch.repeatWeekdays : null;

      await ctx.tx`
        update app.trips set
          date = ${date}::date, departure_time = ${time}::time, seats_total = ${seatsTotal}::int,
          flex_minutes = ${patch.flexMinutes ?? trip.flex_minutes}::int,
          from_label = ${from?.label ?? trip.from_label}, from_lat = ${from?.lat ?? trip.from_lat}::float8,
          from_lng = ${from?.lng ?? trip.from_lng}::float8, from_base_kind = ${from ? from.baseKind : trip.from_base_kind},
          to_label = ${to?.label ?? trip.to_label}, to_lat = ${to?.lat ?? trip.to_lat}::float8,
          to_lng = ${to?.lng ?? trip.to_lng}::float8, to_base_kind = ${to ? to.baseKind : trip.to_base_kind},
          note = ${noteGiven ? (patch.note ?? null) : trip.note},
          repeat_weekdays = ${repeatGiven ? repeat : trip.repeat_weekdays}::smallint[],
          updated_at = ${ctx.nowIso()}::timestamptz
        where id = ${trip.id}::uuid`;
      await emitTripChanged(ctx, trip.id);
      return tripViewOf(ctx, me, trip.id);
    },
  },

  cancelTrip: {
    auth: 'user',
    async run(ctx, tripArg, reasonArg) {
      const me = ctx.requireViewer();
      const found = await myTrip(ctx, tripArg, me);
      const why = parseInput(schemas.reason, reasonArg);
      const trip = await lockedTrip(ctx, found);
      if (trip.status === 'cancelled') return tripViewOf(ctx, me, trip.id);
      if (trip.status !== 'scheduled') throw new ServiceError('conflict', 'This trip can no longer be cancelled');
      await cancelTripRecord(ctx, trip.id, why);
      return tripViewOf(ctx, me, trip.id);
    },
  },

  listTripBookings: {
    auth: 'user',
    async run(ctx, tripArg) {
      const me = ctx.requireViewer();
      const trip = await myTrip(ctx, tripArg, me);
      const bookings = await ctx.tx<BookingRow[]>`
        select * from app.bookings where trip_id = ${trip.id}::uuid order by created_at, id`;
      const contexts = await bookingContextsFromRows(ctx, me, bookings);
      return bookings.map((b) => contexts.get(b.id)).filter((c) => c !== undefined);
    },
  },

  respondToBooking: {
    auth: 'user',
    async run(ctx, bookingArg, acceptArg, reasonArg) {
      const me = ctx.requireViewer();
      const found = await myBooking(ctx, bookingArg, me);
      if (found.driver_id !== me) throw new ServiceError('forbidden', 'Only the driver can answer a request');
      const yes = requireBool(acceptArg, 'accept');
      const why = parseInput(schemas.reason, reasonArg);
      // Trip, then booking: two answers at once (a double tap, or two requests for the last seat) take turns.
      const locked = await lockBooking(ctx, found.id);
      if (!locked) throw new ServiceError('not_found', 'No such booking');
      const { booking } = locked;
      if (booking.status !== 'requested') {
        // Answering twice (double tap) returns the same result.
        if ((yes && booking.status === 'confirmed') || (!yes && booking.status === 'declined')) {
          return bookingView(ctx, booking, me);
        }
        throw new ServiceError('conflict', 'This request was already answered');
      }
      const answered = yes ? await confirmBooking(ctx, booking.id) : await declineBooking(ctx, booking.id, why);
      return bookingView(ctx, answered, me);
    },
  },

  startTrip: {
    auth: 'user',
    async run(ctx, tripArg) {
      const me = ctx.requireViewer();
      const found = await myTrip(ctx, tripArg, me);
      const trip = await lockedTrip(ctx, found);
      if (trip.status === 'in_progress') return tripViewOf(ctx, me, trip.id);
      if (trip.status !== 'scheduled') throw new ServiceError('conflict', 'This trip cannot be started');
      // Inside the shared start window; the reason tells the app whether to wait or to cancel.
      const window = startWindowState(timesOf(trip), ctx.now());
      if (window !== 'open') {
        throw new ServiceError('conflict', 'This trip cannot be started now', { details: { reason: window } });
      }
      await startTripRecord(ctx, trip.id);
      return tripViewOf(ctx, me, trip.id);
    },
  },

  markPickedUp: {
    auth: 'user',
    async run(ctx, bookingArg) {
      const me = ctx.requireViewer();
      const found = await myBooking(ctx, bookingArg, me);
      if (found.driver_id !== me) throw new ServiceError('forbidden', 'Only the driver can do this');
      // Checks the booking is confirmed and the trip started (conflict), under the locks; picking up twice is fine.
      const booking = await pickUpRecord(ctx, found.id);
      return bookingView(ctx, booking, me);
    },
  },

  completeTrip: {
    auth: 'user',
    async run(ctx, tripArg) {
      const me = ctx.requireViewer();
      const found = await myTrip(ctx, tripArg, me);
      const trip = await lockedTrip(ctx, found);
      if (trip.status === 'completed') return tripViewOf(ctx, me, trip.id);
      if (trip.status !== 'in_progress') throw new ServiceError('conflict', 'Start the trip first');
      await completeTripRecord(ctx, trip.id);
      return tripViewOf(ctx, me, trip.id);
    },
  },
};
