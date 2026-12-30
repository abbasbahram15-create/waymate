/**
 * realtime.poll (backend/src/services/realtime.ts): the signed-in user's events after a cursor, built for
 * that viewer as the data is now; refs to things the viewer may no longer see are dropped; a fresh start
 * (no cursor) begins at "now"; the cursor is '<xid>:<id>' and events arrive in commit order, none skipped.
 * People, trips and bookings come from the SQL fixtures; the actions under test (request, confirm, send,
 * cancel) go through the real API.
 */
import { randomUUID } from 'node:crypto';

import type { Booking, ChatMessage, ChatThread, ServiceEvent, Trip } from '@/services/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { ReservedSql } from 'postgres';

import type { Db, Tx } from '../src/db/client';
import {
  insertBlock,
  insertDriver,
  insertThread,
  insertTrip,
  insertUser,
  PICKUP_EXACT,
  PICKUP_LABEL,
  readEvents,
  type StoredEvent,
  withContext,
} from './fixtures';
import { createTestBackend, eventsSettled, expectServiceError, type TestBackend, type TestUser, THURSDAY_NOON } from './harness';

interface Poll {
  events: ServiceEvent[];
  cursor: string;
}

let api: TestBackend;

beforeAll(async () => {
  api = await createTestBackend();
});
afterAll(async () => {
  await api.close();
});
beforeEach(async () => {
  await api.reset();
  api.clock.set(THURSDAY_NOON);
});

/** A new user; the sign-up's own events (profile saved) are cleared so each test starts quiet. */
async function signUp(opts: { name: string }): Promise<TestUser> {
  const user = await api.signUp(opts);
  await api.db`delete from app.user_events`;
  return user;
}

/** The poll cursor that points at a stored event. */
const cursorOf = (e: Pick<StoredEvent, 'xid' | 'id'>): string => `${e.xid}:${e.id}`;
const lastCursor = async (userId: string): Promise<string> => {
  const last = (await readEvents(api, userId)).at(-1);
  if (!last) throw new Error('no stored events');
  return cursorOf(last);
};

/** One poll, as the app sends it. */
const pollNow = (user: TestUser, after?: string) => user.client.call<Poll>('realtime.poll', ...(after === undefined ? [] : [after]));

/** A poll after the stored events have settled (see `eventsSettled`: other test files' transactions can hold events back). */
const poll = async (user: TestUser, after?: string) => {
  await eventsSettled(api.db);
  return pollNow(user, after);
};
const typesOf = (events: ServiceEvent[]) => events.map((e) => e.type);

/** Stores a `report.removed` event (it always passes the viewer check) through any connection or transaction. */
const insertRemoved = (sql: Db | Tx | ReservedSql, userId: string, reportId: string) =>
  sql.unsafe(`insert into app.user_events (user_id, event, created_at) values ($1::uuid, $2::text::jsonb, $3::timestamptz)`, [
    userId,
    JSON.stringify({ type: 'report.removed', reportId }),
    api.clock.iso(),
  ]);
/** The report ids of the `report.removed` events of an answer, in order. */
const removedIds = (answer: Poll) => answer.events.map((e) => (e.type === 'report.removed' ? e.reportId : e.type));

/** Sara (rider) and Ali (driver) with a trip tomorrow; Sara has a first poll behind her. */
async function world() {
  const sara = await signUp({ name: 'Sara Ahmed' });
  const ali = await signUp({ name: 'Ali Hassan' });
  const car = await insertDriver(api, ali.id);
  const tripId = await insertTrip(api, ali.id, { seatsTotal: 3 });
  return { sara, ali, tripId, plate: car.plate };
}

const request = (user: TestUser, tripId: string) =>
  user.client.call<Booking>('rides.requestBooking', {
    tripId,
    seats: 1,
    pickup: { label: PICKUP_LABEL, location: PICKUP_EXACT },
  });

