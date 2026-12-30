/**
 * Turns stored event refs (`EventRef`, backend/src/core/events.ts) into the contract's `ServiceEvent` for one
 * viewer, from the data as it is now (`realtime.poll`). A ref whose item the viewer may no longer see becomes
 * null and is dropped:
 * - report.upserted: the report is live (not removed or expired), its type is enabled, and the reporter is
 *   not blocked either way (own reports always); report.removed carries only the id and always passes;
 * - message.upserted / thread.upserted / typing: the viewer is in the thread; typing also needs no block
 *   either way with the person typing;
 * - booking.upserted: the viewer is the booking's rider or driver;
 * - trip.upserted: the viewer drives it or has a booking on it, or else the driver is not blocked either way;
 * - live.updated: the viewer is on the trip (driver or rider holding a seat);
 * - me.updated: the viewer's own account, unless deleted.
 *
 * `buildEvents` loads every kind in a batch: 200 refs cost a constant number of queries.
 */
import type { Booking, ChatMessage, ChatThread, HazardReport, ID, LiveTripState, ServiceEvent, Trip } from '@/services/types';

import type { RequestContext } from '../core/context';
import type { EventRef } from '../core/events';
import { buildBookings } from './bookings';
import { buildMessages, buildThreads } from './chat';
import { buildLiveTrips } from './live';
import { buildMe } from './people';
import { buildVisibleReports } from './reports';
import { uniqueIds } from './shared';
import { buildTrips } from './trips';

type RefOf<T extends EventRef['type']> = Extract<EventRef, { type: T }>;

function idsOf<T extends EventRef['type']>(refs: readonly EventRef[], type: T, pick: (ref: RefOf<T>) => ID): ID[] {
  return uniqueIds(refs.filter((r): r is RefOf<T> => r.type === type).map(pick));
}

function none<T>(): Promise<Map<ID, T>> {
  return Promise.resolve(new Map<ID, T>());
}

/** Lower-cased id of a stored ref (refs are JSON read back from `app.user_events`). */
function key(id: unknown): string {
  return typeof id === 'string' ? id.toLowerCase() : '';
}

/** Threads (of `threadIds`) the viewer is in. */
async function memberThreads(ctx: RequestContext, viewerId: ID, threadIds: ID[]): Promise<Set<ID>> {
  if (!threadIds.length) return new Set();
  const rows = await ctx.tx<{ thread_id: ID }[]>`
    select thread_id from app.thread_participants
    where user_id = ${viewerId}::uuid and thread_id = any(${threadIds}::uuid[])`;
  return new Set(rows.map((r) => r.thread_id));
}

/** Messages (of `messageIds`) in threads the viewer is in. */
async function memberMessages(ctx: RequestContext, viewerId: ID, messageIds: ID[]): Promise<Set<ID>> {
  if (!messageIds.length) return new Set();
  const rows = await ctx.tx<{ id: ID }[]>`
    select m.id from app.messages m
    join app.thread_participants p on p.thread_id = m.thread_id and p.user_id = ${viewerId}::uuid
    where m.id = any(${messageIds}::uuid[])`;
  return new Set(rows.map((r) => r.id));
}

/** Bookings (of `bookingIds`) the viewer is the rider or driver of. */
async function partyBookings(ctx: RequestContext, viewerId: ID, bookingIds: ID[]): Promise<Set<ID>> {
  if (!bookingIds.length) return new Set();
  const rows = await ctx.tx<{ id: ID }[]>`
    select id from app.bookings
    where id = any(${bookingIds}::uuid[]) and (rider_id = ${viewerId}::uuid or driver_id = ${viewerId}::uuid)`;
  return new Set(rows.map((r) => r.id));
}

/** Trips (of `tripIds`) the viewer may see: their own, ones they have a booking on, or a driver not blocked either way. */
async function visibleTrips(ctx: RequestContext, viewerId: ID, tripIds: ID[]): Promise<Set<ID>> {
  if (!tripIds.length) return new Set();
  const rows = await ctx.tx<{ id: ID }[]>`
    select t.id from app.trips t
    where t.id = any(${tripIds}::uuid[])
      and (
        t.driver_id = ${viewerId}::uuid
        or exists (select 1 from app.bookings b where b.trip_id = t.id and b.rider_id = ${viewerId}::uuid)
        or not exists (
          select 1 from app.user_blocks k
          where (k.blocker_id = t.driver_id and k.blocked_id = ${viewerId}::uuid)
             or (k.blocker_id = ${viewerId}::uuid and k.blocked_id = t.driver_id)
        )
      )`;
  return new Set(rows.map((r) => r.id));
}

