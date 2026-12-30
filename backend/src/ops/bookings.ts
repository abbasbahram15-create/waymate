/**
 * Booking and trip state changes, shared by the rider and driver handlers (and account deletion). The
 * server's `confirmBooking` … `cancelTripRecord` from src/services/mock/ops.ts: same system messages (keys +
 * params) and the same events, as refs to everyone affected (backend/src/ops/emit.ts).
 *
 * Each one locks what it changes, the trip first and then its bookings (the order every writer uses, so two
 * requests at once cannot oversell seats or answer a request twice), re-checks the state under the lock and
 * answers `conflict` when it changed. The handlers check who may do it.
 *
 * Differences from the demo backend (docs/BACKEND_PLAN.md §4):
 * - `confirmBooking` refuses when either side blocked the other (`blocked`); declining stays possible;
 * - `completeTripRecord`: riders never marked as picked up become `no_show` (picked up: `completed`); a trip the
 *   cleanup job completes because the driver forgot (`auto`) gives them the benefit of the doubt: `completed`;
 * - the driver's `reliability` is recomputed when they cancel an accepted booking (or a trip with accepted
 *   bookings) and when a trip completes: share of accepted bookings they did not cancel;
 * - `live.updated` goes to the people on the trip when it starts, a rider is picked up and it completes,
 *   and the driver's position (`app.trip_live`) is deleted when the trip ends.
 */
import type { ID } from '@/services/types';

import type { RequestContext } from '../core/context';
import { ServiceError } from '../core/errors';
import { blockedEitherWay } from '../views/blocks';
import type { BookingRow, TripRow } from '../views/rows';
import { ACTIVE_BOOKING, SEAT_HOLDING } from '../views/shared';
import { emitBookingChanged, emitLiveChanged, emitThreadChanged, emitTripChanged } from './emit';
import { addParticipant, bookingThread, ensureGroupThread, postSystem, removeParticipant } from './threads';

// --- locks ------------------------------------------------------------------------------------

/**
 * Serialises everything that decides whether two people may deal with each other (a block, a booking request
 * between them), so a request cannot slip in next to a block that is being made. An advisory lock, so it gives
 * the transaction no transaction id. Lock order everywhere: this pair lock first, then trip rows.
 */
export async function lockPair(ctx: RequestContext, a: ID, b: ID): Promise<void> {
  const [low, high] = [a.toLowerCase(), b.toLowerCase()].sort();
  await ctx.tx`select pg_advisory_xact_lock(hashtextextended(${`pair:${low}:${high}`}, 0))`;
}

/** The trip row, locked for this transaction (`select … for update`). */
export async function lockTrip(ctx: RequestContext, tripId: ID): Promise<TripRow | null> {
  const [trip] = await ctx.tx<TripRow[]>`select * from app.trips where id = ${tripId}::uuid for update`;
  return trip ?? null;
}

/** The booking and its trip, locked in the order every writer uses: the trip first, then the booking. */
export async function lockBooking(ctx: RequestContext, bookingId: ID): Promise<{ booking: BookingRow; trip: TripRow } | null> {
  const [ref] = await ctx.tx<{ trip_id: ID }[]>`select trip_id from app.bookings where id = ${bookingId}::uuid`;
  if (!ref) return null;
  const trip = await lockTrip(ctx, ref.trip_id);
  const [booking] = await ctx.tx<BookingRow[]>`select * from app.bookings where id = ${bookingId}::uuid for update`;
  return trip && booking ? { booking, trip } : null;
}

async function requireLockedBooking(ctx: RequestContext, bookingId: ID): Promise<{ booking: BookingRow; trip: TripRow }> {
  const locked = await lockBooking(ctx, bookingId);
  if (!locked) throw new ServiceError('not_found', 'No such booking');
  return locked;
}

async function requireLockedTrip(ctx: RequestContext, tripId: ID): Promise<TripRow> {
  const trip = await lockTrip(ctx, tripId);
  if (!trip) throw new ServiceError('not_found', 'No such trip');
  return trip;
}

// --- reads ------------------------------------------------------------------------------------

/** Seats held on the trip (confirmed, completed and no_show bookings). Lock the trip first when deciding on it. */
export async function seatsTaken(ctx: RequestContext, tripId: ID): Promise<number> {
  const [row] = await ctx.tx<{ n: number }[]>`
    select coalesce(sum(seats), 0)::int as n from app.bookings
    where trip_id = ${tripId}::uuid and status = any(${[...SEAT_HOLDING]}::text[])`;
  return row?.n ?? 0;
}

