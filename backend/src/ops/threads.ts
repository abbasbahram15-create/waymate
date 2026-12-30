/**
 * Chat threads and messages: the server's `ensureDirectThread`, `ensureGroupThread`, `addMessage`,
 * `postSystem`, `markThreadRead` and `bookingThread` from src/services/mock/ops.ts, with the same events
 * (as refs to every participant).
 */
import type { Currency, ID, LatLng, MessageKind, PriceOffer } from '@/services/types';

import type { RequestContext } from '../core/context';
import { ServiceError } from '../core/errors';
import { directKey } from '../core/ids';
import type { BookingRow, MessageRow, ThreadRow } from '../views/rows';
import { SEAT_HOLDING } from '../views/shared';
import { threadAudience } from './emit';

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

export interface NewPriceOffer {
  amount: number;
  currency: Currency;
  per: 'seat' | 'trip';
  status: PriceOffer['status'];
  bookingId?: ID;
  respondedAt?: string;
}

export interface NewMessage {
  threadId: ID;
  /** null for a system message. */
  senderId: ID | null;
  kind: MessageKind;
  text?: string;
  priceOffer?: NewPriceOffer;
  location?: { label?: string; location: LatLng };
  systemKey?: SystemMessageKey;
  systemParams?: Record<string, string | number>;
  /** Params that name a person, as user ids: each reader sees that person's first name in their script. */
  systemUserParams?: Record<string, ID>;
  /** The sender's id for this message: a retry with the same client id returns the stored message. */
  clientId?: string;
}

/** Most `message.upserted` refs one `markThreadRead` sends (the newest messages that became read). */
export const MARK_READ_EVENT_LIMIT = 100;

const THREAD_COLUMNS = 'id, kind, trip_id, booking_id, direct_key, created_at, updated_at';

async function threadById(ctx: RequestContext, threadId: ID): Promise<ThreadRow | null> {
  const [row] = await ctx.tx<ThreadRow[]>`
    select ${ctx.tx.unsafe(THREAD_COLUMNS)} from app.threads where id = ${threadId}::uuid`;
  return row ?? null;
}

/** Adds `userId` to the thread (nothing if already in). Returns whether they were added. */
export async function addParticipant(ctx: RequestContext, threadId: ID, userId: ID): Promise<boolean> {
  const rows = await ctx.tx`
    insert into app.thread_participants (thread_id, user_id, joined_at)
    values (${threadId}::uuid, ${userId}::uuid, ${ctx.nowIso()}::timestamptz)
    on conflict do nothing
    returning user_id`;
  return rows.length > 0;
}

export async function removeParticipant(ctx: RequestContext, threadId: ID, userId: ID): Promise<void> {
  await ctx.tx`delete from app.thread_participants where thread_id = ${threadId}::uuid and user_id = ${userId}::uuid`;
}

/**
 * The one direct thread of two people (created if missing). `context` (a trip or booking of the pair) is
 * recorded on the thread when given, replacing the earlier one. No events: an unused thread is not news.
 */
export async function ensureDirectThread(
  ctx: RequestContext,
  a: ID,
  b: ID,
  context: { tripId?: ID | null; bookingId?: ID | null } = {},
): Promise<ThreadRow> {
  if (a === b) throw new ServiceError('invalid_input', 'You cannot chat with yourself');
  const key = directKey(a, b);
  const now = ctx.nowIso();
  const tripId = context.tripId ?? null;
  const bookingId = context.bookingId ?? null;
  let [thread] = await ctx.tx<ThreadRow[]>`
    insert into app.threads (kind, trip_id, booking_id, direct_key, created_at, updated_at)
    values ('direct', ${tripId}::uuid, ${bookingId}::uuid, ${key}, ${now}::timestamptz, ${now}::timestamptz)
    on conflict (direct_key) do nothing
    returning ${ctx.tx.unsafe(THREAD_COLUMNS)}`;
  if (!thread) {
    [thread] =
      tripId || bookingId
        ? await ctx.tx<ThreadRow[]>`
            update app.threads
            set trip_id = coalesce(${tripId}::uuid, trip_id), booking_id = coalesce(${bookingId}::uuid, booking_id)
            where direct_key = ${key}
            returning ${ctx.tx.unsafe(THREAD_COLUMNS)}`
        : await ctx.tx<ThreadRow[]>`select ${ctx.tx.unsafe(THREAD_COLUMNS)} from app.threads where direct_key = ${key}`;
    if (!thread) throw new ServiceError('unknown', 'Chat could not be opened');
  }
  await ctx.tx`
    insert into app.thread_participants (thread_id, user_id, joined_at)
    values (${thread.id}::uuid, ${a}::uuid, ${now}::timestamptz), (${thread.id}::uuid, ${b}::uuid, ${now}::timestamptz)
    on conflict do nothing`;
  return thread;
}