/** `thread|user` pairs of typing refs the viewer may see (in the thread, no block either way). */
async function visibleTyping(ctx: RequestContext, viewerId: ID, refs: RefOf<'typing'>[]): Promise<Set<string>> {
  if (!refs.length) return new Set();
  const threadIds = uniqueIds(refs.map((r) => r.threadId));
  const userIds = uniqueIds(refs.map((r) => r.userId));
  const [member, blocks] = await Promise.all([
    memberThreads(ctx, viewerId, threadIds),
    ctx.tx<{ id: ID }[]>`
      select blocked_id as id from app.user_blocks where blocker_id = ${viewerId}::uuid and blocked_id = any(${userIds}::uuid[])
      union
      select blocker_id as id from app.user_blocks where blocked_id = ${viewerId}::uuid and blocker_id = any(${userIds}::uuid[])`,
  ]);
  const blocked = new Set(blocks.map((r) => r.id));
  const out = new Set<string>();
  for (const r of refs) {
    const threadId = key(r.threadId);
    const userId = key(r.userId);
    if (member.has(threadId) && !blocked.has(userId) && userId !== viewerId) out.add(`${threadId}|${userId}`);
  }
  return out;
}

/** Each ref as `viewerId` sees it now, in the same order; null where the viewer may no longer see the item. */
export async function buildEvents(ctx: RequestContext, viewerId: ID, refs: readonly EventRef[]): Promise<(ServiceEvent | null)[]> {
  const viewer = uniqueIds([viewerId])[0];
  if (!viewer) return refs.map(() => null);

  const reportIds = idsOf(refs, 'report.upserted', (r) => r.reportId);
  const messageIds = idsOf(refs, 'message.upserted', (r) => r.messageId);
  const threadIds = idsOf(refs, 'thread.upserted', (r) => r.threadId);
  const bookingIds = idsOf(refs, 'booking.upserted', (r) => r.bookingId);
  const tripIds = idsOf(refs, 'trip.upserted', (r) => r.tripId);
  const liveIds = idsOf(refs, 'live.updated', (r) => r.tripId);
  const typingRefs = refs.filter((r): r is RefOf<'typing'> => r.type === 'typing');
  const wantsMe = refs.some((r) => r.type === 'me.updated');

  const [okMessages, okThreads, okBookings, okTrips, okTyping] = await Promise.all([
    memberMessages(ctx, viewer, messageIds),
    memberThreads(ctx, viewer, threadIds),
    partyBookings(ctx, viewer, bookingIds),
    visibleTrips(ctx, viewer, tripIds),
    visibleTyping(ctx, viewer, typingRefs),
  ]);

  const [reports, messages, threads, bookings, trips, live, me] = await Promise.all([
    reportIds.length ? buildVisibleReports(ctx, viewer, reportIds) : none<HazardReport>(),
    okMessages.size ? buildMessages(ctx, viewer, okMessages) : none<ChatMessage>(),
    okThreads.size ? buildThreads(ctx, viewer, okThreads) : none<ChatThread>(),
    okBookings.size ? buildBookings(ctx, viewer, okBookings) : none<Booking>(),
    okTrips.size ? buildTrips(ctx, viewer, okTrips) : none<Trip>(),
    liveIds.length ? buildLiveTrips(ctx, viewer, liveIds) : none<LiveTripState>(),
    wantsMe ? buildMe(ctx, viewer) : Promise.resolve(null),
  ]);

  return refs.map((ref): ServiceEvent | null => {
    switch (ref.type) {
      case 'report.upserted': {
        const report = reports.get(key(ref.reportId));
        return report ? { type: 'report.upserted', report } : null;
      }
      case 'report.removed':
        return { type: 'report.removed', reportId: ref.reportId };
      case 'message.upserted': {
        const message = messages.get(key(ref.messageId));
        return message ? { type: 'message.upserted', message } : null;
      }
      case 'thread.upserted': {
        const thread = threads.get(key(ref.threadId));
        return thread ? { type: 'thread.upserted', thread } : null;
      }
      case 'typing':
        return okTyping.has(`${key(ref.threadId)}|${key(ref.userId)}`)
          ? { type: 'typing', threadId: ref.threadId, userId: ref.userId, isTyping: ref.isTyping }
          : null;
      case 'booking.upserted': {
        const booking = bookings.get(key(ref.bookingId));
        return booking ? { type: 'booking.upserted', booking } : null;
      }
      case 'trip.upserted': {
        const trip = trips.get(key(ref.tripId));
        return trip ? { type: 'trip.upserted', trip } : null;
      }
      case 'live.updated': {
        const state = live.get(key(ref.tripId));
        return state ? { type: 'live.updated', state } : null;
      }
      case 'me.updated':
        return me ? { type: 'me.updated', me } : null;
    }
  });
}

/** One ref as `viewerId` sees it now, or null when they may no longer see the item. */
export async function buildEvent(ctx: RequestContext, viewerId: ID, ref: EventRef): Promise<ServiceEvent | null> {
  const [event] = await buildEvents(ctx, viewerId, [ref]);
  return event ?? null;
}