/** Free seats of the trip (never negative). */
export async function seatsLeft(ctx: RequestContext, trip: Pick<TripRow, 'id' | 'seats_total'>): Promise<number> {
  return Math.max(0, trip.seats_total - (await seatsTaken(ctx, trip.id)));
}

/** Latest requested or confirmed booking of `riderId` with `driverId`. */
export async function activeBookingBetween(ctx: RequestContext, riderId: ID, driverId: ID): Promise<BookingRow | null> {
  const [row] = await ctx.tx<BookingRow[]>`
    select * from app.bookings
    where rider_id = ${riderId}::uuid and driver_id = ${driverId}::uuid and status = any(${[...ACTIVE_BOOKING]}::text[])
    order by created_at desc, id desc
    limit 1`;
  return row ?? null;
}

/**
 * Recomputes `drivers.reliability`: the share of the driver's accepted bookings (`confirmed_at` set) that the
 * driver did not cancel, 1 with none yet. Returns the new value.
 */
export async function refreshDriverReliability(ctx: RequestContext, driverId: ID): Promise<number> {
  const [row] = await ctx.tx<{ reliability: number }[]>`
    update app.drivers d
    set reliability = s.value
    from (
      select case when count(*) = 0 then 1::real
                  else round((1 - (count(*) filter (where status = 'cancelled' and cancelled_by = 'driver'))::numeric
                                  / count(*)), 2)::real
             end as value
      from app.bookings
      where driver_id = ${driverId}::uuid and confirmed_at is not null
    ) s
    where d.user_id = ${driverId}::uuid
    returning d.reliability`;
  return row?.reliability ?? 1;
}

// --- bookings ---------------------------------------------------------------------------------

/**
 * requested → confirmed (the driver accepted). Re-checks the request, the trip (`scheduled`), a block between
 * the two people (`blocked`: the request can only be declined then) and the free seats under the trip lock
 * (`seats_unavailable`). Posts `system.bookingConfirmed` in the booking's chat,
 * adds the rider to the trip's group chat (created if needed) with `system.riderJoined`, and tells the
 * people of the trip and the booking.
 */
export async function confirmBooking(ctx: RequestContext, bookingId: ID): Promise<BookingRow> {
  const { booking, trip } = await requireLockedBooking(ctx, bookingId);
  if (booking.status !== 'requested') throw new ServiceError('conflict', 'This request was already answered');
  if (trip.status !== 'scheduled') throw new ServiceError('conflict', 'This trip is not open any more');
  // Not saying who blocked whom: the driver may be the blocked one.
  if (await blockedEitherWay(ctx, booking.driver_id, booking.rider_id)) {
    throw new ServiceError('blocked', 'This request cannot be accepted');
  }
  const left = await seatsLeft(ctx, trip);
  if (booking.seats > left) throw new ServiceError('seats_unavailable', 'Not enough free seats', { details: { seatsLeft: left } });
  const now = ctx.nowIso();
  const [row] = await ctx.tx<BookingRow[]>`
    update app.bookings
    set status = 'confirmed', confirmed_at = ${now}::timestamptz, updated_at = ${now}::timestamptz
    where id = ${booking.id}::uuid
    returning *`;
  const direct = await bookingThread(ctx, row);
  await postSystem(ctx, direct.id, 'system.bookingConfirmed', undefined, { name: row.driver_id });
  const group = await ensureGroupThread(ctx, row.trip_id);
  if (group) {
    await addParticipant(ctx, group.id, row.rider_id);
    await postSystem(ctx, group.id, 'system.riderJoined', undefined, { name: row.rider_id });
  }
  await emitTripChanged(ctx, row.trip_id);
  emitBookingChanged(ctx, row);
  return { ...row, thread_id: direct.id };
}

/** requested → declined, with the driver's reason if given. Posts `system.bookingDeclined`. */
export async function declineBooking(ctx: RequestContext, bookingId: ID, reason?: string): Promise<BookingRow> {
  const { booking } = await requireLockedBooking(ctx, bookingId);
  if (booking.status !== 'requested') throw new ServiceError('conflict', 'This request was already answered');
  const [row] = await ctx.tx<BookingRow[]>`
    update app.bookings
    set status = 'declined', cancel_reason = coalesce(${reason ?? null}, cancel_reason), updated_at = ${ctx.nowIso()}::timestamptz
    where id = ${booking.id}::uuid
    returning *`;
  const thread = await bookingThread(ctx, row);
  await postSystem(ctx, thread.id, 'system.bookingDeclined', undefined, { name: row.driver_id });
  emitBookingChanged(ctx, row);
  return { ...row, thread_id: thread.id };
}

