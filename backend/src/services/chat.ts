/**
 * Chat (docs/BACKEND_PLAN.md §4 ChatService; behaviour reference: src/services/mock/chat.ts).
 *
 * - Only people in a thread can read it, write to it or mark it read: anyone else gets `not_found`.
 * - `send`: 20 messages / minute per user (retries with the same `clientId` are free and return the stored
 *   message), `blocked` either way in a direct chat, price offers only in a direct chat and only about an
 *   active booking of that pair (a newer offer replaces my pending ones).
 * - `respondToPriceOffer`: only the other person; answering the same way twice is harmless; accepting
 *   records the agreed price on the booking and posts `system.priceAgreed` (ops/offers.ts).
 * - `setTyping` stores nothing but the event for the other people in the thread; 60 signals (typing and
 *   stopped together) per user per minute, more are dropped silently.
 */
import { ServiceError } from '@/services/contracts';
import type { ChatMessage, ChatThread, ID } from '@/services/types';
import { parseInput, schemas } from '@/utils/validation';

import type { RequestContext } from '../core/context';
import { isUuid, requireUuid } from '../core/ids';
import { RATE_LIMITS, rateHit, rateLimit, rateRefund } from '../core/rate-limit';
import { acceptOffer, activeBookingBetween, addMessage, declineOffer, ensureDirectThread, markThreadRead, withdrawPendingOffers } from '../ops';
import type { ChatHandlers } from '../rpc/registry';
import {
  ACTIVE_BOOKING,
  blockedEitherWay,
  hiddenUserIds,
  buildThreads,
  type BookingRow,
  type MessageRow,
  messageViewsFromRows,
  type ThreadRow,
} from '../views';

const DEFAULT_PAGE = 50;
/** The inbox shows at most this many chats (newest first); the contract has no paging for it. */
const INBOX_LIMIT = 300;

const isActive = (b: Pick<BookingRow, 'status'>) => ACTIVE_BOOKING.includes(b.status);

/** The thread, if `viewerId` is in it; else `not_found`. */
async function memberThread(ctx: RequestContext, threadArg: unknown, viewerId: ID): Promise<ThreadRow> {
  const id = requireUuid(parseInput(schemas.id, threadArg), 'Chat');
  const [thread] = await ctx.tx<ThreadRow[]>`
    select t.id, t.kind, t.trip_id, t.booking_id, t.direct_key, t.created_at, t.updated_at
    from app.threads t
    join app.thread_participants p on p.thread_id = t.id and p.user_id = ${viewerId}::uuid
    where t.id = ${id}::uuid`;
  if (!thread) throw new ServiceError('not_found', 'No such chat');
  return thread;
}

/** The other person of a direct chat (undefined in a trip group). */
async function otherOf(ctx: RequestContext, thread: ThreadRow, viewerId: ID): Promise<ID | undefined> {
  if (thread.kind !== 'direct') return undefined;
  const [row] = await ctx.tx<{ user_id: ID }[]>`
    select user_id from app.thread_participants
    where thread_id = ${thread.id}::uuid and user_id <> ${viewerId}::uuid
    order by joined_at, user_id limit 1`;
  return row?.user_id;
}

async function messageViewOf(ctx: RequestContext, viewerId: ID, row: MessageRow): Promise<ChatMessage> {
  const [view] = await messageViewsFromRows(ctx, viewerId, [row]);
  return view;
}

async function threadViewOf(ctx: RequestContext, viewerId: ID, threadId: ID): Promise<ChatThread> {
  const view = (await buildThreads(ctx, viewerId, [threadId])).get(threadId);
  if (!view) throw new ServiceError('not_found', 'No such chat');
  return view;
}

