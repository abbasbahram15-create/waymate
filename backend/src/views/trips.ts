/**
 * Trips for one viewer. Mirrors `tripView` in src/services/mock/views.ts:
 * - riders (confirmed and completed bookings): full profiles for the driver and riders on the trip, for
 *   everyone else only a first name and colour under the opaque id `rider:<bookingId>` (never the user id);
 * - `groupThreadId` only for people on the trip (driver, riders holding a seat);
 * - a start, and any end at the driver's home or work, only as an area: 500 m grid cell centre and a
 *   neighbourhood name in the viewer's language (the label the driver typed for a start is never shown).
 */
import { PRIVACY_GRID_M } from '@/config/app';
import type { ID, PublicProfile, Trip, TripEndpoint } from '@/services/types';
import { snapToGrid } from '@/utils/privacy';

import type { RequestContext } from '../core/context';
import { areaNameAt } from '../core/places';
import { firstNameProfile, publicProfile } from './people';
import { type BaseRow, loadBases, loadSeatHolders, loadTrips, loadUsers, type SeatRow, type TripRow, type UserRow } from './rows';
import { definedOnly, isSeatHolding, point } from './shared';

/** Everything `tripView` needs besides the trip row. */
export interface TripExtras {
  /** Seat-holding bookings of the trip (confirmed, completed, no_show). */
  seatHolders: readonly SeatRow[];
  /** Riders' (and anyone else's) user rows. */
  users: ReadonlyMap<ID, UserRow>;
  /** The driver's public bases (names of base endpoints). */
  driverBases: readonly BaseRow[];
}

export function seatsBooked(seatHolders: readonly SeatRow[]): number {
  return seatHolders.filter((b) => isSeatHolding(b.status)).reduce((sum, b) => sum + b.seats, 0);
}

/** Is `viewerId` the driver or a rider holding a seat on this trip? */
export function isOnTrip(trip: Pick<TripRow, 'driver_id'>, seatHolders: readonly SeatRow[], viewerId: ID | null): boolean {
  if (!viewerId) return false;
  if (trip.driver_id === viewerId) return true;
  return seatHolders.some((b) => b.rider_id === viewerId && isSeatHolding(b.status));
}

const SAME_CELL_EPS = 1e-6;

function endpointView(ctx: RequestContext, trip: TripRow, role: 'from' | 'to', bases: readonly BaseRow[]): TripEndpoint {
  const raw = role === 'from' ? point(trip.from_lat, trip.from_lng) : point(trip.to_lat, trip.to_lng);
  const baseKind = role === 'from' ? trip.from_base_kind : trip.to_base_kind;
  if (baseKind) {
    // A driver's home or work: public only as its grid cell centre (snapping is idempotent).
    const location = snapToGrid(raw, PRIVACY_GRID_M.driverBase);
    const base = bases.find((b) => b.kind === baseKind);
    const cell = base ? snapToGrid(point(base.approx_lat, base.approx_lng), PRIVACY_GRID_M.driverBase) : null;
    const sameCell =
      cell !== null &&
      Math.abs(cell.latitude - location.latitude) < SAME_CELL_EPS &&
      Math.abs(cell.longitude - location.longitude) < SAME_CELL_EPS;
    const label = base?.area_name && sameCell ? base.area_name : areaNameAt(location, ctx.lang);
    return { label, location, baseKind };
  }
  if (role === 'from') {
    // The typed start may be an exact street address (reverse geocoding): riders get the area only.
    const location = snapToGrid(raw, PRIVACY_GRID_M.driverBase);
    return { label: areaNameAt(location, ctx.lang), location };
  }
  return { label: trip.to_label, location: raw };
}

export function tripView(ctx: RequestContext, trip: TripRow, viewerId: ID | null, extras: TripExtras): Trip {
  const onTrip = isOnTrip(trip, extras.seatHolders, viewerId);
  const seen = new Set<ID>();
  const riders: PublicProfile[] = [];
  for (const b of extras.seatHolders) {
    if (b.status !== 'confirmed' && b.status !== 'completed') continue;
    if (seen.has(b.rider_id)) continue;
    const user = extras.users.get(b.rider_id);
    if (!user) continue;
    seen.add(b.rider_id);
    riders.push(onTrip ? publicProfile(ctx, user) : firstNameProfile(ctx, user, b));
  }
  return definedOnly({
    id: trip.id,
    driverId: trip.driver_id,
    date: trip.date,
    departureTime: trip.departure_time,
    flexMinutes: trip.flex_minutes,
    from: endpointView(ctx, trip, 'from', extras.driverBases),
    to: endpointView(ctx, trip, 'to', extras.driverBases),
    seatsTotal: trip.seats_total,
    seatsBooked: seatsBooked(extras.seatHolders),
    status: trip.status,
    note: trip.note ?? undefined,
    repeatWeekdays: trip.repeat_weekdays ? [...trip.repeat_weekdays] : undefined,
    createdAt: trip.created_at,
    riders,
    groupThreadId: onTrip ? (trip.group_thread_id ?? undefined) : undefined,
  });
}

/** Seat holders, riders and driver bases for these trips (three queries). */
export async function loadTripExtras(
  ctx: RequestContext,
  trips: Iterable<TripRow>,
): Promise<{ seatHolders: Map<ID, SeatRow[]>; users: Map<ID, UserRow>; bases: Map<ID, BaseRow[]> }> {
  const list = [...trips];
  const [seatHolders, bases] = await Promise.all([
    loadSeatHolders(
      ctx,
      list.map((t) => t.id),
    ),
    loadBases(
      ctx,
      list.map((t) => t.driver_id),
    ),
  ]);
  const riderIds = [...seatHolders.values()].flat().map((b) => b.rider_id);
  const users = await loadUsers(ctx, riderIds);
  return { seatHolders, users, bases };
}

/** Trip views from rows already loaded. */
export async function tripViewsFromRows(
  ctx: RequestContext,
  viewerId: ID | null,
  trips: Iterable<TripRow>,
): Promise<Map<ID, Trip>> {
  const list = [...trips];
  const extras = await loadTripExtras(ctx, list);
  const out = new Map<ID, Trip>();
  for (const trip of list) {
    out.set(
      trip.id,
      tripView(ctx, trip, viewerId, {
        seatHolders: extras.seatHolders.get(trip.id) ?? [],
        users: extras.users,
        driverBases: extras.bases.get(trip.driver_id) ?? [],
      }),
    );
  }
  return out;
}

/** Trip views by id for `viewerId` (missing trips are left out). Four queries for any number of trips. */
export async function buildTrips(ctx: RequestContext, viewerId: ID | null, ids: Iterable<ID | null | undefined>): Promise<Map<ID, Trip>> {
  const trips = await loadTrips(ctx, ids);
  return tripViewsFromRows(ctx, viewerId, trips.values());
}