/**
 * requested/confirmed → cancelled by the rider or the driver; frees the seats. Posts
 * `system.bookingCancelled` (naming who cancelled). For an accepted booking also `system.riderLeft` in the
 * group chat, the rider leaves the group (unless another booking still holds them a seat), the trip changes,
 * and a driver's cancellation lowers their reliability. The handler checks "not picked up yet".
 * `onlyIf`: cancel only a booking that is still in this status when the locks are held (`conflict` otherwise), for
 * callers that decided on an unlocked read.
 */
export async function cancelBookingRecord(
  ctx: RequestContext,
  bookingId: ID,
  by: 'rider' | 'driver',
  reason?: string,
  onlyIf?: BookingRow['status'],
): Promise<BookingRow> {
  const { booking, trip } = await requireLockedBooking(ctx, bookingId);
  if (!ACTIVE_BOOKING.includes(booking.status) || (onlyIf !== undefined && booking.status !== onlyIf)) {
    throw new ServiceError('conflict', 'This booking can no longer be cancelled');
  }
  const wasConfirmed = booking.status === 'confirmed';
  const [row] = await ctx.tx<BookingRow[]>`
    update app.bookings
    set status = 'cancelled', cancelled_by = ${by}, cancel_reason = coalesce(${reason ?? null}, cancel_reason),
        updated_at = ${ctx.nowIso()}::timestamptz
    where id = ${booking.id}::uuid
    returning *`;
  const thread = await bookingThread(ctx, row);
  const canceller = by === 'rider' ? row.rider_id : row.driver_id;
  await postSystem(ctx, thread.id, 'system.bookingCancelled', undefined, { name: canceller });
  if (wasConfirmed) {
    if (trip.group_thread_id) {
      const posted = await postSystem(ctx, trip.group_thread_id, 'system.riderLeft', undefined, { name: row.rider_id });
      if (posted) {
        const [still] = await ctx.tx`
          select 1 from app.bookings
          where trip_id = ${trip.id}::uuid and rider_id = ${row.rider_id}::uuid and id <> ${row.id}::uuid
            and status = any(${[...SEAT_HOLDING]}::text[])
          limit 1`;
        if (!still) await removeParticipant(ctx, trip.group_thread_id, row.rider_id);
        await emitThreadChanged(ctx, trip.group_thread_id);
      }
    }
    await emitTripChanged(ctx, trip.id);
    if (by === 'driver') await refreshDriverReliability(ctx, row.driver_id);
  }
  emitBookingChanged(ctx, row);
  return { ...row, thread_id: thread.id };
}

/**
 * The driver picked the rider up (trip `in_progress`, booking `confirmed`). Posts `system.pickedUp` in the
 * group chat. Picking up twice changes nothing.
 */
export async function pickUpRecord(ctx: RequestContext, bookingId: ID): Promise<BookingRow> {
  const { booking, trip } = await requireLockedBooking(ctx, bookingId);
  if (booking.status !== 'confirmed') throw new ServiceError('conflict', 'Only confirmed riders can be picked up');
  if (trip.status !== 'in_progress') throw new ServiceError('conflict', 'Start the trip first');
  if (booking.picked_up_at) return booking;
  const now = ctx.nowIso();
  const [row] = await ctx.tx<BookingRow[]>`
    update app.bookings set picked_up_at = ${now}::timestamptz, updated_at = ${now}::timestamptz
    where id = ${booking.id}::uuid
    returning *`;
  await postSystem(ctx, trip.group_thread_id, 'system.pickedUp', undefined, { name: row.rider_id });
  emitBookingChanged(ctx, row);
  await emitLiveChanged(ctx, trip.id);
  return row;
}

// --- trips ------------------------------------------------------------------------------------

/** scheduled → in_progress. Posts `system.tripStarted` in the group chat. (The handler checks the day.) */
export async function startTripRecord(ctx: RequestContext, tripId: ID): Promise<TripRow> {
  const trip = await requireLockedTrip(ctx, tripId);
  if (trip.status !== 'scheduled') throw new ServiceError('conflict', 'This trip cannot be started');
  const now = ctx.nowIso();
  const [row] = await ctx.tx<TripRow[]>`
    update app.trips set status = 'in_progress', started_at = ${now}::timestamptz, updated_at = ${now}::timestamptz
    where id = ${trip.id}::uuid
    returning *`;
  await postSystem(ctx, row.group_thread_id, 'system.tripStarted');
  await emitTripChanged(ctx, row.id);
  await emitLiveChanged(ctx, row.id);
  return row;
}

