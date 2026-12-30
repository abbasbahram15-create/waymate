/**
 * Rides for the demo backend: drivers near me, trips, bookings and the driver side. Enforces what the
 * real server will: seats never oversold, one active request per rider and trip, exact pickups only
 * for the accepted driver, full plates only for confirmed riders, exact bases only for their owner.
 */
import { PRIVACY_GRID_M } from '@/config/app';
import { distanceM, isInIraq } from '@/utils/geo';
import { newId } from '@/utils/id';
import { roundDistance, snapToGrid } from '@/utils/privacy';
import { parseInput, schemas } from '@/utils/validation';
import { timeOfDayOf } from '@/utils/time';

import { type MyDriverProfile, type RidesService, ServiceError } from '../contracts';
import type { BaseKind, DriverSummary, ID, LivePhase, LiveTripState, VerificationDocKind } from '../types';
import type { MockContext } from './context';
import type { BaseRecord, BookingRecord, DriverRecord, ReviewRecord, TripRecord } from './db';
import {
  bookingThread,
  cancelBookingRecord,
  cancelTripRecord,
  completeTripRecord,
  confirmBooking,
  declineBooking,
  emitBooking,
  emitMe,
  emitTrip,
  pickUpRecord,
  postSystem,
  startTripRecord,
} from './ops';
import { areaNameAt, knownAreaNameAt } from './places';
import {
  byDeparture,
  checkTripTiming,
  extendSeries,
  hasOverlap,
  isBookable,
  storeEndpoint,
  tripDayOffset,
  upcomingTripsOf,
} from './trips';
import {
  bookingContext,
  bookingsOfTrip,
  bookingView,
  driverView,
  isOnTrip,
  privateBase,
  reviewView,
  seatsLeft,
  seatsTaken,
  tripView,
} from './views';

/** Documents a taxi driver must send (SPEC §5.6); a national id is optional. */
export const REQUIRED_DOCS: readonly VerificationDocKind[] = ['driving_license', 'taxi_permit', 'vehicle_registration'];

const isActive = (b: BookingRecord) => b.status === 'requested' || b.status === 'confirmed';
const newestFirst = (a: { createdAt: string }, b: { createdAt: string }) => Date.parse(b.createdAt) - Date.parse(a.createdAt);
const oldestFirst = (a: { createdAt: string }, b: { createdAt: string }) => Date.parse(a.createdAt) - Date.parse(b.createdAt);
const notNull = <T>(value: T | null): value is T => value !== null;

/** `ownerId` blocked `viewerId`: their things are hidden from the viewer. */
function hiddenFrom(ctx: MockContext, viewerId: ID | null, ownerId: ID): boolean {
  return Boolean(viewerId && ctx.user(ownerId)?.blocked.includes(viewerId));
}

function requireBool(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new ServiceError('invalid_input', `Invalid ${field}`, { details: { field } });
  return value;
}

/** A booking I am the rider or the driver of (others get `not_found`). */
function myBooking(ctx: MockContext, bookingId: unknown, meId: ID): BookingRecord {
  const id = parseInput(schemas.id, bookingId);
  const b = ctx.db.bookings[id];
  if (!b || (b.riderId !== meId && b.driverId !== meId)) throw new ServiceError('not_found', 'No such booking');
  return b;
}

/** A trip I drive. */
function myTrip(ctx: MockContext, tripId: unknown, meId: ID): TripRecord {
  const id = parseInput(schemas.id, tripId);
  const trip = ctx.db.trips[id];
  if (!trip) throw new ServiceError('not_found', 'No such trip');
  if (trip.driverId !== meId) throw new ServiceError('forbidden', 'Only the driver can do this');
  return trip;
}

function myDriverProfile(ctx: MockContext, driver: DriverRecord): MyDriverProfile {
  const profile = driverView(ctx, driver, { showPlate: true });
  if (!profile) throw new ServiceError('not_found', 'No driver profile');
  return {
    profile,
    privateBases: driver.bases.map((b) => privateBase(ctx, b)),
    plate: driver.vehicle.plate,
  };
}

const plateKey = (plate: string) => plate.replace(/\s+/g, '').toLowerCase();