/**
 * The trip's group chat (driver + riders holding a seat), created if missing and linked from the trip.
 * Locks the trip row. Null when the trip does not exist.
 */
export async function ensureGroupThread(ctx: RequestContext, tripId: ID): Promise<ThreadRow | null> {
  const [trip] = await ctx.tx<{ id: ID; driver_id: ID; group_thread_id: ID | null }[]>`
    select id, driver_id, group_thread_id from app.trips where id = ${tripId}::uuid for update`;
  if (!trip) return null;
  if (trip.group_thread_id) {
    const existing = await threadById(ctx, trip.group_thread_id);
    if (existing) return existing;
  }
  const now = ctx.nowIso();
  const [thread] = await ctx.tx<ThreadRow[]>`
    insert into app.threads (kind, trip_id, created_at, updated_at)
    values ('trip_group', ${trip.id}::uuid, ${now}::timestamptz, ${now}::timestamptz)
    returning ${ctx.tx.unsafe(THREAD_COLUMNS)}`;
  await ctx.tx`
    insert into app.thread_participants (thread_id, user_id, joined_at)
    select ${thread.id}::uuid, people.id, ${now}::timestamptz
    from (
      select ${trip.driver_id}::uuid as id
      union
      select rider_id from app.bookings where trip_id = ${trip.id}::uuid and status = any(${[...SEAT_HOLDING]}::text[])
    ) people
    on conflict do nothing`;
  await ctx.tx`update app.trips set group_thread_id = ${thread.id}::uuid where id = ${trip.id}::uuid`;
  return thread;
}

/**
 * Stores a message, bumps its thread and tells every participant (`message.upserted`, `thread.upserted`).
 * The sender has read everything up to it. A message with the same sender and `clientId` as a stored one
 * is a retry: the stored message comes back with `created: false`, and nothing changes.
 */
export async function addMessage(ctx: RequestContext, input: NewMessage): Promise<{ message: MessageRow; created: boolean }> {
  const now = ctx.nowIso();
  const offer = input.priceOffer
    ? {
        amount: input.priceOffer.amount,
        currency: input.priceOffer.currency,
        per: input.priceOffer.per,
        status: input.priceOffer.status,
        ...(input.priceOffer.bookingId ? { bookingId: input.priceOffer.bookingId } : {}),
        ...(input.priceOffer.respondedAt ? { respondedAt: input.priceOffer.respondedAt } : {}),
      }
    : null;
  const location = input.location
    ? {
        ...(input.location.label !== undefined ? { label: input.location.label } : {}),
        location: { latitude: input.location.location.latitude, longitude: input.location.location.longitude },
      }
    : null;
  const [inserted] = await ctx.tx<MessageRow[]>`
    insert into app.messages
      (thread_id, sender_id, kind, text, price_offer, location, system_key, system_params, system_user_params, client_id, created_at)
    values (
      ${input.threadId}::uuid, ${input.senderId}::uuid, ${input.kind}, ${input.text ?? null},
      ${offer ? ctx.tx.json(offer) : null}::jsonb, ${location ? ctx.tx.json(location) : null}::jsonb,
      ${input.systemKey ?? null},
      ${input.systemParams ? ctx.tx.json(input.systemParams) : null}::jsonb,
      ${input.systemUserParams ? ctx.tx.json(input.systemUserParams) : null}::jsonb,
      ${input.clientId ?? null}, ${now}::timestamptz
    )
    on conflict (thread_id, sender_id, client_id) where client_id is not null do nothing
    returning *`;
  if (!inserted) {
    const [stored] = await ctx.tx<MessageRow[]>`
      select * from app.messages
      where thread_id = ${input.threadId}::uuid and sender_id = ${input.senderId}::uuid and client_id = ${input.clientId ?? null}`;
    if (!stored) throw new ServiceError('conflict', 'This message was just sent');
    return { message: stored, created: false };
  }
  await ctx.tx`
    update app.threads set updated_at = greatest(updated_at, ${now}::timestamptz) where id = ${input.threadId}::uuid`;
  if (input.senderId) {
    await ctx.tx`
      update app.thread_participants
      set last_read_at = greatest(coalesce(last_read_at, ${now}::timestamptz), ${now}::timestamptz)
      where thread_id = ${input.threadId}::uuid and user_id = ${input.senderId}::uuid`;
  }
  const audience = await threadAudience(ctx, input.threadId);
  ctx.emit(audience, { type: 'message.upserted', messageId: inserted.id });
  ctx.emit(audience, { type: 'thread.upserted', threadId: input.threadId });
  return { message: inserted, created: true };
}