describe('realtime.poll: where it starts', () => {
  it('starts from now when there is no cursor: no old events, the newest event as cursor', async () => {
    const w = await world();
    const before = await poll(w.sara);
    expect(before).toEqual({ events: [], cursor: '0:0' });

    await request(w.sara, w.tripId);
    expect((await readEvents(api, w.sara.id)).length).toBeGreaterThan(0);
    const fresh = await poll(w.sara);
    expect(fresh.events).toEqual([]);
    expect(fresh.cursor).toBe(await lastCursor(w.sara.id));
    expect(fresh.cursor).toMatch(/^\d+:\d+$/);
    // Nothing is replayed from there on, and a later change arrives.
    expect(await poll(w.sara, fresh.cursor)).toEqual({ events: [], cursor: fresh.cursor });
    await w.ali.client.call('rides.respondToBooking', (await w.sara.client.call<{ booking: Booking }[]>('rides.listMyBookings'))[0].booking.id, true);
    const next = await poll(w.sara, fresh.cursor);
    expect(typesOf(next.events)).toContain('booking.upserted');
    expect(next.cursor).not.toBe(fresh.cursor);
    expect(next.cursor).toBe(await lastCursor(w.sara.id));
  });

  it('only returns the events after the cursor, and nobody else events', async () => {
    const w = await world();
    const stranger = await signUp({ name: 'Zainab Noor' });
    await request(w.sara, w.tripId);
    const all = await poll(w.sara, '0:0');
    expect(all.events.length).toBeGreaterThan(0);
    expect(await poll(w.sara, all.cursor)).toEqual({ events: [], cursor: all.cursor });
    expect(await poll(stranger, '0:0')).toEqual({ events: [], cursor: '0:0' });
    // Events of the driver are not in the rider's answer.
    const driverSide = await poll(w.ali, '0:0');
    expect(driverSide.events.map((e) => e.type)).toContain('booking.upserted');
    expect(driverSide.cursor).toBe(await lastCursor(w.ali.id));
  });

  it("needs a signed-in user and a cursor of the form '<xid>:<id>'", async () => {
    await expectServiceError(api.client().call('realtime.poll', '0:0'), 'unauthorized');
    const me = await signUp({ name: 'Sara Ahmed' });
    const bad = [
      // The old numeric cursors, and anything that is not a string.
      0, 3, -1, 1.5, {}, [1], true,
      // Strings that are not two whole decimal numbers.
      '', '3', 'abc', '1:', ':1', '1:2:3', '-1:0', '0:-1', '1.5:0', '0:1.5', ' 1:2', '1:2 ', '0x1:2', '1e3:2', '1:2\n',
      // Too long, or too large for the database types.
      '123456789012345678901:1', '1:12345678901234567890', '18446744073709551616:0', '0:9223372036854775808',
    ];
    for (const cursor of bad) {
      await expectServiceError(me.client.call('realtime.poll', cursor), 'invalid_input');
    }
    await expect(me.client.call('realtime.poll')).resolves.toEqual({ events: [], cursor: '0:0' });
    // The largest row id the database holds is fine, as long as the transaction id is one this database has reached.
    const [{ next: reached }] = await api.db<{ next: string }[]>`select pg_snapshot_xmax(pg_current_snapshot())::text as next`;
    const edge = `${BigInt(reached) - 1n}:9223372036854775807`;
    await expect(me.client.call('realtime.poll', edge)).resolves.toEqual({ events: [], cursor: edge });
  });

  it('refuses a well-formed cursor from the future (another database, a restore from backup) as unknown', async () => {
    const me = await signUp({ name: 'Sara Ahmed' });
    const old = await poll(me);
    for (const xid of ['18446744073709551615', '4611686018427387904']) {
      const error = await expectServiceError(me.client.call('realtime.poll', `${xid}:1`), 'invalid_input');
      expect(error.message).toBe('Unknown cursor');
    }
    // Just above this database's counter (by far more than the other test files can use up meanwhile) is also unknown.
    const [{ next }] = await api.db<{ next: string }[]>`select pg_snapshot_xmax(pg_current_snapshot())::text as next`;
    await expectServiceError(me.client.call('realtime.poll', `${BigInt(next) + 1_000_000n}:0`), 'invalid_input');
    // A cursor this database gave out stays valid.
    await expect(me.client.call('realtime.poll', old.cursor)).resolves.toMatchObject({ cursor: old.cursor });
  });
});

