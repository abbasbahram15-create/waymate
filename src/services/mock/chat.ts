/**
 * Chat for the demo backend: direct and trip-group threads, price offers, read receipts.
 * Messages are validated and sanitised (schemas), de-duplicated by `clientId` and rate limited
 * (20 / minute). Simulated people answer through `ctx.hooks.messageSent` (see simulation.ts).
 */
import { parseInput, schemas } from '@/utils/validation';

import { type ChatService, ServiceError } from '../contracts';
import type { ID } from '../types';
import type { MockContext } from './context';
import type { BookingRecord, MessageRecord, ThreadRecord, UserRecord } from './db';
import {
  acceptOffer,
  activeBookingBetween,
  addMessage,
  declineOffer,
  emitMessage,
  ensureDirectThread,
  markThreadRead,
} from './ops';
import { messageView, threadMessages, threadView } from './views';

const DEFAULT_PAGE = 50;

function myThread(ctx: MockContext, threadId: unknown, meId: ID): ThreadRecord {
  const id = parseInput(schemas.id, threadId);
  const thread = ctx.db.threads[id];
  if (!thread || !thread.participantIds.includes(meId)) throw new ServiceError('not_found', 'No such chat');
  return thread;
}

function otherOf(thread: ThreadRecord, meId: ID): ID | undefined {
  return thread.kind === 'direct' ? thread.participantIds.find((id) => id !== meId) : undefined;
}

/** Either side blocked the other. */
function blockedBetween(me: UserRecord, other: UserRecord | undefined): boolean {
  return Boolean(other && (me.blocked.includes(other.id) || other.blocked.includes(me.id)));
}

const isActive = (b: BookingRecord) => b.status === 'requested' || b.status === 'confirmed';

/** The booking a price offer is about: the one named, else the thread's, else the pair's active one. */
function offerBooking(ctx: MockContext, thread: ThreadRecord, meId: ID, otherId: ID, bookingId?: ID): BookingRecord | undefined {
  const between = (b: BookingRecord) =>
    (b.riderId === meId && b.driverId === otherId) || (b.riderId === otherId && b.driverId === meId);
  if (bookingId) {
    const b = ctx.db.bookings[bookingId];
    if (!b || !between(b)) {
      throw new ServiceError('invalid_input', 'The offer is not about a booking of this chat', {
        details: { field: 'priceOffer.bookingId' },
      });
    }
    if (!isActive(b)) throw new ServiceError('conflict', 'This booking is no longer active');
    return b;
  }
  const fromThread = thread.bookingId ? ctx.db.bookings[thread.bookingId] : undefined;
  if (fromThread && between(fromThread) && isActive(fromThread)) return fromThread;
  return activeBookingBetween(ctx, meId, otherId) ?? activeBookingBetween(ctx, otherId, meId);
}

/** A newer offer replaces my earlier pending ones in the same chat. */
function withdrawPendingOffers(ctx: MockContext, thread: ThreadRecord, senderId: ID): void {
  for (const m of threadMessages(ctx, thread.id)) {
    if (m.senderId === senderId && m.priceOffer?.status === 'pending') {
      m.priceOffer.status = 'withdrawn';
      m.priceOffer.respondedAt = ctx.nowIso();
      emitMessage(ctx, m);
    }
  }
}