/** Posts a system message (key + params, translated by each reader's app). Null when there is no such thread. */
export async function postSystem(
  ctx: RequestContext,
  threadId: ID | null | undefined,
  key: SystemMessageKey,
  params?: Record<string, string | number>,
  userParams?: Record<string, ID>,
): Promise<MessageRow | null> {
  if (!threadId) return null;
  const [exists] = await ctx.tx`select 1 from app.threads where id = ${threadId}::uuid`;
  if (!exists) return null;
  const { message } = await addMessage(ctx, {
    threadId,
    senderId: null,
    kind: 'system',
    systemKey: key,
    systemParams: params,
    systemUserParams: userParams,
  });
  return message;
}

/**
 * Marks everything in the thread read for `userId`. They get `thread.upserted` (unread count on their other
 * devices); the other participants get `message.upserted` for their messages that just became read (status
 * `read`), the newest `MARK_READ_EVENT_LIMIT` at most. False when `userId` is not in the thread.
 */
export async function markThreadRead(ctx: RequestContext, threadId: ID, userId: ID): Promise<boolean> {
  const now = ctx.nowIso();
  const [before] = await ctx.tx<{ last_read_at: string | null }[]>`
    select last_read_at from app.thread_participants
    where thread_id = ${threadId}::uuid and user_id = ${userId}::uuid
    for update`;
  if (!before) return false;
  await ctx.tx`
    update app.thread_participants
    set last_read_at = greatest(coalesce(last_read_at, ${now}::timestamptz), ${now}::timestamptz)
    where thread_id = ${threadId}::uuid and user_id = ${userId}::uuid`;
  ctx.emit([userId], { type: 'thread.upserted', threadId });
  const nowRead = await ctx.tx<{ id: ID; sender_id: ID }[]>`
    select id, sender_id from app.messages
    where thread_id = ${threadId}::uuid
      and sender_id is not null and sender_id <> ${userId}::uuid
      and (${before.last_read_at}::timestamptz is null or created_at > ${before.last_read_at}::timestamptz)
      and created_at <= ${now}::timestamptz
    order by created_at desc, seq desc
    limit ${MARK_READ_EVENT_LIMIT}`;
  for (const m of nowRead) ctx.emit([m.sender_id], { type: 'message.upserted', messageId: m.id });
  return true;
}

/**
 * The booking's direct thread between rider and driver (normally made with the request). Created and linked
 * if missing.
 */
export async function bookingThread(
  ctx: RequestContext,
  booking: Pick<BookingRow, 'id' | 'trip_id' | 'rider_id' | 'driver_id' | 'thread_id'>,
): Promise<ThreadRow> {
  if (booking.thread_id) {
    const existing = await threadById(ctx, booking.thread_id);
    if (existing) return existing;
  }
  const thread = await ensureDirectThread(ctx, booking.rider_id, booking.driver_id, {
    tripId: booking.trip_id,
    bookingId: booking.id,
  });
  await ctx.tx`update app.bookings set thread_id = ${thread.id}::uuid where id = ${booking.id}::uuid`;
  return thread;
}