describe('realtime.poll: what people see', () => {
  it('shows the rider the booking, the trip and the chat after the driver confirms', async () => {
    const w = await world();
    const requested = await request(w.sara, w.tripId);
    const start = await poll(w.sara);
    await w.ali.client.call('rides.respondToBooking', requested.id, true);

    const { events, cursor } = await poll(w.sara, start.cursor);
    expect(cursor).not.toBe(start.cursor);
    expect(cursor).toBe(await lastCursor(w.sara.id));
    const booking = events.find((e): e is Extract<ServiceEvent, { type: 'booking.upserted' }> => e.type === 'booking.upserted');
    expect(booking?.booking.id).toBe(requested.id);
    expect(booking?.booking.status).toBe('confirmed');
    // A confirmed rider sees her exact pickup and the plate through the booking, as in the rest of the API.
    expect(booking?.booking.pickup.location).toEqual(PICKUP_EXACT);
    const trip = events.find((e): e is Extract<ServiceEvent, { type: 'trip.upserted' }> => e.type === 'trip.upserted');
    expect(trip?.trip.id).toBe(w.tripId);
    expect(typesOf(events)).toEqual(expect.arrayContaining(['message.upserted', 'thread.upserted']));
    const message = events.find((e): e is Extract<ServiceEvent, { type: 'message.upserted' }> => e.type === 'message.upserted');
    expect(message?.message.kind).toBe('system');
    expect(message?.message.systemKey).toMatch(/^system\./);
  });

  it('tells the other person of a chat about a new message, with the read state from their side', async () => {
    const w = await world();
    const thread = await w.sara.client.call<ChatThread>('chat.openDirectThread', w.ali.id);
    const start = await poll(w.ali);
    const sent = await w.sara.client.call<ChatMessage>('chat.send', thread.id, { kind: 'text', text: 'Good morning', clientId: 'c-1' });

    const { events } = await poll(w.ali, start.cursor);
    const message = events.find((e): e is Extract<ServiceEvent, { type: 'message.upserted' }> => e.type === 'message.upserted');
    expect(message?.message).toMatchObject({ id: sent.id, threadId: thread.id, text: 'Good morning', senderId: w.sara.id });
    expect(message?.message.status).toBe('delivered'); // the receiver has not read it
    const threadEvent = events.find((e): e is Extract<ServiceEvent, { type: 'thread.upserted' }> => e.type === 'thread.upserted');
    expect(threadEvent?.thread.unreadCount).toBe(1);

    // The sender is told when it is read.
    const senderStart = await poll(w.sara);
    await w.ali.client.call('chat.markRead', thread.id);
    const read = await poll(w.sara, senderStart.cursor);
    const readEvent = read.events.find((e): e is Extract<ServiceEvent, { type: 'message.upserted' }> => e.type === 'message.upserted');
    expect(readEvent?.message.status).toBe('read');
  });

  it('builds each event from the data as it is when polled, not as it was when stored', async () => {
    const w = await world();
    const requested = await request(w.sara, w.tripId);
    const start = await poll(w.ali);
    await w.sara.client.call('rides.cancelBooking', requested.id);
    const { events } = await poll(w.ali, '0:0');
    const bookings = events.filter((e): e is Extract<ServiceEvent, { type: 'booking.upserted' }> => e.type === 'booking.upserted');
    expect(bookings.length).toBeGreaterThanOrEqual(1);
    // Both the "requested" and the "cancelled" refs show the booking as it is now.
    expect(new Set(bookings.map((b) => b.booking.status))).toEqual(new Set(['cancelled']));
    expect(start.cursor).not.toBe('0:0');
  });

  it('writes events in the language of the request (people named in system messages)', async () => {
    const w = await world();
    await w.sara.client.call('profile.updateMe', { altNames: { ar: 'سارة أحمد' } });
    const requested = await request(w.sara, w.tripId);
    await w.ali.client.call('rides.respondToBooking', requested.id, true);
    await eventsSettled(api.db);
    const joined = async (lang: 'en' | 'ar') => {
      const { events } = await w.ali.client.withLang(lang).call<Poll>('realtime.poll', '0:0');
      const found = events.find(
        (e): e is Extract<ServiceEvent, { type: 'message.upserted' }> => e.type === 'message.upserted' && e.message.systemKey === 'system.riderJoined',
      );
      return found?.message.systemParams?.name;
    };
    expect(await joined('en')).toBe('Sara');
    expect(await joined('ar')).toBe('سارة');
  });
});

