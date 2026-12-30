/**
 * Trip rules shared by the rides service, the seed and the simulation: when a trip departs, whether it
 * can still be booked, repeating series, and how endpoints are stored so a driver's home or work is
 * only ever public as its 500 m grid cell.
 */
import { MAX_BOOKING_DAYS_AHEAD, PRIVACY_GRID_M } from '@/config/app';
import { isInIraq } from '@/utils/geo';
import { snapToGrid } from '@/utils/privacy';
import { addDays, dayOffset, minutesOfDay, toInstant, weekdayOf } from '@/utils/time';

import { ServiceError } from '../contracts';
import type { BaseKind, ID, LatLng, LocalDate, LocalTime } from '../types';
import type { MockContext } from './context';
import type { DriverRecord, EndpointRecord, TripRecord } from './db';
import { areaNameAt } from './places';

/** Two trips of one driver must be at least this far apart. */
export const MIN_TRIP_GAP_MIN = 30;

export function tripInstant(trip: Pick<TripRecord, 'date' | 'departureTime'>): number {
  return toInstant(trip.date, trip.departureTime).getTime();
}

/** Latest moment the driver may still leave (departure + flexibility). */
export function tripLeavesBy(trip: Pick<TripRecord, 'date' | 'departureTime' | 'flexMinutes'>): number {
  return tripInstant(trip) + trip.flexMinutes * 60_000;
}

export const byDeparture = (a: TripRecord, b: TripRecord) => tripInstant(a) - tripInstant(b);

/** Days from today (Baghdad) to the trip's date. */
export function tripDayOffset(ctx: MockContext, date: LocalDate): number {
  return dayOffset(date, new Date(ctx.now()));
}

/** Scheduled, inside the booking window and not yet gone. */
export function isBookable(ctx: MockContext, trip: TripRecord): boolean {
  if (trip.status !== 'scheduled') return false;
  const offset = tripDayOffset(ctx, trip.date);
  return offset >= 0 && offset <= MAX_BOOKING_DAYS_AHEAD && tripLeavesBy(trip) > ctx.now();
}

/** A driver's bookable trips, soonest first. */
export function upcomingTripsOf(ctx: MockContext, driverId: ID): TripRecord[] {
  return Object.values(ctx.db.trips)
    .filter((t) => t.driverId === driverId && isBookable(ctx, t))
    .sort(byDeparture);
}

/** Throws `invalid_input` unless the departure is in the future and inside the booking window. */
export function checkTripTiming(ctx: MockContext, date: LocalDate, time: LocalTime): void {
  const offset = tripDayOffset(ctx, date);
  if (offset < 0 || offset > MAX_BOOKING_DAYS_AHEAD) {
    throw new ServiceError('invalid_input', 'Trips can be posted for the next 7 days', { details: { field: 'date' } });
  }
  if (toInstant(date, time).getTime() <= ctx.now()) {
    throw new ServiceError('invalid_input', 'That time has already passed', { details: { field: 'departureTime' } });
  }
}

/** Another active trip of the driver departs within 30 minutes of this one. */
export function hasOverlap(ctx: MockContext, driverId: ID, date: LocalDate, time: LocalTime, exceptId?: ID): boolean {
  const minutes = minutesOfDay(time);
  return Object.values(ctx.db.trips).some(
    (t) =>
      t.id !== exceptId &&
      t.driverId === driverId &&
      t.date === date &&
      (t.status === 'scheduled' || t.status === 'in_progress') &&
      Math.abs(minutesOfDay(t.departureTime) - minutes) < MIN_TRIP_GAP_MIN,
  );
}

/**
 * How a trip endpoint is stored. A driver's base is replaced by its grid cell centre and its area name;
 * any other start point is snapped too (riders see where a trip starts only as an area).
 */
export function storeEndpoint(
  ctx: MockContext,
  driver: DriverRecord,
  input: { label: string; location: LatLng; baseKind?: BaseKind },
  role: 'from' | 'to',
): EndpointRecord {
  if (input.baseKind) {
    const base = driver.bases.find((b) => b.kind === input.baseKind);
    if (!base) {
      throw new ServiceError('invalid_input', 'No such base in the driver profile', { details: { field: `${role}.baseKind` } });
    }
    return { label: base.areaName, location: snapToGrid(base.exact, PRIVACY_GRID_M.driverBase), baseKind: base.kind };
  }
  if (!isInIraq(input.location)) {
    throw new ServiceError('invalid_input', 'Trips stay inside Iraq', { details: { field: `${role}.location` } });
  }
  if (role === 'from') {
    // The typed label may be an exact street address (e.g. from reverse geocoding): riders get the area name.
    return { label: areaNameAt(ctx, input.location), location: snapToGrid(input.location, PRIVACY_GRID_M.driverBase) };
  }
  return { label: input.label, location: { latitude: input.location.latitude, longitude: input.location.longitude } };
}

const cloneEndpoint = (e: EndpointRecord): EndpointRecord => JSON.parse(JSON.stringify(e)) as EndpointRecord;

/**
 * Creates the next occurrences of a repeating trip inside the booking window (skipping days that
 * already have a trip at that time). Returns the new trips.
 */
export function extendSeries(ctx: MockContext, template: TripRecord, idFor: (date: LocalDate) => ID): TripRecord[] {
  const days = template.repeatWeekdays;
  if (!days?.length || !template.seriesId) return [];
  const created: TripRecord[] = [];
  const today = ctx.today();
  for (let i = 0; i <= MAX_BOOKING_DAYS_AHEAD; i++) {
    const date = addDays(today, i);
    if (date <= template.date || !days.includes(weekdayOf(date))) continue;
    if (toInstant(date, template.departureTime).getTime() <= ctx.now()) continue;
    const exists = Object.values(ctx.db.trips).some((t) => t.seriesId === template.seriesId && t.date === date);
    if (exists || hasOverlap(ctx, template.driverId, date, template.departureTime)) continue;
    const id = idFor(date);
    if (ctx.db.trips[id]) continue;
    const trip: TripRecord = {
      id,
      driverId: template.driverId,
      date,
      departureTime: template.departureTime,
      flexMinutes: template.flexMinutes,
      from: cloneEndpoint(template.from),
      to: cloneEndpoint(template.to),
      seatsTotal: template.seatsTotal,
      status: 'scheduled',
      note: template.note,
      repeatWeekdays: [...days],
      seriesId: template.seriesId,
      createdAt: ctx.nowIso(),
    };
    ctx.db.trips[id] = trip;
    created.push(trip);
  }
  if (created.length) ctx.persist();
  return created;
}
