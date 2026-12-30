/**
 * The live view of a trip on the day of travel (`LiveTripState`), for people on the trip only (driver, riders
 * holding a seat). The driver's position (`app.trip_live`, written by `recordDriverPosition`) is shown at full
 * precision while the trip is `in_progress`, to the driver and riders whose booking is `confirmed`, nobody
 * else (docs/BACKEND_PLAN.md §4 getLiveTrip, §5). The ETA to the viewing rider's pickup is computed here.
 *
 * The position is shown only while the trip started at most `LIVE_TRIP_MAX_MS` ago and the last position is at
 * most `LIVE_POSITION_MAX_AGE_MS` old (a driver who stopped sharing, or a trip nobody ended, shows none).
 *
 * Phases follow the demo backend: `not_started` before the start, `driver_en_route` (the driver's own view
 * while driving, and a rider not picked up yet), `arrived_at_pickup` when the driver is within
 * `ARRIVED_AT_PICKUP_M` of the rider's pickup, `on_board` once picked up, `completed` at the end.
 */
import type { ID, LivePhase, LiveTripState } from '@/services/types';
import { distanceM } from '@/utils/geo';

import type { RequestContext } from '../core/context';
import { LIVE_POSITION_MAX_AGE_MS, LIVE_TRIP_MAX_MS } from '../ops/live';
import { type BookingRow, loadSeatHolders, loadTripLive, loadTrips, type TripLiveRow, type TripRow } from './rows';
import { definedOnly, point, SEAT_HOLDING, uniqueIds } from './shared';
import { isOnTrip } from './trips';

/** The driver counts as at the pickup within this distance (GPS noise, kerb side). */
export const ARRIVED_AT_PICKUP_M = 100;
/** Average city driving speed used for the ETA (25 km/h, Baghdad traffic). */
export const LIVE_SPEED_MPS = 7;
/** Roads are longer than the straight line between two points. */
export const ROUTE_FACTOR = 1.3;

/** Seconds to drive `meters` of straight-line distance in town. */
export function etaSeconds(meters: number): number {
  return Math.max(0, Math.round((meters * ROUTE_FACTOR) / LIVE_SPEED_MPS));
}

/** Is the stored position fresh enough to show, on a trip that is still within its live time? */
function isLive(ctx: RequestContext, trip: TripRow, live: TripLiveRow | undefined): live is TripLiveRow {
  if (trip.status !== 'in_progress' || !live || !trip.started_at) return false;
  if (ctx.now() - Date.parse(trip.started_at) >= LIVE_TRIP_MAX_MS) return false;
  return ctx.now() - Date.parse(live.updated_at) <= LIVE_POSITION_MAX_AGE_MS;
}

type ViewerBooking = Pick<BookingRow, 'status' | 'picked_up_at' | 'pickup_lat' | 'pickup_lng'>;

export function liveTripView(
  ctx: RequestContext,
  trip: TripRow,
  viewerId: ID,
  live: TripLiveRow | undefined,
  booking: ViewerBooking | undefined,
): LiveTripState {
  const isDriver = trip.driver_id === viewerId;
  const position =
    isLive(ctx, trip, live) && live.driver_lat !== null && live.driver_lng !== null
      ? point(live.driver_lat, live.driver_lng)
      : undefined;
  const seesPosition = Boolean(position) && (isDriver || booking?.status === 'confirmed');
  let phase: LivePhase = 'not_started';
  let eta: number | undefined;
  if (trip.status === 'completed') phase = 'completed';
  else if (trip.status === 'in_progress') {
    if (!isDriver && booking?.picked_up_at) phase = 'on_board';
    else {
      phase = 'driver_en_route';
      if (!isDriver && booking?.status === 'confirmed' && position) {
        const meters = distanceM(position, point(booking.pickup_lat, booking.pickup_lng));
        if (meters <= ARRIVED_AT_PICKUP_M) {
          phase = 'arrived_at_pickup';
          eta = 0;
        } else eta = etaSeconds(meters);
      }
    }
  }
  return definedOnly({
    tripId: trip.id,
    phase,
    driverLocation: seesPosition ? position : undefined,
    driverHeading: seesPosition ? (live?.driver_heading ?? undefined) : undefined,
    etaToPickupS: eta,
    updatedAt: position && live ? live.updated_at : ctx.nowIso(),
  });
}

/**
 * Live states by trip id for `viewerId`; trips the viewer is not on (driver, or rider holding a seat) are left
 * out. Four queries for any number of trips.
 */
export async function buildLiveTrips(
  ctx: RequestContext,
  viewerId: ID | null,
  ids: Iterable<ID | null | undefined>,
): Promise<Map<ID, LiveTripState>> {
  const list = uniqueIds(ids);
  const out = new Map<ID, LiveTripState>();
  if (!viewerId || !list.length) return out;
  const [trips, holders, live, mine] = await Promise.all([
    loadTrips(ctx, list),
    loadSeatHolders(ctx, list),
    loadTripLive(ctx, list),
    ctx.tx<(ViewerBooking & { trip_id: ID })[]>`
      select distinct on (trip_id) trip_id, status, picked_up_at, pickup_lat, pickup_lng
      from app.bookings
      where trip_id = any(${list}::uuid[]) and rider_id = ${viewerId}::uuid and status = any(${[...SEAT_HOLDING]}::text[])
      order by trip_id, created_at desc, id`,
  ]);
  const bookingOf = new Map(mine.map((b) => [b.trip_id, b]));
  for (const [id, trip] of trips) {
    if (!isOnTrip(trip, holders.get(id) ?? [], viewerId)) continue;
    out.set(id, liveTripView(ctx, trip, viewerId, live.get(id), bookingOf.get(id)));
  }
  return out;
}

/** The live state of one trip for `viewerId`, or null when they are not on it (`rides.getLiveTrip`: not_found). */
export async function buildLiveTrip(ctx: RequestContext, viewerId: ID | null, tripId: ID): Promise<LiveTripState | null> {
  return (await buildLiveTrips(ctx, viewerId, [tripId])).get(tripId.toLowerCase()) ?? null;
}