describe('realtime.poll: what is dropped', () => {
  it('drops refs to threads, messages, bookings and trips the viewer has no part in, and still moves the cursor', async () => {
    const w = await world();
    const stranger = await signUp({ name: 'Zainab Noor' });
    const thread = await insertThread(api, 'direct', [w.sara.id, w.ali.id]);
    const booking = await api.db<{ id: string }[]>`
      insert into app.bookings (trip_id, driver_id, rider_id, seats, pickup_label, pickup_lat, pickup_lng, status, created_at, updated_at)
      values (${w.tripId}::uuid, ${w.ali.id}::uuid, ${w.sara.id}::uuid, 1, 'x', 33.3, 44.4, 'requested', ${api.clock.iso()}::timestamptz, ${api.clock.iso()}::timestamptz)
      returning id`;
    const bookingId = booking[0]?.id ?? '';
    const [{ id: messageId }] = await api.db<{ id: string }[]>`
      insert into app.messages (thread_id, sender_id, kind, text, created_at)
      values (${thread}::uuid, ${w.sara.id}::uuid, 'text', 'private words', ${api.clock.iso()}::timestamptz) returning id`;
    // The stranger is told about all of them (a bug somewhere else must not leak anything).
    await withContext(api, {}, async (ctx) => {
      ctx.emit([stranger.id], { type: 'thread.upserted', threadId: thread });
      ctx.emit([stranger.id], { type: 'message.upserted', messageId });
      ctx.emit([stranger.id], { type: 'booking.upserted', bookingId });
      ctx.emit([stranger.id], { type: 'live.updated', tripId: w.tripId });
      ctx.emit([stranger.id], { type: 'typing', threadId: thread, userId: w.sara.id, isTyping: true });
      ctx.emit([stranger.id], { type: 'me.updated' });
    });
    const answer = await poll(stranger, '0:0');
    // Only the stranger's own account is visible to the stranger.
    expect(typesOf(answer.events)).toEqual(['me.updated']);
    expect(JSON.stringify(answer)).not.toContain('private words');
    expect(answer.cursor).toBe(await lastCursor(stranger.id));
    expect(await poll(stranger, answer.cursor)).toEqual({ events: [], cursor: answer.cursor });
  });

  it('drops a trip of a driver the viewer is blocked by or has blocked, unless they have a booking on it', async () => {
    const w = await world();
    const noor = await signUp({ name: 'Noor Haddad' });
    await withContext(api, {}, async (ctx) => {
      ctx.emit([noor.id, w.sara.id], { type: 'trip.upserted', tripId: w.tripId });
    });
    expect(typesOf((await poll(noor, '0:0')).events)).toEqual(['trip.upserted']);
    await insertBlock(api, w.ali.id, noor.id);
    expect((await poll(noor, '0:0')).events).toEqual([]);
  });

  it('drops a chat the person left, and what a blocked person typed', async () => {
    const w = await world();
    const thread = await w.sara.client.call<ChatThread>('chat.openDirectThread', w.ali.id);
    await w.sara.client.call('chat.send', thread.id, { kind: 'text', text: 'Hello', clientId: 'c-1' });
    expect(typesOf((await poll(w.ali, '0:0')).events)).toEqual(expect.arrayContaining(['message.upserted', 'thread.upserted']));
    await api.db`delete from app.thread_participants where thread_id = ${thread.id}::uuid and user_id = ${w.ali.id}::uuid`;
    const gone = await poll(w.ali, '0:0');
    expect(gone.events).toEqual([]);
    expect(gone.cursor).toBe(await lastCursor(w.ali.id));

    // Typing of someone the viewer blocked never arrives.
    await api.db`
      insert into app.thread_participants (thread_id, user_id, joined_at) values (${thread.id}::uuid, ${w.ali.id}::uuid, ${api.clock.iso()}::timestamptz)`;
    const after = await poll(w.ali);
    await w.sara.client.call('chat.setTyping', thread.id, true);
    expect(typesOf((await poll(w.ali, after.cursor)).events)).toEqual(['typing']);
    await insertBlock(api, w.ali.id, w.sara.id);
    const blockedStart = await poll(w.ali);
    await w.sara.client.call('chat.setTyping', thread.id, false);
    expect((await poll(w.ali, blockedStart.cursor)).events).toEqual([]);
  });

  it('drops a report that was removed after the event, but a removal always passes', async () => {
    const w = await world();
    const reportId = await api.db<{ id: string }[]>`
      insert into app.reports (reporter_id, type, lat, lng, created_at, expires_at)
      values (${w.ali.id}::uuid, 'hazard', 33.3, 44.4, ${api.clock.iso()}::timestamptz, ${new Date(api.clock.now() + 3_600_000).toISOString()}::timestamptz)
      returning id`;
    const id = reportId[0]?.id ?? '';
    await withContext(api, {}, async (ctx) => ctx.emit([w.ali.id], { type: 'report.upserted', reportId: id }));
    await withContext(api, {}, async (ctx) => ctx.emit([w.ali.id], { type: 'report.removed', reportId: id }));
    expect(typesOf((await poll(w.ali, '0:0')).events)).toEqual(['report.upserted', 'report.removed']);
    await api.db`update app.reports set removed_at = ${api.clock.iso()}::timestamptz, removed_reason = 'moderator' where id = ${id}::uuid`;
    expect((await poll(w.ali, '0:0')).events).toEqual([{ type: 'report.removed', reportId: id }]);
  });

  it('never carries a private value of another person', async () => {
    const w = await world();
    const requested = await request(w.sara, w.tripId);
    const thread = await w.sara.client.call<ChatThread>('chat.openDirectThread', w.ali.id);
    await w.sara.client.call('chat.send', thread.id, { kind: 'text', text: 'hi', clientId: 'c-1' });
    // The driver is told about a still-open request: only the area of the pickup, never her phone.
    const driverEvents = JSON.stringify(await poll(w.ali, '0:0'));
    expect(driverEvents).toContain('booking.upserted');
    for (const secret of [w.sara.phone, String(PICKUP_EXACT.latitude), String(PICKUP_EXACT.longitude), PICKUP_LABEL]) {
      expect(driverEvents).not.toContain(secret);
    }
    // The rider never gets the driver's phone or full plate.
    await w.ali.client.call('rides.respondToBooking', requested.id, false);
    const riderEvents = JSON.stringify(await poll(w.sara, '0:0'));
    for (const secret of [w.ali.phone, w.plate]) expect(riderEvents).not.toContain(secret);
    const trips = (await poll(w.sara, '0:0')).events.filter((e) => e.type === 'trip.upserted') as { trip: Trip }[];
    for (const t of trips) expect(t.trip.id).toBe(w.tripId);
  });
});

