/**
 * Bookings for one viewer. Mirrors `bookingView` / `bookingContext` in src/services/mock/views.ts:
 * - the exact pickup (and drop-off) is shown to the rider always, and to the driver only once the booking
 *   holds a seat (confirmed, completed, no_show); before that the driver sees the neighbourhood name in their
 *   language and the 500 m grid cell centre;
 * - the full plate is shown to the driver themself and to the rider while the booking is `confirmed`.
 */
import { PRIVACY_GRID_M } from '@/config/app';
import type { AgreedPrice, Booking, BookingWithContext, ID } from '@/services/types';
import { snapToGrid } from '@/utils/privacy';

import type { RequestContext } from '../core/context';
import { areaNameAt } from '../core/places';
import { driverViewFrom, loadDriverData } from './drivers';
import { publicProfile } from './people';
import { asCurrency, asPer, type BookingRow, loadBookings, loadTrips, loadUsers } from './rows';
import { definedOnly, isSeatHolding, point } from './shared';
import { loadTripExtras, tripView } from './trips';

function agreedPriceView(json: BookingRow['agreed_price']): AgreedPrice | undefined {
  if (!json || typeof json !== 'object') return undefined;
  const amount = Number(json.amount);
  const currency = asCurrency(json.currency);
  const per = asPer(json.per);
  if (!Number.isFinite(amount) || !currency || !per || typeof json.agreedAt !== 'string') return undefined;
  return { amount, currency, per, agreedAt: json.agreedAt };
}

/** Whether `viewerId` sees the booking's exact pickup and drop-off. */
export function seesExactPickup(b: Pick<BookingRow, 'rider_id' | 'status'>, viewerId: ID | null): boolean {
  return viewerId === b.rider_id || isSeatHolding(b.status);
}

/** Whether `viewerId` sees the driver's full plate in this booking's context. */
export function seesPlate(b: Pick<BookingRow, 'rider_id' | 'driver_id' | 'status'>, viewerId: ID | null): boolean {
  return viewerId === b.driver_id || (viewerId === b.rider_id && b.status === 'confirmed');
}

export function bookingView(ctx: RequestContext, b: BookingRow, viewerId: ID | null): Booking {
  const exact = seesExactPickup(b, viewerId);
  const pickupPoint = point(b.pickup_lat, b.pickup_lng);
  const pickup = exact
    ? { label: b.pickup_label, location: pickupPoint }
    : { label: areaNameAt(pickupPoint, ctx.lang), location: snapToGrid(pickupPoint, PRIVACY_GRID_M.driverBase) };
  let dropoff: Booking['dropoff'];
  if (b.dropoff_label !== null) {
    const location = b.dropoff_lat !== null && b.dropoff_lng !== null ? point(b.dropoff_lat, b.dropoff_lng) : undefined;
    dropoff =
      exact || !location
        ? definedOnly({ label: b.dropoff_label, location })
        : { label: areaNameAt(location, ctx.lang), location: snapToGrid(location, PRIVACY_GRID_M.driverBase) };
  }
  return definedOnly({
    id: b.id,
    tripId: b.trip_id,
    driverId: b.driver_id,
    riderId: b.rider_id,
    seats: b.seats,
    pickup,
    dropoff,
    note: b.note ?? undefined,
    status: b.status,
    cancelledBy: b.cancelled_by ?? undefined,
    cancelReason: b.cancel_reason ?? undefined,
    agreedPrice: agreedPriceView(b.agreed_price),
    threadId: b.thread_id ?? undefined,
    createdAt: b.created_at,
    updatedAt: b.updated_at,
    pickedUpAt: b.picked_up_at ?? undefined,
    ratingByRider: b.rating_by_rider ?? undefined,
    ratingByDriver: b.rating_by_driver ?? undefined,
  });
}

/** Booking views by id for `viewerId` (one query). The caller checks that the viewer is a party. */
export async function buildBookings(ctx: RequestContext, viewerId: ID | null, ids: Iterable<ID | null | undefined>): Promise<Map<ID, Booking>> {
  const rows = await loadBookings(ctx, ids);
  return new Map([...rows].map(([id, b]) => [id, bookingView(ctx, b, viewerId)]));
}

/** Bookings with their trip, driver and rider, from rows already loaded (eight queries for any number). */
export async function bookingContextsFromRows(
  ctx: RequestContext,
  viewerId: ID | null,
  bookings: Iterable<BookingRow>,
): Promise<Map<ID, BookingWithContext>> {
  const list = [...bookings];
  const [trips, driverData, riders] = await Promise.all([
    loadTrips(
      ctx,
      list.map((b) => b.trip_id),
    ),
    loadDriverData(
      ctx,
      list.map((b) => b.driver_id),
    ),
    loadUsers(
      ctx,
      list.map((b) => b.rider_id),
    ),
  ]);
  const extras = await loadTripExtras(ctx, trips.values());
  const users = new Map([...extras.users, ...riders, ...driverData.users]);
  const out = new Map<ID, BookingWithContext>();
  for (const b of list) {
    const trip = trips.get(b.trip_id);
    const rider = riders.get(b.rider_id);
    const driver = driverViewFrom(ctx, driverData, b.driver_id, { showPlate: seesPlate(b, viewerId) });
    if (!trip || !rider || !driver) continue;
    out.set(b.id, {
      booking: bookingView(ctx, b, viewerId),
      trip: tripView(ctx, trip, viewerId, {
        seatHolders: extras.seatHolders.get(trip.id) ?? [],
        users,
        driverBases: extras.bases.get(trip.driver_id) ?? [],
      }),
      driver,
      rider: publicProfile(ctx, rider),
    });
  }
  return out;
}

/** `BookingWithContext` by booking id for `viewerId`. The caller checks that the viewer is a party. */
export async function buildBookingContexts(
  ctx: RequestContext,
  viewerId: ID | null,
  ids: Iterable<ID | null | undefined>,
): Promise<Map<ID, BookingWithContext>> {
  const rows = await loadBookings(ctx, ids);
  return bookingContextsFromRows(ctx, viewerId, rows.values());
}
