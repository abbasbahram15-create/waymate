/**
 * Write operations shared by the services, the simulation and the demo controls: threads, messages,
 * booking and trip state changes, reputation. Each one emits the matching realtime events for the
 * signed-in viewer (the only client of the demo backend).
 */
import { newId } from '@/utils/id';

import type { AgreedPrice, ID, PriceOffer } from '../types';
import type { MockContext } from './context';
import type { BookingRecord, MessageRecord, ThreadRecord, TripRecord } from './db';
import {
  bookingView,
  meView,
  messageView,
  SEAT_HOLDING,
  threadMessages,
  threadView,
  tripView,
} from './views';

/** System chat messages (ARCHITECTURE §10.2); the chat UI translates them as `chat:<key>`. */
export type SystemMessageKey =
  | 'system.bookingRequested'
  | 'system.bookingConfirmed'
  | 'system.bookingDeclined'
  | 'system.bookingCancelled'
  | 'system.riderJoined'
  | 'system.riderLeft'
  | 'system.tripStarted'
  | 'system.tripCompleted'
  | 'system.tripCancelled'
  | 'system.priceAgreed'
  | 'system.pickedUp';

// --- events -----------------------------------------------------------------------------------

export function emitMe(ctx: MockContext, userId: ID): void {
  const user = ctx.user(userId);
  if (user && userId === ctx.userId) ctx.emit({ type: 'me.updated', me: meView(ctx, user) });
}

export function emitThread(ctx: MockContext, thread: ThreadRecord): void {
  if (ctx.userId && thread.participantIds.includes(ctx.userId)) {
    ctx.emit({ type: 'thread.upserted', thread: threadView(ctx, thread, ctx.userId) });
  }
}

export function emitMessage(ctx: MockContext, message: MessageRecord): void {
  const thread = ctx.db.threads[message.threadId];
  if (thread && ctx.userId && thread.participantIds.includes(ctx.userId)) {
    ctx.emit({ type: 'message.upserted', message: messageView(ctx, message, ctx.userId) });
  }
}

export function emitBooking(ctx: MockContext, booking: BookingRecord): void {
  if (ctx.userId && (booking.riderId === ctx.userId || booking.driverId === ctx.userId)) {
    ctx.emit({ type: 'booking.upserted', booking: bookingView(ctx, booking, ctx.userId) });
  }
}

export function emitTrip(ctx: MockContext, trip: TripRecord): void {
  ctx.emit({ type: 'trip.upserted', trip: tripView(ctx, trip, ctx.userId) });
}

// --- threads & messages -----------------------------------------------------------------------

export function findDirectThread(ctx: MockContext, a: ID, b: ID): ThreadRecord | undefined {
  return Object.values(ctx.db.threads).find(
    (t) => t.kind === 'direct' && t.participantIds.length === 2 && t.participantIds.includes(a) && t.participantIds.includes(b),
  );
}

export function ensureDirectThread(
  ctx: MockContext,
  a: ID,
  b: ID,
  context: { tripId?: ID; bookingId?: ID } = {},
): ThreadRecord {
  let thread = findDirectThread(ctx, a, b);
  if (!thread) {
    const now = ctx.nowIso();
    thread = { id: newId('th'), kind: 'direct', participantIds: [a, b], createdAt: now, updatedAt: now, lastReadAt: {} };
    ctx.db.threads[thread.id] = thread;
  }
  if (context.tripId) thread.tripId = context.tripId;
  if (context.bookingId) thread.bookingId = context.bookingId;
  ctx.persist();
  return thread;
}

/** The trip's group chat (driver + riders holding a seat). */
export function ensureGroupThread(ctx: MockContext, trip: TripRecord, id: ID = newId('th')): ThreadRecord {
  const existing = trip.groupThreadId ? ctx.db.threads[trip.groupThreadId] : undefined;
  if (existing) return existing;
  const now = ctx.nowIso();
  const riders = Object.values(ctx.db.bookings)
    .filter((b) => b.tripId === trip.id && SEAT_HOLDING.includes(b.status))
    .map((b) => b.riderId);
  const thread: ThreadRecord = {
    id,
    kind: 'trip_group',
    participantIds: [...new Set([trip.driverId, ...riders])],
    tripId: trip.id,
    createdAt: now,
    updatedAt: now,
    lastReadAt: {},
  };
  ctx.db.threads[thread.id] = thread;
  trip.groupThreadId = thread.id;
  ctx.persist();
  return thread;
}