describe('realtime.poll: pages', () => {
  const addMany = (userId: string, n: number) => api.db`
    insert into app.user_events (user_id, event, created_at)
    select ${userId}::uuid, '{"type":"me.updated"}'::jsonb, ${api.clock.iso()}::timestamptz from generate_series(1, ${n}::int)`;

  it('returns at most 200 events, oldest first, and the cursor to continue from', async () => {
    const me = await signUp({ name: 'Sara Ahmed' });
    await addMany(me.id, 450);
    const stored = await readEvents(api, me.id);
    const first = await poll(me, '0:0');
    expect(first.events).toHaveLength(200);
    expect(first.cursor).toBe(cursorOf(stored[199]));
    const second = await poll(me, first.cursor);
    expect(second.events).toHaveLength(200);
    expect(second.cursor).toBe(cursorOf(stored[399]));
    const third = await poll(me, second.cursor);
    expect(third.events).toHaveLength(50);
    expect(third.cursor).toBe(cursorOf(stored[449]));
    expect(await poll(me, third.cursor)).toEqual({ events: [], cursor: third.cursor });
  });

  it('tops a page up with later events when earlier ones are dropped', async () => {
    const me = await signUp({ name: 'Sara Ahmed' });
    const other = await insertUser(api, { displayName: 'Other' });
    const thread = await insertThread(api, 'direct', [other.id, (await insertUser(api)).id]);
    // 120 events about a chat the viewer is not in, then 150 about the viewer.
    await api.db`
      insert into app.user_events (user_id, event, created_at)
      select ${me.id}::uuid, jsonb_build_object('type', 'thread.upserted', 'threadId', ${thread}::text), ${api.clock.iso()}::timestamptz
      from generate_series(1, 120)`;
    await addMany(me.id, 150);
    const answer = await poll(me, '0:0');
    expect(answer.events).toHaveLength(150);
    expect(answer.events.every((e) => e.type === 'me.updated')).toBe(true);
    expect(answer.cursor).toBe(await lastCursor(me.id));
  });

  it('keeps a user who has nothing at cursor 0:0 and keeps the cursor given when nothing is new', async () => {
    const me = await signUp({ name: 'Sara Ahmed' });
    expect(await poll(me, '0:0')).toEqual({ events: [], cursor: '0:0' });
    expect(await poll(me, '12345:678')).toEqual({ events: [], cursor: '12345:678' });
  });

  it('pages across transactions in (xid, id) order, and a cursor inside one transaction continues after its row', async () => {
    const me = await signUp({ name: 'Sara Ahmed' });
    const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    // Two transactions, two rows each.
    for (const pair of [ids.slice(0, 2), ids.slice(2)]) {
      await api.db.begin(async (tx) => {
        for (const reportId of pair) await insertRemoved(tx, me.id, reportId);
      });
    }
    const stored = await readEvents(api, me.id);
    expect(new Set(stored.map((e) => e.xid)).size).toBe(2);
    const all = await poll(me, '0:0');
    expect(removedIds(all)).toEqual(ids);
    // From the middle of the first transaction, then from the end of it.
    expect(removedIds(await poll(me, cursorOf(stored[0])))).toEqual(ids.slice(1));
    expect(removedIds(await poll(me, cursorOf(stored[1])))).toEqual(ids.slice(2));
    expect(removedIds(await poll(me, cursorOf(stored[3])))).toEqual([]);
  });
});

