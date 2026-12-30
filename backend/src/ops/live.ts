/**
 * The driver's position during a started trip (`app.trip_live`), for `rides.getLiveTrip` and `live.updated`
 * (docs/BACKEND_PLAN.md §4, §5). `profile.updateMyLocation` calls `recordDriverPosition` with every location
 * the app sends; only drivers with an `in_progress` trip store anything. Riders on the trip see the position
 * at full precision (backend/src/views/live.ts); it is deleted when the trip completes or is cancelled.
 *
 * Two limits keep a forgotten trip from showing a driver's exact position for days: a started trip is live for
 * at most `LIVE_TRIP_MAX_MS` (the cleanup job then completes it), and a position older than
 * `LIVE_POSITION_MAX_AGE_MS` is not shown.
 */
import type { ID, LatLng } from '@/services/types';

import type { RequestContext } from '../core/context';
import { emitLiveChanged } from './emit';

/** A started trip is live at most this long after `started_at` (then neither stored nor shown, and cleaned up). */
export const LIVE_TRIP_MAX_MS = 12 * 3_600_000;
/** The app sends at least one position a minute while sharing (src/services/location/share-location.ts). */
export const LIVE_POSITION_MAX_AGE_MS = 15 * 60_000;

/**
 * Stores the driver's position on each of their `in_progress` trips (started within `LIVE_TRIP_MAX_MS`) and
 * sends `live.updated` to the driver and the riders holding a seat. Returns the ids of those trips (empty when
 * the user is not driving one).
 *
 * The trips are read `for share`: a completion or cancellation (which holds the trip `for update`) running at
 * the same moment either finishes first, and then the trip no longer matches, or waits for this request, and
 * then deletes the row we wrote. Without the lock the position could be stored after the completion deleted
 * it, and the row would stay forever.
 */
export async function recordDriverPosition(
  ctx: RequestContext,
  driverId: ID,
  location: LatLng,
  heading?: number | null,
): Promise<ID[]> {
  const { latitude, longitude } = location;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
  // In id order, so two requests of one driver lock the same trips in the same order.
  const trips = await ctx.tx<{ id: ID }[]>`
    select id from app.trips
    where driver_id = ${driverId}::uuid and status = 'in_progress'
      and started_at > ${ctx.nowIso(-LIVE_TRIP_MAX_MS)}::timestamptz
    order by id
    for share`;
  if (!trips.length) return [];
  const bearing = typeof heading === 'number' && Number.isFinite(heading) ? ((heading % 360) + 360) % 360 : null;
  const now = ctx.nowIso();
  for (const trip of trips) {
    await ctx.tx`
      insert into app.trip_live (trip_id, driver_lat, driver_lng, driver_heading, updated_at)
      values (${trip.id}::uuid, ${latitude}::float8, ${longitude}::float8, ${bearing}::real, ${now}::timestamptz)
      on conflict (trip_id) do update
      set driver_lat = excluded.driver_lat, driver_lng = excluded.driver_lng,
          driver_heading = excluded.driver_heading, updated_at = excluded.updated_at`;
    await emitLiveChanged(ctx, trip.id);
  }
  return trips.map((t) => t.id);
}