/** Stores a message, bumps its thread and emits both. The sender has read everything up to it. */
export function addMessage(
  ctx: MockContext,
  input: Omit<MessageRecord, 'id' | 'createdAt'> & { createdAt?: string },
): MessageRecord {
  const message: MessageRecord = { ...input, id: newId('msg'), createdAt: input.createdAt ?? ctx.nowIso() };
  ctx.db.messages[message.id] = message;
  const thread = ctx.db.threads[message.threadId];
  if (thread) {
    if (Date.parse(message.createdAt) >= Date.parse(thread.updatedAt)) thread.updatedAt = message.createdAt;
    if (message.senderId !== 'system') thread.lastReadAt[message.senderId] = message.createdAt;
    emitMessage(ctx, message);
    emitThread(ctx, thread);
  }
  ctx.persist();
  return message;
}

export function postSystem(
  ctx: MockContext,
  threadId: ID | undefined,
  key: SystemMessageKey,
  params?: Record<string, string | number>,
  userParams?: Record<string, ID>,
): MessageRecord | undefined {
  if (!threadId || !ctx.db.threads[threadId]) return undefined;
  return addMessage(ctx, {
    threadId,
    senderId: 'system',
    kind: 'system',
    systemKey: key,
    systemParams: params,
    systemUserParams: userParams,
  });
}

/** Marks everything in the thread read for `userId`; my messages that became read are re-emitted. */
export function markThreadRead(ctx: MockContext, thread: ThreadRecord, userId: ID): void {
  const before = Date.parse(thread.lastReadAt[userId] ?? '1970-01-01T00:00:00Z');
  const now = ctx.nowIso();
  thread.lastReadAt[userId] = now;
  ctx.persist();
  if (userId === ctx.userId) {
    emitThread(ctx, thread);
    return;
  }
  // Someone else read: my messages they had not read yet now show as read.
  for (const m of threadMessages(ctx, thread.id)) {
    if (m.senderId === ctx.userId && Date.parse(m.createdAt) > before) emitMessage(ctx, m);
  }
}

// --- bookings & trips -------------------------------------------------------------------------

function touchBooking(ctx: MockContext, booking: BookingRecord): void {
  booking.updatedAt = ctx.nowIso();
  ctx.persist();
}

/** The direct thread of a booking (created when the booking was requested). */
export function bookingThread(ctx: MockContext, booking: BookingRecord): ThreadRecord {
  const existing = booking.threadId ? ctx.db.threads[booking.threadId] : undefined;
  if (existing) return existing;
  const thread = ensureDirectThread(ctx, booking.riderId, booking.driverId, {
    tripId: booking.tripId,
    bookingId: booking.id,
  });
  booking.threadId = thread.id;
  return thread;
}

/** requested → confirmed. The caller checked permissions and seats. */
export function confirmBooking(ctx: MockContext, booking: BookingRecord): void {
  const trip = ctx.db.trips[booking.tripId];
  booking.status = 'confirmed';
  booking.decisionDueAt = undefined;
  touchBooking(ctx, booking);
  const direct = bookingThread(ctx, booking);
  postSystem(ctx, direct.id, 'system.bookingConfirmed', undefined, { name: booking.driverId });
  if (trip) {
    const group = ensureGroupThread(ctx, trip);
    if (!group.participantIds.includes(booking.riderId)) group.participantIds.push(booking.riderId);
    postSystem(ctx, group.id, 'system.riderJoined', undefined, { name: booking.riderId });
    emitTrip(ctx, trip);
  }
  emitBooking(ctx, booking);
}

/** requested → declined. */
export function declineBooking(ctx: MockContext, booking: BookingRecord, reason?: string): void {
  booking.status = 'declined';
  booking.decisionDueAt = undefined;
  if (reason) booking.cancelReason = reason;
  touchBooking(ctx, booking);
  postSystem(ctx, bookingThread(ctx, booking).id, 'system.bookingDeclined', undefined, { name: booking.driverId });
  emitBooking(ctx, booking);
}

/** requested/confirmed → cancelled, by the rider or the driver. Frees the seats. */
export function cancelBookingRecord(ctx: MockContext, booking: BookingRecord, by: 'rider' | 'driver', reason?: string): void {
  const wasConfirmed = booking.status === 'confirmed';
  booking.status = 'cancelled';
  booking.cancelledBy = by;
  booking.decisionDueAt = undefined;
  if (reason) booking.cancelReason = reason;
  touchBooking(ctx, booking);
  const canceller = by === 'rider' ? booking.riderId : booking.driverId;
  postSystem(ctx, bookingThread(ctx, booking).id, 'system.bookingCancelled', undefined, { name: canceller });
  const trip = ctx.db.trips[booking.tripId];
  if (trip && wasConfirmed) {
    const group = trip.groupThreadId ? ctx.db.threads[trip.groupThreadId] : undefined;
    if (group) {
      postSystem(ctx, group.id, 'system.riderLeft', undefined, { name: booking.riderId });
      const stillOnTrip = Object.values(ctx.db.bookings).some(
        (b) => b.tripId === trip.id && b.riderId === booking.riderId && b.id !== booking.id && SEAT_HOLDING.includes(b.status),
      );
      if (!stillOnTrip) group.participantIds = group.participantIds.filter((id) => id !== booking.riderId);
      emitThread(ctx, group);
    }
    emitTrip(ctx, trip);
  }
  emitBooking(ctx, booking);
}