export function createChatService(ctx: MockContext): ChatService {
  return {
    listThreads: () =>
      ctx.call('chat.listThreads', () => {
        const me = ctx.requireUser();
        return Object.values(ctx.db.threads)
          .filter((t) => t.participantIds.includes(me.id))
          // Blocking someone hides our direct chat (SPEC §7.5); `getThread` still opens it, marked blockedByMe.
          // Trip groups stay: other riders are in them too.
          .filter((t) => !(t.kind === 'direct' && me.blocked.includes(otherOf(t, me.id) ?? '')))
          .map((t) => threadView(ctx, t, me.id))
          // A chat that was opened but never used stays out of the inbox.
          .filter((t) => t.lastMessage !== undefined)
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      }),

    getThread: (threadId) =>
      ctx.call('chat.getThread', () => {
        const me = ctx.requireUser();
        return threadView(ctx, myThread(ctx, threadId, me.id), me.id);
      }),

    listMessages: (threadId, opts) =>
      ctx.call('chat.listMessages', () => {
        const me = ctx.requireUser();
        const thread = myThread(ctx, threadId, me.id);
        const o = parseInput(schemas.listMessages, opts) ?? {};
        const before = o.before ? Date.parse(o.before) : Infinity;
        const all = threadMessages(ctx, thread.id).filter((m) => Date.parse(m.createdAt) < before);
        // The newest page, oldest first.
        return all.slice(-(o.limit ?? DEFAULT_PAGE)).map((m) => messageView(ctx, m, me.id));
      }),

    send: (threadId, input) =>
      ctx.call('chat.send', () => {
        const me = ctx.requireUser();
        const thread = myThread(ctx, threadId, me.id);
        const data = parseInput(schemas.sendMessage, input);
        // Retries and double taps carry the same clientId: one message.
        const duplicate = threadMessages(ctx, thread.id).find((m) => m.senderId === me.id && m.clientId === data.clientId);
        if (duplicate) return messageView(ctx, duplicate, me.id);
        const otherId = otherOf(thread, me.id);
        if (otherId && blockedBetween(me, ctx.user(otherId))) {
          throw new ServiceError('blocked', 'You cannot message this person');
        }
        const limit = ctx.limits.messages.hit(me.id, ctx.now());
        if (!limit.ok) throw new ServiceError('rate_limited', 'Too many messages', { retryAfterS: limit.retryAfterS });
        let record: Omit<MessageRecord, 'id' | 'createdAt'>;
        if (data.kind === 'text') {
          record = { threadId: thread.id, senderId: me.id, kind: 'text', text: data.text, clientId: data.clientId };
        } else if (data.kind === 'location') {
          record = {
            threadId: thread.id,
            senderId: me.id,
            kind: 'location',
            location: { label: data.location.label, location: { ...data.location.location } },
            clientId: data.clientId,
          };
        } else {
          if (!otherId) {
            throw new ServiceError('invalid_input', 'Price offers are made in a direct chat', { details: { field: 'kind' } });
          }
          const booking = offerBooking(ctx, thread, me.id, otherId, data.priceOffer.bookingId);
          withdrawPendingOffers(ctx, thread, me.id);
          record = {
            threadId: thread.id,
            senderId: me.id,
            kind: 'price_offer',
            priceOffer: {
              amount: data.priceOffer.amount,
              currency: data.priceOffer.currency,
              per: data.priceOffer.per,
              status: 'pending',
              bookingId: booking?.id,
            },
            clientId: data.clientId,
          };
        }
        const message = addMessage(ctx, record);
        ctx.touchContent();
        ctx.hooks.messageSent(message.id);
        return messageView(ctx, message, me.id);
      }),

    markRead: (threadId) =>
      ctx.call(
        'chat.markRead',
        () => {
          const me = ctx.requireUser();
          markThreadRead(ctx, myThread(ctx, threadId, me.id), me.id);
        },
        { latency: false },
      ),

    openDirectThread: (otherUserId, context) =>
      ctx.call('chat.openDirectThread', () => {
        const me = ctx.requireUser();
        const otherId = parseInput(schemas.id, otherUserId);
        const c = parseInput(schemas.directThreadContext, context) ?? {};
        if (otherId === me.id) {
          throw new ServiceError('invalid_input', 'You cannot chat with yourself', { details: { field: 'otherUserId' } });
        }
        const other = ctx.user(otherId);
        if (!other) throw new ServiceError('not_found', 'No such user');
        if (other.blocked.includes(me.id)) throw new ServiceError('blocked', 'You cannot message this person');
        // Keep only context that belongs to this pair.
        const valid: { tripId?: ID; bookingId?: ID } = {};
        const b = c.bookingId ? ctx.db.bookings[c.bookingId] : undefined;
        if (b && ((b.riderId === me.id && b.driverId === otherId) || (b.riderId === otherId && b.driverId === me.id))) {
          valid.bookingId = b.id;
          valid.tripId = b.tripId;
        }
        const trip = c.tripId && !valid.tripId ? ctx.db.trips[c.tripId] : undefined;
        if (trip && (trip.driverId === otherId || trip.driverId === me.id)) valid.tripId = trip.id;
        const thread = ensureDirectThread(ctx, me.id, otherId, valid);
        ctx.touchContent();
        return threadView(ctx, thread, me.id);
      }),

    respondToPriceOffer: (messageId, accept) =>
      ctx.call('chat.respondToPriceOffer', () => {
        const me = ctx.requireUser();
        const id = parseInput(schemas.id, messageId);
        if (typeof accept !== 'boolean') {
          throw new ServiceError('invalid_input', 'Invalid accept', { details: { field: 'accept' } });
        }
        const message = ctx.db.messages[id];
        const thread = message ? ctx.db.threads[message.threadId] : undefined;
        if (!message?.priceOffer || !thread || !thread.participantIds.includes(me.id)) {
          throw new ServiceError('not_found', 'No such offer');
        }
        if (message.senderId === me.id) throw new ServiceError('forbidden', 'You cannot answer your own offer');
        const otherId = otherOf(thread, me.id);
        if (otherId && blockedBetween(me, ctx.user(otherId))) {
          throw new ServiceError('blocked', 'You cannot message this person');
        }
        const offer = message.priceOffer;
        if (offer.status !== 'pending') {
          if ((accept && offer.status === 'accepted') || (!accept && offer.status === 'declined')) {
            return messageView(ctx, message, me.id);
          }
          throw new ServiceError('conflict', 'This offer was already answered');
        }
        const booking = offer.bookingId ? ctx.db.bookings[offer.bookingId] : undefined;
        if (booking && !isActive(booking)) throw new ServiceError('conflict', 'This booking is no longer active');
        if (accept) acceptOffer(ctx, message);
        else declineOffer(ctx, message);
        ctx.touchContent();
        return messageView(ctx, message, me.id);
      }),

    setTyping: () => {
      // Only simulated people chat with the demo user, and they do not need my typing state.
    },
  };
}
