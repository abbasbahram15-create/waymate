/**
 * Price offers in a direct chat (`acceptOffer`, `declineOffer` from src/services/mock/ops.ts, and
 * `withdrawPendingOffers` from src/services/mock/chat.ts). Agreeing on a price only records it on the
 * booking (`agreed_price`): the app never handles money.
 *
 * Offers of one thread are locked in id order before any changes, so two answers at once cannot both win.
 */
import type { ID } from '@/services/types';

import type { RequestContext } from '../core/context';
import { ServiceError } from '../core/errors';
import { priceOfferView } from '../views/chat';
import type { BookingRow, MessageRow } from '../views/rows';
import { ACTIVE_BOOKING } from '../views/shared';
import { lockBooking } from './bookings';
import { emitBookingChanged, emitMessagesChanged } from './emit';
import { postSystem } from './threads';

/** Locks the thread's pending offers (id order) and returns the offer message, locked too. */
async function lockOffer(ctx: RequestContext, messageId: ID): Promise<MessageRow> {
  const [ref] = await ctx.tx<{ thread_id: ID }[]>`
    select thread_id from app.messages where id = ${messageId}::uuid and kind = 'price_offer'`;
  if (!ref) throw new ServiceError('not_found', 'No such offer');
  await ctx.tx`
    select id from app.messages
    where thread_id = ${ref.thread_id}::uuid and kind = 'price_offer' and price_offer ->> 'status' = 'pending'
    order by id
    for update`;
  const [message] = await ctx.tx<MessageRow[]>`select * from app.messages where id = ${messageId}::uuid for update`;
  if (!message) throw new ServiceError('not_found', 'No such offer');
  return message;
}

async function setOfferStatus(
  ctx: RequestContext,
  messageId: ID,
  status: 'accepted' | 'declined',
): Promise<MessageRow> {
  const [row] = await ctx.tx<MessageRow[]>`
    update app.messages
    set price_offer = price_offer || ${ctx.tx.json({ status, respondedAt: ctx.nowIso() })}::jsonb
    where id = ${messageId}::uuid and price_offer ->> 'status' = 'pending'
    returning *`;
  if (!row) throw new ServiceError('conflict', 'This offer was already answered');
  return row;
}

/**
 * Accepts a pending offer: the other pending offers of the chat are withdrawn, the offer's booking (if still
 * requested or confirmed, else `conflict`) records the agreed price, and `system.priceAgreed` is posted.
 * The handler checks that the viewer may answer (not the sender, in the chat, not blocked).
 */
export async function acceptOffer(ctx: RequestContext, messageId: ID): Promise<MessageRow> {
  const message = await lockOffer(ctx, messageId);
  const offer = priceOfferView(message.price_offer);
  if (!offer || offer.status !== 'pending') throw new ServiceError('conflict', 'This offer was already answered');
  let booking: BookingRow | null = null;
  if (offer.bookingId) {
    booking = (await lockBooking(ctx, offer.bookingId))?.booking ?? null;
    if (booking && !ACTIVE_BOOKING.includes(booking.status)) {
      throw new ServiceError('conflict', 'This booking is no longer active');
    }
  }
  const now = ctx.nowIso();
  const accepted = await setOfferStatus(ctx, message.id, 'accepted');
  const withdrawn = await ctx.tx<{ id: ID }[]>`
    update app.messages
    set price_offer = price_offer || ${ctx.tx.json({ status: 'withdrawn', respondedAt: now })}::jsonb
    where thread_id = ${message.thread_id}::uuid and id <> ${message.id}::uuid and kind = 'price_offer'
      and price_offer ->> 'status' = 'pending'
    returning id`;
  await emitMessagesChanged(ctx, message.thread_id, [accepted.id, ...withdrawn.map((m) => m.id)]);
  if (booking) {
    const agreed = { amount: offer.amount, currency: offer.currency, per: offer.per, agreedAt: now };
    const [row] = await ctx.tx<BookingRow[]>`
      update app.bookings set agreed_price = ${ctx.tx.json(agreed)}::jsonb, updated_at = ${now}::timestamptz
      where id = ${booking.id}::uuid
      returning *`;
    emitBookingChanged(ctx, row);
  }
  await postSystem(ctx, message.thread_id, 'system.priceAgreed', { amount: offer.amount, per: offer.per, currency: offer.currency });
  return accepted;
}

/** Declines a pending offer. */
export async function declineOffer(ctx: RequestContext, messageId: ID): Promise<MessageRow> {
  const message = await lockOffer(ctx, messageId);
  if (priceOfferView(message.price_offer)?.status !== 'pending') {
    throw new ServiceError('conflict', 'This offer was already answered');
  }
  const declined = await setOfferStatus(ctx, message.id, 'declined');
  await emitMessagesChanged(ctx, message.thread_id, [declined.id]);
  return declined;
}

/** A newer offer replaces the sender's earlier pending ones in the same chat. Returns the withdrawn ids. */
export async function withdrawPendingOffers(ctx: RequestContext, threadId: ID, senderId: ID): Promise<ID[]> {
  await ctx.tx`
    select id from app.messages
    where thread_id = ${threadId}::uuid and kind = 'price_offer' and price_offer ->> 'status' = 'pending'
    order by id
    for update`;
  const rows = await ctx.tx<{ id: ID }[]>`
    update app.messages
    set price_offer = price_offer || ${ctx.tx.json({ status: 'withdrawn', respondedAt: ctx.nowIso() })}::jsonb
    where thread_id = ${threadId}::uuid and sender_id = ${senderId}::uuid and kind = 'price_offer'
      and price_offer ->> 'status' = 'pending'
    returning id`;
  const ids = rows.map((r) => r.id);
  await emitMessagesChanged(ctx, threadId, ids);
  return ids;
}