/** The booking a price offer is about: the one named, else the chat's, else the pair's active one. */
async function offerBooking(ctx: RequestContext, thread: ThreadRow, meId: ID, otherId: ID, bookingId?: ID): Promise<BookingRow> {
  const named = (id: ID) => ctx.tx<BookingRow[]>`
    select * from app.bookings
    where id = ${id}::uuid
      and ((rider_id = ${meId}::uuid and driver_id = ${otherId}::uuid) or (rider_id = ${otherId}::uuid and driver_id = ${meId}::uuid))`;
  if (bookingId) {
    const [booking] = isUuid(bookingId) ? await named(bookingId.toLowerCase()) : [];
    if (!booking) {
      throw new ServiceError('invalid_input', 'The offer is not about a booking of this chat', {
        details: { field: 'priceOffer.bookingId' },
      });
    }
    if (!isActive(booking)) throw new ServiceError('conflict', 'This booking is no longer active');
    return booking;
  }
  if (thread.booking_id) {
    const [fromThread] = await named(thread.booking_id);
    if (fromThread && isActive(fromThread)) return fromThread;
  }
  const found = (await activeBookingBetween(ctx, meId, otherId)) ?? (await activeBookingBetween(ctx, otherId, meId));
  if (!found) throw new ServiceError('conflict', 'There is no active booking to make an offer about');
  return found;
}