describe('realtime.poll: commit order', () => {
  /** Runs `fn` while `held` is an open transaction on its own connection; always ends it. */
  async function withOpenTransaction<T>(fn: (held: ReservedSql) => Promise<T>): Promise<T> {
    const held = await api.db.reserve();
    try {
      await held`begin`;
      return await fn(held);
    } finally {
      // A no-op after the commit; ends the transaction when the test failed before it.
      await held`rollback`.catch(() => undefined);
      held.release();
    }
  }

  it('holds back a newer committed event while an older transaction is still open, then delivers both in order', async () => {
    const me = await signUp({ name: 'Sara Ahmed' });
    const start = await poll(me);
    expect(start.cursor).toBe('0:0');
    const [older, newer] = [randomUUID(), randomUUID()];

    const answers = await withOpenTransaction(async (held) => {
      await insertRemoved(held, me.id, older); // takes the lower xid and the lower id, commits last
      await insertRemoved(api.db, me.id, newer); // commits at once
      // The newer event is stored and committed, but a poll must not pass the open transaction: with an id
      // cursor it would return `newer`, move the cursor beyond `older` and never deliver it.
      const whileOpen = await pollNow(me, start.cursor);
      await held`commit`;
      return { whileOpen };
    });
    expect(answers.whileOpen).toEqual({ events: [], cursor: start.cursor });

    const after = await poll(me, start.cursor);
    expect(removedIds(after)).toEqual([older, newer]);
    expect(after.cursor).toBe(await lastCursor(me.id));
    expect(await poll(me, after.cursor)).toEqual({ events: [], cursor: after.cursor });
  });

  it('delivers an event that a transaction took its xid for first but inserted last (the higher id)', async () => {
    const me = await signUp({ name: 'Sara Ahmed' });
    const [byOpen, byCommitted] = [randomUUID(), randomUUID()];

    const whileOpen = await withOpenTransaction(async (held) => {
      await held`select pg_current_xact_id()`; // the xid is taken now, the row comes last
      await insertRemoved(api.db, me.id, byCommitted); // higher xid, lower id, committed
      const early = await pollNow(me, '0:0');
      await insertRemoved(held, me.id, byOpen); // lower xid, higher id
      await held`commit`;
      return early;
    });
    // Nothing was handed out early, so nothing can fall behind the cursor.
    expect(whileOpen).toEqual({ events: [], cursor: '0:0' });

    const stored = await readEvents(api, me.id);
    const open = stored.find((e) => e.ref.type === 'report.removed' && e.ref.reportId === byOpen);
    const committed = stored.find((e) => e.ref.type === 'report.removed' && e.ref.reportId === byCommitted);
    if (!open || !committed) throw new Error('events not stored');
    expect(open.id).toBeGreaterThan(committed.id);
    expect(BigInt(open.xid)).toBeLessThan(BigInt(committed.xid));

    const after = await poll(me, '0:0');
    expect(removedIds(after)).toEqual([byOpen, byCommitted]); // in (xid, id) order
    expect(after.cursor).toBe(cursorOf(committed));
    expect(await poll(me, after.cursor)).toEqual({ events: [], cursor: after.cursor });
  });

  it('starts from the newest settled event, so an event still in flight is delivered later', async () => {
    const me = await signUp({ name: 'Sara Ahmed' });
    const [settledId, inFlight, later] = [randomUUID(), randomUUID(), randomUUID()];
    await insertRemoved(api.db, me.id, settledId);
    await eventsSettled(api.db); // the first row is final before the open transaction begins
    const start = await withOpenTransaction(async (held) => {
      await insertRemoved(held, me.id, inFlight);
      await insertRemoved(api.db, me.id, later); // committed after the open one started: not settled either
      const fresh = await pollNow(me);
      await held`commit`;
      return fresh;
    });
    expect(start).toEqual({ events: [], cursor: cursorOf((await readEvents(api, me.id))[0]) });
    expect(removedIds(await poll(me, start.cursor))).toEqual([inFlight, later]);
  });
});