export function createRidesService(ctx: MockContext): RidesService {
  return {
    // --- rider side -----------------------------------------------------------------------------

    listNearbyDrivers: (query) =>
      ctx.call('rides.listNearbyDrivers', () => {
        const q = parseInput(schemas.nearbyDriversQuery, query);
        const viewerId = ctx.userId;
        const viewer = ctx.user(viewerId);
        const minSeats = q.minSeats ?? 1;
        const results: DriverSummary[] = [];
        for (const driver of Object.values(ctx.db.drivers)) {
          if (driver.userId === viewerId || hiddenFrom(ctx, viewerId, driver.userId)) continue;
          if (viewer?.blocked.includes(driver.userId)) continue;
          if (driver.verification === 'rejected') continue;
          if (q.verifiedOnly && driver.verification !== 'verified') continue;
          // Distance to the public (grid-snapped) centre of the nearest base, never the exact point.
          let nearest: { d: number; kind: BaseKind } | null = null;
          for (const base of driver.bases) {
            const d = distanceM(q.center, snapToGrid(base.exact, PRIVACY_GRID_M.driverBase));
            if (!nearest || d < nearest.d) nearest = { d, kind: base.kind };
          }
          if (!nearest || nearest.d > q.radiusM) continue;
          const trips = upcomingTripsOf(ctx, driver.userId).filter(
            (t) =>
              (!q.date || t.date === q.date) &&
              (!q.timeOfDay || q.timeOfDay === 'any' || timeOfDayOf(t.departureTime) === q.timeOfDay) &&
              seatsLeft(ctx, t) >= minSeats,
          );
          if (trips.length === 0) continue;
          const profile = driverView(ctx, driver, { showPlate: false });
          if (!profile) continue;
          results.push({
            driver: profile,
            distanceM: roundDistance(nearest.d),
            nearestBase: nearest.kind,
            nextTrips: trips.slice(0, 3).map((t) => tripView(ctx, t, viewerId)),
          });
        }
        return results.sort(
          (a, b) => a.distanceM - b.distanceM || (b.driver.profile.rating ?? 0) - (a.driver.profile.rating ?? 0),
        );
      }),

    getDriver: (driverId) =>
      ctx.call('rides.getDriver', () => {
        const id = parseInput(schemas.id, driverId);
        const driver = ctx.db.drivers[id];
        const view = driver && !hiddenFrom(ctx, ctx.userId, id) ? driverView(ctx, driver, { showPlate: ctx.userId === id }) : null;
        if (!view) throw new ServiceError('not_found', 'No such driver');
        return view;
      }),

    listDriverTrips: (driverId, fromDate) =>
      ctx.call('rides.listDriverTrips', () => {
        const id = parseInput(schemas.id, driverId);
        const from = fromDate === undefined ? ctx.today() : parseInput(schemas.localDate, fromDate);
        if (!ctx.db.drivers[id] || hiddenFrom(ctx, ctx.userId, id)) throw new ServiceError('not_found', 'No such driver');
        return Object.values(ctx.db.trips)
          .filter(
            (t) =>
              t.driverId === id &&
              t.date >= from &&
              (t.status === 'in_progress' || (t.status === 'scheduled' && isBookable(ctx, t))),
          )
          .sort(byDeparture)
          .map((t) => tripView(ctx, t, ctx.userId));
      }),

    listDriverReviews: (driverId) =>
      ctx.call('rides.listDriverReviews', () => {
        const id = parseInput(schemas.id, driverId);
        if (!ctx.user(id) || hiddenFrom(ctx, ctx.userId, id)) throw new ServiceError('not_found', 'No such driver');
        return Object.values(ctx.db.reviews)
          .filter((r) => r.subjectId === id && r.authorId !== id)
          .sort(newestFirst)
          .slice(0, 50)
          .map((r) => reviewView(ctx, r))
          .filter(notNull);
      }),

    getTrip: (tripId) =>
      ctx.call('rides.getTrip', () => {
        const id = parseInput(schemas.id, tripId);
        const trip = ctx.db.trips[id];
        if (!trip || hiddenFrom(ctx, ctx.userId, trip.driverId)) throw new ServiceError('not_found', 'No such trip');
        return tripView(ctx, trip, ctx.userId);
      }),

    requestBooking: (input) =>
      ctx.call('rides.requestBooking', () => {
        const me = ctx.requireUser();
        const data = parseInput(schemas.bookingRequest, input);
        const trip = ctx.db.trips[data.tripId];
        if (!trip || hiddenFrom(ctx, me.id, trip.driverId)) throw new ServiceError('not_found', 'No such trip');
        if (trip.driverId === me.id) throw new ServiceError('forbidden', 'You cannot book your own trip');
        if (me.blocked.includes(trip.driverId)) throw new ServiceError('blocked', 'You blocked this driver');
        if (!isBookable(ctx, trip)) throw new ServiceError('conflict', 'This trip is no longer open for booking');
        if (!isInIraq(data.pickup.location)) {
          throw new ServiceError('invalid_input', 'Pickups are inside Iraq', { details: { field: 'pickup.location' } });
        }
        // Double taps and repeated requests: one active request per rider and trip.
        const existing = bookingsOfTrip(ctx, trip.id).find((b) => b.riderId === me.id && isActive(b));
        if (existing) {
          throw new ServiceError('conflict', 'You already asked for a seat on this trip', { details: { bookingId: existing.id } });
        }
        const left = seatsLeft(ctx, trip);
        if (data.seats > left) {
          throw new ServiceError('seats_unavailable', 'Not enough free seats', { details: { seatsLeft: left } });
        }
        const now = ctx.nowIso();
        const booking: BookingRecord = {
          id: newId('bk'),
          tripId: trip.id,
          driverId: trip.driverId,
          riderId: me.id,
          seats: data.seats,
          pickup: { label: data.pickup.label, location: { ...data.pickup.location } },
          dropoff: data.dropoff
            ? { label: data.dropoff.label, location: data.dropoff.location && { ...data.dropoff.location } }
            : undefined,
          note: data.note,
          status: 'requested',
          createdAt: now,
          updatedAt: now,
        };
        ctx.db.bookings[booking.id] = booking;
        const thread = bookingThread(ctx, booking);
        postSystem(ctx, thread.id, 'system.bookingRequested', { seats: booking.seats }, { name: me.id });
        emitBooking(ctx, booking);
        ctx.touchContent();
        ctx.hooks.bookingRequested(booking.id);
        return bookingView(ctx, booking, me.id);
      }),

    cancelBooking: (bookingId, reason) =>
      ctx.call('rides.cancelBooking', () => {
        const me = ctx.requireUser();
        const b = myBooking(ctx, bookingId, me.id);
        const why = parseInput(schemas.reason, reason);
        if (b.status === 'cancelled') return bookingView(ctx, b, me.id);
        if (!isActive(b) || b.pickedUpAt) throw new ServiceError('conflict', 'This booking can no longer be cancelled');
        cancelBookingRecord(ctx, b, b.riderId === me.id ? 'rider' : 'driver', why);
        ctx.touchContent();
        return bookingView(ctx, b, me.id);
      }),

    listMyBookings: () =>
      ctx.call('rides.listMyBookings', () => {
        const me = ctx.requireUser();
        return Object.values(ctx.db.bookings)
          .filter((b) => b.riderId === me.id)
          .sort(newestFirst)
          .map((b) => bookingContext(ctx, b, me.id))
          .filter(notNull);
      }),

    getBooking: (bookingId) =>
      ctx.call('rides.getBooking', () => {
        const me = ctx.requireUser();
        const view = bookingContext(ctx, myBooking(ctx, bookingId, me.id), me.id);
        if (!view) throw new ServiceError('not_found', 'No such booking');
        return view;
      }),

    rateBooking: (bookingId, stars, comment) =>
      ctx.call('rides.rateBooking', () => {
        const me = ctx.requireUser();
        const b = myBooking(ctx, bookingId, me.id);
        const input = parseInput(schemas.rating, { stars, comment });
        if (b.status !== 'completed') throw new ServiceError('conflict', 'Only completed rides can be rated');
        const asRider = b.riderId === me.id;
        if ((asRider ? b.ratingByRider : b.ratingByDriver) !== undefined) {
          throw new ServiceError('conflict', 'You already rated this ride');
        }
        const subjectId = asRider ? b.driverId : b.riderId;
        if (asRider) b.ratingByRider = input.stars;
        else b.ratingByDriver = input.stars;
        b.updatedAt = ctx.nowIso();
        const subject = ctx.user(subjectId);
        if (subject) {
          subject.ratingSum += input.stars;
          subject.ratingCount += 1;
        }
        const review: ReviewRecord = {
          id: newId('rv'),
          bookingId: b.id,
          authorId: me.id,
          subjectId,
          stars: input.stars,
          comment: input.comment,
          createdAt: b.updatedAt,
        };
        ctx.db.reviews[review.id] = review;
        emitBooking(ctx, b);
        ctx.touchContent();
      }),

    // --- driver side ----------------------------------------------------------------------------

    getMyDriverProfile: () =>
      ctx.call('rides.getMyDriverProfile', () => {
        const me = ctx.requireUser();
        const driver = ctx.db.drivers[me.id];
        return driver ? myDriverProfile(ctx, driver) : null;
      }),

    upsertDriverProfile: (profileInput) =>
      ctx.call('rides.upsertDriverProfile', () => {
        const me = ctx.requireUser();
        const input = parseInput(schemas.driverProfile, profileInput);
        input.bases.forEach((b, i) => {
          if (!isInIraq(b.exact)) {
            throw new ServiceError('invalid_input', 'Bases are inside Iraq', { details: { field: `bases.${i}.exact` } });
          }
        });
        const plate = input.vehicle.plate;
        const taken = Object.values(ctx.db.drivers).some(
          (d) => d.userId !== me.id && plateKey(d.vehicle.plate) === plateKey(plate),
        );
        if (taken) throw new ServiceError('conflict', 'This plate belongs to another driver', { details: { field: 'vehicle.plate' } });
        const bases: BaseRecord[] = input.bases.map((b) => ({
          kind: b.kind,
          exact: { latitude: b.exact.latitude, longitude: b.exact.longitude },
          // Public label: a known neighbourhood when there is one, so a typed street address never leaks.
          areaName: knownAreaNameAt(b.exact) ?? b.areaName ?? areaNameAt(ctx, b.exact),
        }));
        const vehicle: DriverRecord['vehicle'] = {
          make: input.vehicle.make,
          model: input.vehicle.model,
          color: input.vehicle.color,
          colorHex: input.vehicle.colorHex,
          year: input.vehicle.year,
          plate,
          seats: input.vehicle.seats,
          hasAirConditioning: input.vehicle.hasAirConditioning,
        };
        const preferences = {
          smokingAllowed: input.preferences.smokingAllowed,
          luggageOk: input.preferences.luggageOk,
          note: input.preferences.note,
        };
        const existing = ctx.db.drivers[me.id];
        let record: DriverRecord;
        if (existing) {
          // Documents were checked for the old car: another plate needs new documents.
          const verification =
            plateKey(existing.vehicle.plate) !== plateKey(plate) && existing.verification !== 'unverified'
              ? 'unverified'
              : existing.verification;
          record = { ...existing, vehicle, bases, bio: input.bio, preferences, verification };
        } else {
          record = {
            userId: me.id,
            vehicle,
            bases,
            verification: 'unverified',
            bio: input.bio,
            completedTrips: 0,
            reliability: 1,
            preferences,
            createdAt: ctx.nowIso(),
          };
        }
        ctx.db.drivers[me.id] = record;
        emitMe(ctx, me.id);
        ctx.touchContent();
        return myDriverProfile(ctx, record);
      }),

    submitVerification: (docs) =>
      ctx.call('rides.submitVerification', () => {
        const me = ctx.requireUser();
        const driver = ctx.db.drivers[me.id];
        if (!driver) throw new ServiceError('conflict', 'Set up your driver profile first');
        const input = parseInput(schemas.verificationDocs, docs);
        const kinds = new Set(input.map((d) => d.kind));
        const missing = REQUIRED_DOCS.filter((k) => !kinds.has(k));
        if (missing.length) {
          throw new ServiceError('invalid_input', 'Some documents are missing', { details: { field: 'docs', missing } });
        }
        if (driver.verification === 'verified') return 'verified';
        // The demo keeps no document images: the check is simulated (verified after a few seconds).
        driver.verification = 'pending';
        ctx.touchContent();
        emitMe(ctx, me.id);
        ctx.hooks.verificationSubmitted(me.id);
        return 'pending';
      }),

    listMyTrips: () =>
      ctx.call('rides.listMyTrips', () => {
        const me = ctx.requireUser();
        const today = ctx.today();
        return Object.values(ctx.db.trips)
          .filter((t) => t.driverId === me.id && (t.date >= today || t.status === 'in_progress'))
          .sort(byDeparture)
          .map((t) => tripView(ctx, t, me.id));
      }),

    postTrip: (tripInput) =>
      ctx.call('rides.postTrip', () => {
        const me = ctx.requireUser();
        const driver = ctx.db.drivers[me.id];
        if (!driver) throw new ServiceError('forbidden', 'Set up your driver profile first');
        if (driver.verification === 'rejected') throw new ServiceError('forbidden', 'Driver documents were rejected');
        const input = parseInput(schemas.newTrip, tripInput);
        checkTripTiming(ctx, input.date, input.departureTime);
        if (input.seatsTotal > driver.vehicle.seats) {
          throw new ServiceError('invalid_input', 'More seats than the car has', { details: { field: 'seatsTotal' } });
        }
        if (hasOverlap(ctx, me.id, input.date, input.departureTime)) {
          throw new ServiceError('conflict', 'You already have a trip at about this time');
        }
        const repeat = input.repeatWeekdays?.length ? input.repeatWeekdays : undefined;
        const trip: TripRecord = {
          id: newId('trip'),
          driverId: me.id,
          date: input.date,
          departureTime: input.departureTime,
          flexMinutes: input.flexMinutes,
          from: storeEndpoint(ctx, driver, input.from, 'from'),
          to: storeEndpoint(ctx, driver, input.to, 'to'),
          seatsTotal: input.seatsTotal,
          status: 'scheduled',
          note: input.note,
          repeatWeekdays: repeat,
          seriesId: repeat ? newId('series') : undefined,
          createdAt: ctx.nowIso(),
        };
        ctx.db.trips[trip.id] = trip;
        emitTrip(ctx, trip);
        for (const next of extendSeries(ctx, trip, () => newId('trip'))) emitTrip(ctx, next);
        ctx.touchContent();
        ctx.hooks.tripPosted(trip.id);
        return tripView(ctx, trip, me.id);
      }),

    updateTrip: (tripId, patchInput) =>
      ctx.call('rides.updateTrip', () => {
        const me = ctx.requireUser();
        const trip = myTrip(ctx, tripId, me.id);
        const driver = ctx.db.drivers[me.id];
        if (!driver) throw new ServiceError('forbidden', 'Set up your driver profile first');
        const patch = parseInput(schemas.tripPatch, patchInput);
        if (trip.status !== 'scheduled') throw new ServiceError('conflict', 'Only scheduled trips can be changed');
        const date = patch.date ?? trip.date;
        const time = patch.departureTime ?? trip.departureTime;
        if (patch.date !== undefined || patch.departureTime !== undefined) {
          checkTripTiming(ctx, date, time);
          if (hasOverlap(ctx, me.id, date, time, trip.id)) {
            throw new ServiceError('conflict', 'You already have a trip at about this time');
          }
        }
        if (patch.seatsTotal !== undefined) {
          if (patch.seatsTotal > driver.vehicle.seats) {
            throw new ServiceError('invalid_input', 'More seats than the car has', { details: { field: 'seatsTotal' } });
          }
          const taken = seatsTaken(ctx, trip.id);
          if (patch.seatsTotal < taken) {
            throw new ServiceError('seats_unavailable', 'Riders already hold more seats', { details: { seatsTaken: taken } });
          }
          trip.seatsTotal = patch.seatsTotal;
        }
        trip.date = date;
        trip.departureTime = time;
        if (patch.flexMinutes !== undefined) trip.flexMinutes = patch.flexMinutes;
        if (patch.from) trip.from = storeEndpoint(ctx, driver, patch.from, 'from');
        if (patch.to) trip.to = storeEndpoint(ctx, driver, patch.to, 'to');
        const raw = (typeof patchInput === 'object' && patchInput !== null ? patchInput : {}) as Record<string, unknown>;
        if ('note' in raw) trip.note = patch.note;
        if ('repeatWeekdays' in raw) trip.repeatWeekdays = patch.repeatWeekdays?.length ? patch.repeatWeekdays : undefined;
        ctx.touchContent();
        emitTrip(ctx, trip);
        return tripView(ctx, trip, me.id);
      }),

    cancelTrip: (tripId, reason) =>
      ctx.call('rides.cancelTrip', () => {
        const me = ctx.requireUser();
        const trip = myTrip(ctx, tripId, me.id);
        const why = parseInput(schemas.reason, reason);
        if (trip.status === 'cancelled') return tripView(ctx, trip, me.id);
        if (trip.status !== 'scheduled') throw new ServiceError('conflict', 'This trip can no longer be cancelled');
        cancelTripRecord(ctx, trip, why);
        ctx.touchContent();
        return tripView(ctx, trip, me.id);
      }),

    listTripBookings: (tripId) =>
      ctx.call('rides.listTripBookings', () => {
        const me = ctx.requireUser();
        const trip = myTrip(ctx, tripId, me.id);
        return bookingsOfTrip(ctx, trip.id)
          .sort(oldestFirst)
          .map((b) => bookingContext(ctx, b, me.id))
          .filter(notNull);
      }),

    respondToBooking: (bookingId, accept, reason) =>
      ctx.call('rides.respondToBooking', () => {
        const me = ctx.requireUser();
        const b = myBooking(ctx, bookingId, me.id);
        if (b.driverId !== me.id) throw new ServiceError('forbidden', 'Only the driver can answer a request');
        const yes = requireBool(accept, 'accept');
        const why = parseInput(schemas.reason, reason);
        if (b.status !== 'requested') {
          // Answering twice (double tap) returns the same result.
          if ((yes && b.status === 'confirmed') || (!yes && b.status === 'declined')) return bookingView(ctx, b, me.id);
          throw new ServiceError('conflict', 'This request was already answered');
        }
        if (yes) {
          const trip = ctx.db.trips[b.tripId];
          if (!trip || trip.status !== 'scheduled') throw new ServiceError('conflict', 'This trip is not open any more');
          const left = seatsLeft(ctx, trip);
          if (b.seats > left) throw new ServiceError('seats_unavailable', 'Not enough free seats', { details: { seatsLeft: left } });
          confirmBooking(ctx, b);
          ctx.hooks.bookingConfirmed(b.id, me.id);
        } else {
          declineBooking(ctx, b, why);
        }
        ctx.touchContent();
        return bookingView(ctx, b, me.id);
      }),

    startTrip: (tripId) =>
      ctx.call('rides.startTrip', () => {
        const me = ctx.requireUser();
        const trip = myTrip(ctx, tripId, me.id);
        if (trip.status === 'in_progress') return tripView(ctx, trip, me.id);
        if (trip.status !== 'scheduled') throw new ServiceError('conflict', 'This trip cannot be started');
        // On the day (the demo also allows starting tomorrow's trip, to try the flow).
        const offset = tripDayOffset(ctx, trip.date);
        if (offset < -1 || offset > 1) throw new ServiceError('conflict', 'Trips are started on their day');
        startTripRecord(ctx, trip);
        ctx.touchContent();
        return tripView(ctx, trip, me.id);
      }),

    markPickedUp: (bookingId) =>
      ctx.call('rides.markPickedUp', () => {
        const me = ctx.requireUser();
        const b = myBooking(ctx, bookingId, me.id);
        if (b.driverId !== me.id) throw new ServiceError('forbidden', 'Only the driver can do this');
        if (b.status !== 'confirmed') throw new ServiceError('conflict', 'Only confirmed riders can be picked up');
        const trip = ctx.db.trips[b.tripId];
        if (!trip || trip.status !== 'in_progress') throw new ServiceError('conflict', 'Start the trip first');
        if (!b.pickedUpAt) pickUpRecord(ctx, b);
        ctx.touchContent();
        return bookingView(ctx, b, me.id);
      }),

    completeTrip: (tripId) =>
      ctx.call('rides.completeTrip', () => {
        const me = ctx.requireUser();
        const trip = myTrip(ctx, tripId, me.id);
        if (trip.status === 'completed') return tripView(ctx, trip, me.id);
        if (trip.status !== 'in_progress') throw new ServiceError('conflict', 'Start the trip first');
        completeTripRecord(ctx, trip);
        ctx.touchContent();
        return tripView(ctx, trip, me.id);
      }),

    // --- both -----------------------------------------------------------------------------------

    getLiveTrip: (tripId) =>
      ctx.call(
        'rides.getLiveTrip',
        (): LiveTripState => {
          const me = ctx.requireUser();
          const id = parseInput(schemas.id, tripId);
          const trip = ctx.db.trips[id];
          if (!trip || !isOnTrip(ctx, trip, me.id)) throw new ServiceError('not_found', 'No such trip');
          const live = ctx.live.get(trip.id);
          if (live) {
            const state = { ...live };
            // The ETA is to the viewing rider's pickup.
            if (trip.driverId === me.id) delete state.etaToPickupS;
            return state;
          }
          const mine = bookingsOfTrip(ctx, trip.id).find((b) => b.riderId === me.id && b.status === 'confirmed');
          let phase: LivePhase = 'not_started';
          if (trip.status === 'completed') phase = 'completed';
          else if (trip.status === 'in_progress') phase = mine?.pickedUpAt ? 'on_board' : 'driver_en_route';
          return { tripId: trip.id, phase, updatedAt: ctx.nowIso() };
        },
        { latency: false },
      ),
  };
}