export const chatHandlers: ChatHandlers = {
  listThreads: {
    auth: 'user',
    async run(ctx) {
      const me = ctx.requireViewer();
      // A chat that was opened but never used stays out of the inbox.
      const rows = await ctx.tx<{ id: ID }[]>`
        select t.id from app.threads t
        join app.thread_participants p on p.thread_id = t.id and p.user_id = ${me}::uuid
        where exists (select 1 from app.messages m where m.thread_id = t.id)
        order by t.updated_at desc, t.id desc
        limit ${INBOX_LIMIT}::int`;
      const views = await buildThreads(ctx, me, rows.map((r) => r.id));
      return (
        rows
          .map((r) => views.get(r.id))
          .filter((t): t is ChatThread => t !== undefined)
          // Blocking someone hides our direct chat (SPEC §7.5); `getThread` still opens it, marked blockedByMe.
          // Trip groups stay: other riders are in them too.
          .filter((t) => !(t.kind === 'direct' && t.blockedByMe))
          .filter((t) => t.lastMessage !== undefined)
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      );
    },
  },

  getThread: {
    auth: 'user',
    async run(ctx, threadId) {
      const me = ctx.requireViewer();
      const thread = await memberThread(ctx, threadId, me);
      return threadViewOf(ctx, me, thread.id);
    },
  },

  listMessages: {
    auth: 'user',
    async run(ctx, threadId, optsArg) {
      const me = ctx.requireViewer();
      const thread = await memberThread(ctx, threadId, me);
      const opts = parseInput(schemas.listMessages, optsArg) ?? {};
      const before = opts.before ?? null;
      const limit = opts.limit ?? DEFAULT_PAGE;
      // The newest page, oldest first. A page never splits messages written at the same instant (the
      // cursor is a time), so it can hold a few more than `limit`.
      const rows = await ctx.tx<MessageRow[]>`
        with page as (
          select created_at from app.messages
          where thread_id = ${thread.id}::uuid and (${before}::timestamptz is null or created_at < ${before}::timestamptz)
          order by created_at desc, seq desc
          limit ${limit}::int
        )
        select m.* from app.messages m
        where m.thread_id = ${thread.id}::uuid
          and (${before}::timestamptz is null or m.created_at < ${before}::timestamptz)
          and m.created_at >= (select min(created_at) from page)
        order by m.created_at, m.seq`;
      return messageViewsFromRows(ctx, me, rows);
    },
  },

  send: {
    auth: 'user',
    async run(ctx, threadId, inputArg) {
      const me = ctx.requireViewer();
      const thread = await memberThread(ctx, threadId, me);
      const data = parseInput(schemas.sendMessage, inputArg);
      // One send per person and chat at a time: a retry cannot overtake the message it repeats.
      await ctx.tx`select pg_advisory_xact_lock(hashtextextended(${`send:${thread.id}:${me}`}, 0))`;
      // Retries and double taps carry the same clientId: one message, and it costs nothing.
      const [duplicate] = await ctx.tx<MessageRow[]>`
        select * from app.messages
        where thread_id = ${thread.id}::uuid and sender_id = ${me}::uuid and client_id = ${data.clientId}`;
      if (duplicate) return messageViewOf(ctx, me, duplicate);

      const otherId = await otherOf(ctx, thread, me);
      if (otherId && (await blockedEitherWay(ctx, me, otherId))) {
        throw new ServiceError('blocked', 'You cannot message this person');
      }
      await rateLimit(ctx, `msg:${me}`, RATE_LIMITS.messages, 'Too many messages');

      let input: Parameters<typeof addMessage>[1];
      if (data.kind === 'text') {
        input = { threadId: thread.id, senderId: me, kind: 'text', text: data.text, clientId: data.clientId };
      } else if (data.kind === 'location') {
        input = {
          threadId: thread.id,
          senderId: me,
          kind: 'location',
          location: { label: data.location.label, location: data.location.location },
          clientId: data.clientId,
        };
      } else {
        if (!otherId) {
          throw new ServiceError('invalid_input', 'Price offers are made in a direct chat', { details: { field: 'kind' } });
        }
        const booking = await offerBooking(ctx, thread, me, otherId, data.priceOffer.bookingId);
        await withdrawPendingOffers(ctx, thread.id, me);
        input = {
          threadId: thread.id,
          senderId: me,
          kind: 'price_offer',
          priceOffer: {
            amount: data.priceOffer.amount,
            currency: data.priceOffer.currency,
            per: data.priceOffer.per,
            status: 'pending',
            bookingId: booking.id,
          },
          clientId: data.clientId,
        };
      }
      const { message, created } = await addMessage(ctx, input);
      if (!created) await rateRefund(ctx, `msg:${me}`);
      return messageViewOf(ctx, me, message);
    },
  },

  markRead: {
    auth: 'user',
    async run(ctx, threadId) {
      const me = ctx.requireViewer();
      const thread = await memberThread(ctx, threadId, me);
      await markThreadRead(ctx, thread.id, me);
    },
  },

  openDirectThread: {
    auth: 'user',
    async run(ctx, otherArg, contextArg) {
      const me = ctx.requireViewer();
      const otherId = parseInput(schemas.id, otherArg);
      const context = parseInput(schemas.directThreadContext, contextArg) ?? {};
      if (otherId === me) {
        throw new ServiceError('invalid_input', 'You cannot chat with yourself', { details: { field: 'otherUserId' } });
      }
      const other = requireUuid(otherId, 'User');
      const [user] = await ctx.tx<{ id: ID }[]>`select id from app.users where id = ${other}::uuid and deleted_at is null`;
      if (!user) throw new ServiceError('not_found', 'No such user');
      const [blocked] = await ctx.tx<{ blocked: boolean }[]>`
        select exists (select 1 from app.user_blocks where blocker_id = ${other}::uuid and blocked_id = ${me}::uuid) as blocked`;
      if (blocked?.blocked) throw new ServiceError('blocked', 'You cannot message this person');

      // Keep only context that belongs to this pair.
      const valid: { tripId?: ID; bookingId?: ID } = {};
      if (context.bookingId && isUuid(context.bookingId)) {
        const [booking] = await ctx.tx<{ id: ID; trip_id: ID }[]>`
          select id, trip_id from app.bookings
          where id = ${context.bookingId.toLowerCase()}::uuid
            and ((rider_id = ${me}::uuid and driver_id = ${other}::uuid) or (rider_id = ${other}::uuid and driver_id = ${me}::uuid))`;
        if (booking) {
          valid.bookingId = booking.id;
          valid.tripId = booking.trip_id;
        }
      }
      if (context.tripId && !valid.tripId && isUuid(context.tripId)) {
        const [trip] = await ctx.tx<{ id: ID }[]>`
          select id from app.trips
          where id = ${context.tripId.toLowerCase()}::uuid and driver_id in (${me}::uuid, ${other}::uuid)`;
        if (trip) valid.tripId = trip.id;
      }
      const thread = await ensureDirectThread(ctx, me, other, valid);
      return threadViewOf(ctx, me, thread.id);
    },
  },

  respondToPriceOffer: {
    auth: 'user',
    async run(ctx, messageArg, acceptArg) {
      const me = ctx.requireViewer();
      const messageId = requireUuid(parseInput(schemas.id, messageArg), 'Offer');
      if (typeof acceptArg !== 'boolean') {
        throw new ServiceError('invalid_input', 'Invalid accept', { details: { field: 'accept' } });
      }
      const accept = acceptArg;
      const [row] = await ctx.tx<MessageRow[]>`
        select m.* from app.messages m
        join app.thread_participants p on p.thread_id = m.thread_id and p.user_id = ${me}::uuid
        where m.id = ${messageId}::uuid and m.kind = 'price_offer'`;
      if (!row) throw new ServiceError('not_found', 'No such offer');
      if (row.sender_id === me) throw new ServiceError('forbidden', 'You cannot answer your own offer');
      const [thread] = await ctx.tx<ThreadRow[]>`
        select id, kind, trip_id, booking_id, direct_key, created_at, updated_at from app.threads where id = ${row.thread_id}::uuid`;
      const otherId = thread ? await otherOf(ctx, thread, me) : undefined;
      if (otherId && (await blockedEitherWay(ctx, me, otherId))) {
        throw new ServiceError('blocked', 'You cannot message this person');
      }
      const answered = accept ? 'accepted' : 'declined';
      const sameAnswer = async (): Promise<ChatMessage | null> => {
        const [current] = await ctx.tx<MessageRow[]>`select * from app.messages where id = ${messageId}::uuid`;
        return current?.price_offer?.status === answered ? messageViewOf(ctx, me, current) : null;
      };
      const status = row.price_offer?.status;
      if (status !== 'pending') {
        // Answering the same way again changes nothing; changing the answer is refused.
        const same = await sameAnswer();
        if (same) return same;
        throw new ServiceError('conflict', 'This offer was already answered');
      }
      const bookingId = typeof row.price_offer?.bookingId === 'string' ? row.price_offer.bookingId : undefined;
      if (bookingId) {
        const [booking] = await ctx.tx<Pick<BookingRow, 'status'>[]>`select status from app.bookings where id = ${bookingId}::uuid`;
        if (booking && !isActive(booking)) throw new ServiceError('conflict', 'This booking is no longer active');
      }
      let updated: MessageRow;
      try {
        updated = accept ? await acceptOffer(ctx, messageId) : await declineOffer(ctx, messageId);
      } catch (e) {
        // Two answers at once: the other one won; if it said the same, so be it.
        if (e instanceof ServiceError && e.code === 'conflict') {
          const same = await sameAnswer();
          if (same) return same;
        }
        throw e;
      }
      return messageViewOf(ctx, me, updated);
    },
  },

  setTyping: {
    auth: 'user',
    async run(ctx, threadId, isTypingArg) {
      const me = ctx.requireViewer();
      const thread = await memberThread(ctx, threadId, me);
      if (typeof isTypingArg !== 'boolean') {
        throw new ServiceError('invalid_input', 'Invalid isTyping', { details: { field: 'isTyping' } });
      }
      // Only the event is kept. Every signal writes a row for each other person in the chat, so "typing" and
      // "stopped" share one limit. Over it they are dropped silently: clients time a typing signal out by themselves.
      if (!(await rateHit(ctx, `typing:${me}`, RATE_LIMITS.typing)).ok) return;
      const others = await ctx.tx<{ user_id: ID }[]>`
        select user_id from app.thread_participants where thread_id = ${thread.id}::uuid and user_id <> ${me}::uuid`;
      const hidden = await hiddenUserIds(ctx, me);
      const audience = others.map((o) => o.user_id).filter((id) => !hidden.has(id));
      ctx.emit(audience, { type: 'typing', threadId: thread.id, userId: me, isTyping: isTypingArg });
    },
  },
};