describe('realtime.poll: typing signals', () => {
  const at = (agoMs: number) => new Date(api.clock.now() - agoMs).toISOString();

  async function chat() {
    const sara = await signUp({ name: 'Sara Ahmed' });
    const ali = await signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    const store = (ref: object, createdAt: string) => api.db`
      insert into app.user_events (user_id, event, created_at)
      values (${ali.id}::uuid, ${JSON.stringify(ref)}::text::jsonb, ${createdAt}::timestamptz)`;
    const typing = { type: 'typing', threadId: thread, userId: sara.id, isTyping: true };
    return { ali, thread, store, typing };
  }

  it('does not return a typing signal older than 10 seconds, but a fresh one and other old events', async () => {
    const { ali, store, typing } = await chat();
    await store(typing, at(3 * 3_600_000)); // the phone was in the background for hours
    await store({ type: 'me.updated' }, at(3 * 3_600_000)); // other events are never dropped for age
    await store(typing, at(11_000));
    await store(typing, at(9_000));
    const answer = await poll(ali, '0:0');
    expect(typesOf(answer.events)).toEqual(['me.updated', 'typing']);
    // The cursor goes to the end of what was read, so the next poll does not look at them again.
    expect(answer.cursor).toBe(await lastCursor(ali.id));
  });

  it('uses the clock of the request: the same signal is fresh, then stale', async () => {
    const { ali, store, typing } = await chat();
    await store(typing, at(9_000));
    expect(typesOf((await poll(ali, '0:0')).events)).toEqual(['typing']);
    api.clock.advance(2_000);
    expect((await poll(ali, '0:0')).events).toEqual([]);
    // Exactly 10 seconds old is already stale; 9.999 is not.
    await store(typing, at(10_000 - 1));
    await store(typing, at(10_000));
    expect(typesOf((await poll(ali, '0:0')).events)).toEqual(['typing']);
  });

  it('keeps old typing out of a page: stale signals do not use up the 200', async () => {
    const { ali, store, typing } = await chat();
    await api.db`
      insert into app.user_events (user_id, event, created_at)
      select ${ali.id}::uuid, ${JSON.stringify(typing)}::text::jsonb, ${at(3_600_000)}::timestamptz from generate_series(1, 300)`;
    await store({ type: 'me.updated' }, at(1_000));
    const answer = await poll(ali, '0:0');
    expect(typesOf(answer.events)).toEqual(['me.updated']);
  });
});