/**
 * in_progress → completed. Riders picked up → `completed`, accepted riders never picked up → `no_show`
 * (with `auto`, the cleanup job closing a trip the driver forgot to end: `completed`, so both sides can rate),
 * open requests → cancelled by the driver. Bumps the driver's completed trips and reliability, posts
 * `system.tripCompleted`, and forgets the driver's live position.
 */
export async function completeTripRecord(ctx: RequestContext, tripId: ID, opts: { auto?: boolean } = {}): Promise<TripRow> {
  const trip = await requireLockedTrip(ctx, tripId);
  if (trip.status !== 'in_progress') throw new ServiceError('conflict', 'Start the trip first');
  const now = ctx.nowIso();
  const [row] = await ctx.tx<TripRow[]>`
    update app.trips set status = 'completed', completed_at = ${now}::timestamptz, updated_at = ${now}::timestamptz
    where id = ${trip.id}::uuid
    returning *`;
  await ctx.tx`update app.drivers set completed_trips = completed_trips + 1 where user_id = ${trip.driver_id}::uuid`;
  const open = await ctx.tx<BookingRow[]>`
    select * from app.bookings
    where trip_id = ${trip.id}::uuid and status = any(${[...ACTIVE_BOOKING]}::text[])
    order by created_at, id
    for update`;
  for (const b of open) {
    if (b.status === 'confirmed') {
      const [done] = await ctx.tx<BookingRow[]>`
        update app.bookings set status = ${b.picked_up_at || opts.auto ? 'completed' : 'no_show'}, updated_at = ${now}::timestamptz
        where id = ${b.id}::uuid
        returning *`;
      emitBookingChanged(ctx, done);
    } else {
      await cancelBookingRecord(ctx, b.id, 'driver');
    }
  }
  await refreshDriverReliability(ctx, trip.driver_id);
  await postSystem(ctx, row.group_thread_id, 'system.tripCompleted');
  await emitTripChanged(ctx, row.id);
  await emitLiveChanged(ctx, row.id);
  await ctx.tx`delete from app.trip_live where trip_id = ${row.id}::uuid`;
  return row;
}

/**
 * scheduled (or in_progress) → cancelled, with the driver's reason. Every open booking is cancelled by the
 * driver with `system.bookingCancelled` in its chat; the group chat gets `system.tripCancelled` (with the
 * reason when given). Accepted bookings count against the driver's reliability.
 */
export async function cancelTripRecord(ctx: RequestContext, tripId: ID, reason?: string): Promise<TripRow> {
  const trip = await requireLockedTrip(ctx, tripId);
  if (trip.status !== 'scheduled' && trip.status !== 'in_progress') {
    throw new ServiceError('conflict', 'This trip can no longer be cancelled');
  }
  const now = ctx.nowIso();
  const [row] = await ctx.tx<TripRow[]>`
    update app.trips
    set status = 'cancelled', cancel_reason = coalesce(${reason ?? null}, cancel_reason), updated_at = ${now}::timestamptz
    where id = ${trip.id}::uuid
    returning *`;
  const open = await ctx.tx<BookingRow[]>`
    select * from app.bookings
    where trip_id = ${trip.id}::uuid and status = any(${[...ACTIVE_BOOKING]}::text[])
    order by created_at, id
    for update`;
  let hadAccepted = false;
  for (const b of open) {
    if (b.status === 'confirmed') hadAccepted = true;
    const [cancelled] = await ctx.tx<BookingRow[]>`
      update app.bookings
      set status = 'cancelled', cancelled_by = 'driver', cancel_reason = coalesce(${reason ?? null}, cancel_reason),
          updated_at = ${now}::timestamptz
      where id = ${b.id}::uuid
      returning *`;
    const thread = await bookingThread(ctx, cancelled);
    await postSystem(ctx, thread.id, 'system.bookingCancelled', undefined, { name: trip.driver_id });
    emitBookingChanged(ctx, cancelled);
  }
  if (hadAccepted) await refreshDriverReliability(ctx, trip.driver_id);
  await postSystem(ctx, row.group_thread_id, 'system.tripCancelled', reason ? { reason } : undefined);
  await emitTripChanged(ctx, row.id);
  await ctx.tx`delete from app.trip_live where trip_id = ${row.id}::uuid`;
  return row;
}
