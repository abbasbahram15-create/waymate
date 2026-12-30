/**
 * Who hears about a change. Operations record WHAT changed (`EventRef`) for every user whose screens show the
 * item; `realtime.poll` builds each event for its reader later (backend/src/views/events.ts), so a ref sent
 * to someone who may not see the item is dropped there, never leaked.
 *
 * - thread / message: the thread's participants;
 * - booking: its rider and driver;
 * - trip: the driver and every rider with a booking on it (their bookings show the trip);
 * - live: the driver and riders holding a seat;
 * - me: the user.
 */
import type { ID } from '@/services/types';

import type { RequestContext } from '../core/context';
import { SEAT_HOLDING } from '../views/shared';

export async function threadAudience(ctx: RequestContext, threadId: ID): Promise<ID[]> {
  const rows = await ctx.tx<{ user_id: ID }[]>`
    select user_id from app.thread_participants where thread_id = ${threadId}::uuid order by joined_at, user_id`;
  return rows.map((r) => r.user_id);
}

export async function emitThreadChanged(ctx: RequestContext, threadId: ID): Promise<void> {
  ctx.emit(await threadAudience(ctx, threadId), { type: 'thread.upserted', threadId });
}

/** `message.upserted` for each message to every participant of the thread. */
export async function emitMessagesChanged(ctx: RequestContext, threadId: ID, messageIds: readonly ID[]): Promise<void> {
  if (!messageIds.length) return;
  const audience = await threadAudience(ctx, threadId);
  for (const messageId of messageIds) ctx.emit(audience, { type: 'message.upserted', messageId });
}

export function emitBookingChanged(ctx: RequestContext, booking: { id: ID; rider_id: ID; driver_id: ID }): void {
  ctx.emit([booking.rider_id, booking.driver_id], { type: 'booking.upserted', bookingId: booking.id });
}

export async function tripAudience(ctx: RequestContext, tripId: ID): Promise<ID[]> {
  const rows = await ctx.tx<{ id: ID }[]>`
    select driver_id as id from app.trips where id = ${tripId}::uuid
    union
    select rider_id as id from app.bookings where trip_id = ${tripId}::uuid`;
  return rows.map((r) => r.id);
}

export async function emitTripChanged(ctx: RequestContext, tripId: ID): Promise<void> {
  ctx.emit(await tripAudience(ctx, tripId), { type: 'trip.upserted', tripId });
}

export async function liveAudience(ctx: RequestContext, tripId: ID): Promise<ID[]> {
  const rows = await ctx.tx<{ id: ID }[]>`
    select driver_id as id from app.trips where id = ${tripId}::uuid
    union
    select rider_id as id from app.bookings where trip_id = ${tripId}::uuid and status = any(${[...SEAT_HOLDING]}::text[])`;
  return rows.map((r) => r.id);
}

export async function emitLiveChanged(ctx: RequestContext, tripId: ID): Promise<void> {
  ctx.emit(await liveAudience(ctx, tripId), { type: 'live.updated', tripId });
}

export function emitMeChanged(ctx: RequestContext, userId: ID): void {
  ctx.emit([userId], { type: 'me.updated' });
}