export function startTripRecord(ctx: MockContext, trip: TripRecord): void {
  trip.status = 'in_progress';
  trip.startedAt = ctx.nowIso();
  ctx.persist();
  postSystem(ctx, trip.groupThreadId, 'system.tripStarted');
  emitTrip(ctx, trip);
}

export function pickUpRecord(ctx: MockContext, booking: BookingRecord): void {
  booking.pickedUpAt = ctx.nowIso();
  touchBooking(ctx, booking);
  const trip = ctx.db.trips[booking.tripId];
  postSystem(ctx, trip?.groupThreadId, 'system.pickedUp', undefined, { name: booking.riderId });
  emitBooking(ctx, booking);
}

export function completeTripRecord(ctx: MockContext, trip: TripRecord): void {
  trip.status = 'completed';
  trip.completedAt = ctx.nowIso();
  const driver = ctx.db.drivers[trip.driverId];
  if (driver) driver.completedTrips += 1;
  ctx.persist();
  for (const b of Object.values(ctx.db.bookings)) {
    if (b.tripId !== trip.id) continue;
    if (b.status === 'confirmed') {
      b.status = 'completed';
      touchBooking(ctx, b);
      emitBooking(ctx, b);
    } else if (b.status === 'requested') {
      cancelBookingRecord(ctx, b, 'driver');
    }
  }
  postSystem(ctx, trip.groupThreadId, 'system.tripCompleted');
  emitTrip(ctx, trip);
}

export function cancelTripRecord(ctx: MockContext, trip: TripRecord, reason?: string): void {
  trip.status = 'cancelled';
  if (reason) trip.cancelReason = reason;
  ctx.persist();
  for (const b of Object.values(ctx.db.bookings)) {
    if (b.tripId === trip.id && (b.status === 'requested' || b.status === 'confirmed')) {
      b.status = 'cancelled';
      b.cancelledBy = 'driver';
      b.decisionDueAt = undefined;
      if (reason) b.cancelReason = reason;
      touchBooking(ctx, b);
      postSystem(ctx, bookingThread(ctx, b).id, 'system.bookingCancelled', undefined, { name: trip.driverId });
      emitBooking(ctx, b);
    }
  }
  postSystem(ctx, trip.groupThreadId, 'system.tripCancelled', reason ? { reason } : undefined);
  emitTrip(ctx, trip);
}

/** Latest requested/confirmed booking between a rider and a driver. */
export function activeBookingBetween(ctx: MockContext, riderId: ID, driverId: ID): BookingRecord | undefined {
  return Object.values(ctx.db.bookings)
    .filter((b) => b.riderId === riderId && b.driverId === driverId && (b.status === 'requested' || b.status === 'confirmed'))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
}

// --- price offers -----------------------------------------------------------------------------

/** Accepts a pending offer: records the agreed price on its booking and posts `system.priceAgreed`. */
export function acceptOffer(ctx: MockContext, message: MessageRecord): void {
  const offer = message.priceOffer as PriceOffer;
  const now = ctx.nowIso();
  offer.status = 'accepted';
  offer.respondedAt = now;
  ctx.persist();
  emitMessage(ctx, message);
  // Other pending offers in the thread are no longer relevant.
  for (const m of threadMessages(ctx, message.threadId)) {
    if (m.id !== message.id && m.priceOffer?.status === 'pending') {
      m.priceOffer.status = 'withdrawn';
      m.priceOffer.respondedAt = now;
      emitMessage(ctx, m);
    }
  }
  const booking = offer.bookingId ? ctx.db.bookings[offer.bookingId] : undefined;
  if (booking) {
    const agreed: AgreedPrice = { amount: offer.amount, currency: offer.currency, per: offer.per, agreedAt: now };
    booking.agreedPrice = agreed;
    touchBooking(ctx, booking);
    emitBooking(ctx, booking);
  }
  postSystem(ctx, message.threadId, 'system.priceAgreed', { amount: offer.amount, per: offer.per, currency: offer.currency });
}

export function declineOffer(ctx: MockContext, message: MessageRecord): void {
  const offer = message.priceOffer as PriceOffer;
  offer.status = 'declined';
  offer.respondedAt = ctx.nowIso();
  ctx.persist();
  emitMessage(ctx, message);
}

// --- reputation -------------------------------------------------------------------------------

export function addReputation(ctx: MockContext, userId: ID, points: number): void {
  const user = ctx.user(userId);
  if (!user) return;
  user.reputation = Math.max(0, user.reputation + points);
  ctx.persist();
  emitMe(ctx, userId);
}
