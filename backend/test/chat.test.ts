/**
 * Chat (backend/src/services/chat.ts): threads, messages, price offers, read state and typing. Ported from
 * src/services/mock/chat.test.ts to real, separate users (nobody answers for them), plus privacy,
 * concurrency and retry tests. People, trips and bookings come from the SQL fixtures.
 */
import { LIMITS } from '@/utils/validation';
import type { Booking, ChatMessage, ChatThread, SendMessageInput } from '@/services/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createTestBackend, expectServiceError, type TestBackend, type TestUser, THURSDAY_NOON } from './harness';
import {
  insertBlock,
  insertBooking,
  insertDriver,
  insertMessage,
  insertThread,
  insertTrip,
  insertUser,
  PICKUP_EXACT,
  readEvents,
  takeEvents,
  withContext,
} from './fixtures';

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

let n = 0;
const text = (value: string, clientId = `c-${++n}`): SendMessageInput => ({ kind: 'text', text: value, clientId });
const offer = (amount: number, bookingId?: string, per: 'seat' | 'trip' = 'seat', currency: 'IQD' | 'USD' = 'IQD'): SendMessageInput => ({
  kind: 'price_offer',
  priceOffer: { amount, currency, per, bookingId },
  clientId: `o-${++n}`,
});

/** Sara (rider) and Ali (driver) with a requested booking and their direct chat about it. */
async function bookingWorld() {
  const sara = await api.signUp({ name: 'Sara Ahmed' });
  const ali = await api.signUp({ name: 'Ali Hassan' });
  await insertDriver(api, ali.id);
  const tripId = await insertTrip(api, ali.id);
  const bookingId = await insertBooking(api, tripId, sara.id);
  const threadId = await insertThread(api, 'direct', [sara.id, ali.id], { tripId, bookingId });
  await api.db`update app.bookings set thread_id = ${threadId}::uuid where id = ${bookingId}::uuid`;
  return { sara, ali, tripId, bookingId, threadId };
}

const messages = (user: TestUser, threadId: string, opts?: { before?: string; limit?: number }) =>
  user.client.call<ChatMessage[]>('chat.listMessages', threadId, opts);
const send = (user: TestUser, threadId: string, input: SendMessageInput) => user.client.call<ChatMessage>('chat.send', threadId, input);
const booking = async (user: TestUser, bookingId: string) =>
  (await user.client.call<{ booking: Booking }>('rides.getBooking', bookingId)).booking;

async function agreedPriceOf(bookingId: string) {
  const [row] = await api.db<{ agreed_price: { amount: number } | null }[]>`
    select agreed_price from app.bookings where id = ${bookingId}::uuid`;
  return row?.agreed_price ?? null;
}

describe('chat.openDirectThread', () => {
  it('opens one direct chat per pair, from either side, and keeps it out of the inbox until used', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await sara.client.call<ChatThread>('chat.openDirectThread', ali.id);
    expect(thread).toMatchObject({ kind: 'direct', unreadCount: 0, blockedByMe: false });
    expect(thread.tripId).toBeUndefined();
    expect(thread.participants.map((p) => p.id).sort()).toEqual([ali.id, sara.id].sort());
    expect((await sara.client.call<ChatThread>('chat.openDirectThread', ali.id)).id).toBe(thread.id);
    expect((await ali.client.call<ChatThread>('chat.openDirectThread', sara.id)).id).toBe(thread.id);
    expect(await sara.client.call<ChatThread[]>('chat.listThreads')).toEqual([]);
    await send(sara, thread.id, text('Hi, do you go to Mansour?'));
    expect((await sara.client.call<ChatThread[]>('chat.listThreads')).map((t) => t.id)).toEqual([thread.id]);
    expect((await ali.client.call<ChatThread[]>('chat.listThreads')).map((t) => t.id)).toEqual([thread.id]);
  });

  it('keeps only context that belongs to this pair', async () => {
    const { sara, ali, tripId, bookingId } = await bookingWorld();
    const other = await api.signUp({ name: 'Karwan Omar' });
    await insertDriver(api, other.id);
    const otherTrip = await insertTrip(api, other.id);
    const otherBooking = await insertBooking(api, otherTrip, sara.id);

    // Karwan's booking and trip are not Ali's: only Karwan's own trip survives for a chat with Karwan.
    const withKarwan = await sara.client.call<ChatThread>('chat.openDirectThread', other.id, { tripId: otherTrip, bookingId });
    expect(withKarwan.bookingId).toBeUndefined();
    expect(withKarwan.tripId).toBe(otherTrip);
    // A booking of the pair brings its trip along.
    const withAli = await sara.client.call<ChatThread>('chat.openDirectThread', ali.id, { bookingId: otherBooking, tripId });
    // The foreign booking is not recorded: the chat keeps the pair's own booking.
    expect(withAli).toMatchObject({ tripId, bookingId });
    expect(withAli.bookingId).not.toBe(otherBooking);
    const again = await sara.client.call<ChatThread>('chat.openDirectThread', ali.id, { bookingId });
    expect(again).toMatchObject({ id: withAli.id, bookingId, tripId });
  });

  it('refuses yourself, unknown people, bad ids and people who blocked you; allows people you blocked', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const self = await expectServiceError(sara.client.call('chat.openDirectThread', sara.id), 'invalid_input');
    expect(self.details).toMatchObject({ field: 'otherUserId' });
    await expectServiceError(sara.client.call('chat.openDirectThread', crypto.randomUUID()), 'not_found');
    await expectServiceError(sara.client.call('chat.openDirectThread', 'usr-nobody'), 'not_found');
    await expectServiceError(sara.client.call('chat.openDirectThread', 42), 'invalid_input');
    await insertBlock(api, ali.id, sara.id);
    await expectServiceError(sara.client.call('chat.openDirectThread', ali.id), 'blocked');
    // I blocked him: I can still open the chat (the screen offers "Unblock").
    expect(await ali.client.call('chat.openDirectThread', sara.id)).toMatchObject({ kind: 'direct', blockedByMe: true });
  });

  it('does not open a chat with a deleted account', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const gone = await insertUser(api, { deleted: true });
    await expectServiceError(sara.client.call('chat.openDirectThread', gone.id), 'not_found');
  });
});

describe('chat threads', () => {
  it('lists my chats newest first with unread badges, last message and the right blockedByMe', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const karwan = await api.signUp({ name: 'Karwan Omar' });
    const early = { createdAt: '2026-12-10T07:00:00.000Z' };
    const withAli = await insertThread(api, 'direct', [sara.id, ali.id], early);
    const withKarwan = await insertThread(api, 'direct', [sara.id, karwan.id], early);
    await insertMessage(api, withAli, ali.id, { text: 'Where are you?', createdAt: '2026-12-10T08:00:00.000Z' });
    await insertMessage(api, withAli, ali.id, { text: 'Hello?', createdAt: '2026-12-10T08:05:00.000Z' });
    await insertMessage(api, withKarwan, sara.id, { text: 'On my way', createdAt: '2026-12-10T08:30:00.000Z' });

    const threads = await sara.client.call<ChatThread[]>('chat.listThreads');
    expect(threads.map((t) => t.id)).toEqual([withKarwan, withAli]);
    expect(threads[1]).toMatchObject({ unreadCount: 2, lastMessage: { text: 'Hello?', status: 'delivered' }, blockedByMe: false });
    expect(threads[0]).toMatchObject({ unreadCount: 0, lastMessage: { text: 'On my way', status: 'sent' } });
    // Nobody's phone number travels with a chat.
    expect(JSON.stringify(threads)).not.toContain('+964');

    await sara.client.call('chat.markRead', withAli);
    expect((await sara.client.call<ChatThread>('chat.getThread', withAli)).unreadCount).toBe(0);
    // Ali sees his messages as read now, and Sara's thread unread count is his own business.
    expect((await messages(ali, withAli)).map((m) => m.status)).toEqual(['read', 'read']);
    expect((await ali.client.call<ChatThread>('chat.getThread', withAli)).unreadCount).toBe(0);
  });

  it('blocking hides our direct chat (not the trip group) and stops messages both ways', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const noor = await api.signUp({ name: 'Noor Hadi' });
    const direct = await insertThread(api, 'direct', [sara.id, ali.id]);
    const group = await insertThread(api, 'trip_group', [sara.id, ali.id, noor.id]);
    await insertMessage(api, direct, ali.id, { text: 'hi' });
    await insertMessage(api, group, ali.id, { text: 'see you all' });

    await sara.client.call('profile.block', ali.id);
    expect((await sara.client.call<ChatThread[]>('chat.listThreads')).map((t) => t.id)).toEqual([group]);
    expect((await sara.client.call<ChatThread>('chat.getThread', direct)).blockedByMe).toBe(true);
    await expectServiceError(send(sara, direct, text('Hello?')), 'blocked');
    await expectServiceError(send(ali, direct, text('Hello?')), 'blocked');
    // The trip group keeps working.
    await expect(send(sara, group, text('See you all tomorrow'))).resolves.toMatchObject({ text: 'See you all tomorrow' });

    await sara.client.call('profile.unblock', ali.id);
    expect((await sara.client.call<ChatThread[]>('chat.listThreads')).map((t) => t.id).sort()).toEqual([direct, group].sort());
    await send(sara, direct, text('Sorry, wrong button'));

    // Someone who blocked me: I still see our old chat, but cannot write, nor open a new one.
    await insertBlock(api, ali.id, sara.id);
    await expectServiceError(send(sara, direct, text('Hello?')), 'blocked');
    expect((await sara.client.call<ChatThread[]>('chat.listThreads')).map((t) => t.id)).toContain(direct);
    expect((await messages(sara, direct)).length).toBe(2);
  });

  it("keeps other people's chats private and needs a signed-in user", async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const noor = await api.signUp({ name: 'Noor Hadi' });
    const theirs = await insertThread(api, 'direct', [ali.id, noor.id]);
    await insertMessage(api, theirs, ali.id, { text: 'private words' });
    await expectServiceError(sara.client.call('chat.getThread', theirs), 'not_found');
    await expectServiceError(sara.client.call('chat.listMessages', theirs), 'not_found');
    await expectServiceError(send(sara, theirs, text('Hi')), 'not_found');
    await expectServiceError(sara.client.call('chat.markRead', theirs), 'not_found');
    await expectServiceError(sara.client.call('chat.setTyping', theirs, true), 'not_found');
    await expectServiceError(sara.client.call('chat.getThread', 'th-nope'), 'not_found');
    expect(await sara.client.call('chat.listThreads')).toEqual([]);
    expect((await takeEvents(api)).filter((e) => e.ref.type !== 'me.updated')).toEqual([]);

    const anon = api.client();
    await expectServiceError(anon.call('chat.listThreads'), 'unauthorized');
    await expectServiceError(anon.call('chat.send', theirs, text('Hi')), 'unauthorized');
  });
});

describe('chat.listMessages', () => {
  it('pages from the newest backwards, oldest first within a page', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    const ids: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      ids.push(await insertMessage(api, thread, i % 2 ? ali.id : sara.id, { text: `m${i}`, createdAt: `2026-12-10T08:0${i}:00.000Z` }));
    }
    expect((await messages(sara, thread)).map((m) => m.id)).toEqual(ids);
    const page1 = await messages(sara, thread, { limit: 3 });
    expect(page1.map((m) => m.id)).toEqual(ids.slice(4));
    const page2 = await messages(sara, thread, { limit: 3, before: page1[0].createdAt });
    expect(page2.map((m) => m.id)).toEqual(ids.slice(1, 4));
    const page3 = await messages(sara, thread, { limit: 3, before: page2[0].createdAt });
    expect(page3.map((m) => m.id)).toEqual([ids[0]]);
    expect(await messages(sara, thread, { before: page3[0].createdAt })).toEqual([]);
    await expectServiceError(messages(sara, thread, { limit: 0 }), 'invalid_input');
    await expectServiceError(messages(sara, thread, { limit: 201 }), 'invalid_input');
    await expectServiceError(messages(sara, thread, { before: 'yesterday' }), 'invalid_input');
  });

  it('answers invalid_input, not a server error, for a `before` that is not a full timestamp', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    // Postgres accepts none of these as a timestamptz; the schema must stop them before the query.
    for (const before of ['1', '2026', '2026-12-10', '2026-12-10T08:00', '2026-12-10 08:00:00Z', '']) {
      await expectServiceError(messages(sara, thread, { before }), 'invalid_input');
    }
  });

  it('orders messages of the same instant by insertion and never loses one across pages', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    const same = '2026-12-10T08:00:00.000Z';
    const ids = [
      await insertMessage(api, thread, sara.id, { text: 'a', createdAt: '2026-12-10T07:00:00.000Z' }),
      await insertMessage(api, thread, ali.id, { text: 'b', createdAt: same }),
      await insertMessage(api, thread, sara.id, { text: 'c', createdAt: same }),
      await insertMessage(api, thread, ali.id, { text: 'd', createdAt: same }),
    ];
    expect((await messages(sara, thread)).map((m) => m.id)).toEqual(ids);
    // limit 2 would split the three messages of `same`: the page keeps them together.
    const page = await messages(sara, thread, { limit: 2 });
    expect(page.map((m) => m.id)).toEqual(ids.slice(1));
    const rest = await messages(sara, thread, { limit: 2, before: page[0].createdAt });
    expect(rest.map((m) => m.id)).toEqual([ids[0]]);
  });

  it('shows the same message differently to each person (status) and system messages in my language', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    const sent = await insertMessage(api, thread, sara.id, { text: 'hi', createdAt: '2026-12-10T08:00:00.000Z' });
    await insertMessage(api, thread, null, {
      systemKey: 'system.riderJoined',
      systemUserParams: { name: sara.id },
      createdAt: '2026-12-10T08:01:00.000Z',
    });
    expect((await messages(sara, thread))[0]).toMatchObject({ id: sent, status: 'sent' });
    expect((await messages(ali, thread))[0]).toMatchObject({ id: sent, status: 'delivered' });
    await ali.client.call('chat.markRead', thread);
    expect((await messages(sara, thread))[0].status).toBe('read');
    const system = (await messages(ali, thread))[1];
    expect(system).toMatchObject({ senderId: 'system', kind: 'system', systemKey: 'system.riderJoined', systemParams: { name: 'Sara' } });
    expect(JSON.stringify(system)).not.toContain(sara.id);
  });
});

describe('chat.send', () => {
  it('stores text for everyone in the chat and tells them', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    const at = api.clock.iso();
    const sent = await send(sara, thread, text('On my way'));
    expect(sent).toMatchObject({ threadId: thread, senderId: sara.id, kind: 'text', text: 'On my way', status: 'sent' });
    expect(sent.createdAt).toBe(at);
    expect(await messages(ali, thread)).toMatchObject([{ id: sent.id, status: 'delivered' }]);
    // The sender has read everything up to her own message; the other has an unread one.
    expect((await sara.client.call<ChatThread>('chat.getThread', thread)).unreadCount).toBe(0);
    expect((await ali.client.call<ChatThread>('chat.getThread', thread)).unreadCount).toBe(1);
    const events = await takeEvents(api);
    for (const user of [sara, ali]) {
      expect(events.filter((e) => e.userId === user.id).map((e) => e.ref)).toEqual(
        expect.arrayContaining([
          { type: 'message.upserted', messageId: sent.id },
          { type: 'thread.upserted', threadId: thread },
        ]),
      );
    }
  });

  it('sends a location, and keeps no other field than what was given', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    const sent = await send(sara, thread, {
      kind: 'location',
      location: { label: 'Gate 2', location: { latitude: 33.31, longitude: 44.43 } },
      clientId: 'loc-1',
    });
    expect(sent).toMatchObject({ kind: 'location', location: { label: 'Gate 2', location: { latitude: 33.31, longitude: 44.43 } } });
    expect(sent.text).toBeUndefined();
    expect((await messages(ali, thread))[0].location?.label).toBe('Gate 2');
  });

  it('keeps one message per clientId (retries, double taps, parallel), per sender and chat, and retries are free', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    const other = await insertThread(api, 'direct', [sara.id, (await api.signUp({ name: 'Noor Hadi' })).id]);
    const input = text('On my way', 'same-client-id');
    const first = await send(sara, thread, input);
    const again = await send(sara, thread, input);
    const parallel = await Promise.all([send(sara, thread, input), send(sara, thread, input), send(sara, thread, input)]);
    expect(new Set([first.id, again.id, ...parallel.map((m) => m.id)]).size).toBe(1);
    expect((await messages(sara, thread)).filter((m) => m.clientId === 'same-client-id')).toHaveLength(1);
    // Repeats do not count towards the rate limit.
    for (let i = 0; i < 25; i += 1) await send(sara, thread, input);
    // The same clientId in another chat, or from another person, is another message.
    expect((await send(sara, other, input)).id).not.toBe(first.id);
    expect((await send(ali, thread, input)).id).not.toBe(first.id);
    // Only the first send told anyone.
    const sends = (await readEvents(api, ali.id)).filter((e) => e.ref.type === 'message.upserted' && e.ref.messageId === first.id);
    expect(sends).toHaveLength(1);
  });

  it('parallel first sends with the same clientId do not leave a rate-limit hit behind', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    await Promise.all([send(sara, thread, text('x', 'p1')), send(sara, thread, text('x', 'p1'))]);
    const [{ count }] = await api.db<{ count: number }[]>`select count(*)::int as count from app.rate_hits where key = ${`msg:${sara.id}`}`;
    expect(count).toBe(1);
  });

  it('allows 20 messages a minute: the 21st within 60 s is rate limited', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    for (let i = 0; i < 20; i += 1) await send(sara, thread, text(`Message ${i}`));
    const error = await expectServiceError(send(sara, thread, text('One more')), 'rate_limited');
    expect(error.retryAfterS).toBe(60);
    api.clock.advance(30_000);
    expect((await expectServiceError(send(sara, thread, text('Still too soon')), 'rate_limited')).retryAfterS).toBe(30);
    // Ali has his own allowance.
    await send(ali, thread, text('Hello'));
    api.clock.advance(30_000);
    await expect(send(sara, thread, text('Now it works'))).resolves.toMatchObject({ text: 'Now it works' });
    // The rejected tries stored nothing.
    expect((await messages(sara, thread, { limit: 200 })).filter((m) => m.text?.includes('too soon'))).toEqual([]);
  });

  it('sanitises text, caps it at 1000 characters and keeps markup as plain text', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    const say = (value: string) => send(sara, thread, text(value));
    expect((await say('  hi‮there\u0007 ')).text).toBe('hithere');
    expect((await say('a'.repeat(2000))).text).toHaveLength(LIMITS.message);
    expect((await say('line 1\r\n\r\n\r\n\r\nline 2')).text).toBe('line 1\n\nline 2');
    expect((await say('<b>hi</b> <script>alert(1)</script>')).text).toBe('<b>hi</b> <script>alert(1)</script>');
    const empty = await expectServiceError(say(' ​‮ '), 'invalid_input');
    expect(empty.details).toMatchObject({ field: 'text' });
    await expectServiceError(send(sara, thread, { kind: 'text', text: 'hi', clientId: '' }), 'invalid_input');
    await expectServiceError(
      send(sara, thread, { kind: 'location', location: { location: { latitude: 95, longitude: 44 } }, clientId: 'loc' }),
      'invalid_input',
    );
    await expectServiceError(sara.client.call('chat.send', thread, { kind: 'system', clientId: 'x' }), 'invalid_input');
  });
});

describe('price offers', () => {
  it('sends an offer about the chat booking, and a newer offer replaces my pending one', async () => {
    const { sara, ali, bookingId, threadId } = await bookingWorld();
    const first = await send(sara, threadId, offer(2000));
    expect(first.priceOffer).toEqual({ amount: 2000, currency: 'IQD', per: 'seat', status: 'pending', bookingId });
    const second = await send(sara, threadId, offer(2500, bookingId));
    const all = await messages(ali, threadId);
    expect(all.find((m) => m.id === first.id)?.priceOffer?.status).toBe('withdrawn');
    expect(all.find((m) => m.id === second.id)?.priceOffer?.status).toBe('pending');
    expect(all.find((m) => m.id === first.id)?.priceOffer?.respondedAt).toBe(api.clock.iso());
    // Ali's own offer does not touch Sara's pending one.
    await send(ali, threadId, offer(3000));
    expect((await messages(sara, threadId)).filter((m) => m.priceOffer?.status === 'pending')).toHaveLength(2);
  });

  it('finds the pair booking when the chat is not linked to one, and refuses without an active booking', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    await insertDriver(api, ali.id);
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    await expectServiceError(send(sara, thread, offer(2000)), 'conflict');
    const tripId = await insertTrip(api, ali.id);
    const bookingId = await insertBooking(api, tripId, sara.id, { status: 'confirmed' });
    expect((await send(sara, thread, offer(2000))).priceOffer?.bookingId).toBe(bookingId);
    // The driver can offer too (to the rider of the booking).
    expect((await send(ali, thread, offer(2200))).priceOffer?.bookingId).toBe(bookingId);
    await api.db`update app.bookings set status = 'cancelled', cancelled_by = 'rider' where id = ${bookingId}::uuid`;
    await expectServiceError(send(sara, thread, offer(2000)), 'conflict');
  });

  it('belongs to direct chats, the booking of this pair, and an active one', async () => {
    const { sara, ali, bookingId, threadId } = await bookingWorld();
    const noor = await api.signUp({ name: 'Noor Hadi' });
    const group = await insertThread(api, 'trip_group', [sara.id, ali.id, noor.id]);
    const inGroup = await expectServiceError(send(sara, group, offer(3000)), 'invalid_input');
    expect(inGroup.details).toMatchObject({ field: 'kind' });

    // A booking of someone else, a made-up one and a badly spelled one are not about this chat.
    const karwan = await api.signUp({ name: 'Karwan Omar' });
    await insertDriver(api, karwan.id);
    const otherTrip = await insertTrip(api, karwan.id);
    const otherBooking = await insertBooking(api, otherTrip, sara.id);
    for (const id of [otherBooking, crypto.randomUUID(), 'bk-1']) {
      const e = await expectServiceError(send(sara, threadId, offer(3000, id)), 'invalid_input');
      expect(e.details).toMatchObject({ field: 'priceOffer.bookingId' });
    }
    await expectServiceError(
      send(sara, threadId, { kind: 'price_offer', priceOffer: { amount: 0, currency: 'IQD', per: 'seat' }, clientId: 'zero' }),
      'invalid_input',
    );
    await api.db`update app.bookings set status = 'declined' where id = ${bookingId}::uuid`;
    await expectServiceError(send(sara, threadId, offer(3000, bookingId)), 'conflict');
  });

  it('accepting records the agreed price, withdraws other open offers and posts system.priceAgreed', async () => {
    const { sara, ali, bookingId, threadId } = await bookingWorld();
    const low = await send(sara, threadId, offer(1000));
    const counter = await send(ali, threadId, offer(3000));
    await takeEvents(api);

    // Own offers are not mine to answer; bad input and unknown offers are refused before anything changes.
    await expectServiceError(sara.client.call('chat.respondToPriceOffer', low.id, true), 'forbidden');
    await expectServiceError(sara.client.call('chat.respondToPriceOffer', counter.id, 'yes'), 'invalid_input');
    await expectServiceError(sara.client.call('chat.respondToPriceOffer', crypto.randomUUID(), true), 'not_found');
    await expectServiceError(sara.client.call('chat.respondToPriceOffer', 'msg-nope', true), 'not_found');
    expect(await agreedPriceOf(bookingId)).toBeNull();

    api.clock.advance(60_000);
    const accepted = await sara.client.call<ChatMessage>('chat.respondToPriceOffer', counter.id, true);
    expect(accepted.priceOffer).toMatchObject({ amount: 3000, status: 'accepted', respondedAt: new Date(api.clock.now()).toISOString() });
    expect((await messages(sara, threadId)).find((m) => m.id === low.id)?.priceOffer?.status).toBe('withdrawn');
    expect(await agreedPriceOf(bookingId)).toMatchObject({ amount: 3000, currency: 'IQD', per: 'seat', agreedAt: accepted.priceOffer?.respondedAt });
    expect((await booking(ali, bookingId)).agreedPrice?.amount).toBe(3000);
    expect((await messages(ali, threadId)).at(-1)).toMatchObject({
      kind: 'system',
      systemKey: 'system.priceAgreed',
      systemParams: { amount: 3000, per: 'seat', currency: 'IQD' },
    });
    const events = await takeEvents(api);
    for (const user of [sara, ali]) {
      const refs = events.filter((e) => e.userId === user.id).map((e) => e.ref);
      expect(refs).toContainEqual({ type: 'message.upserted', messageId: counter.id });
      expect(refs).toContainEqual({ type: 'booking.upserted', bookingId });
    }

    // Answering the same way again changes nothing; changing the answer is refused.
    const again = await sara.client.call<ChatMessage>('chat.respondToPriceOffer', counter.id, true);
    expect(again.priceOffer?.status).toBe('accepted');
    expect((await messages(sara, threadId)).filter((m) => m.systemKey === 'system.priceAgreed')).toHaveLength(1);
    await expectServiceError(sara.client.call('chat.respondToPriceOffer', counter.id, false), 'conflict');
    // The withdrawn one cannot be answered any more.
    await expectServiceError(ali.client.call('chat.respondToPriceOffer', low.id, true), 'conflict');
  });

  it('declining keeps the booking without a price', async () => {
    const { sara, ali, bookingId, threadId } = await bookingWorld();
    const mine = await send(sara, threadId, offer(500));
    const declined = await ali.client.call<ChatMessage>('chat.respondToPriceOffer', mine.id, false);
    expect(declined.priceOffer?.status).toBe('declined');
    expect(await agreedPriceOf(bookingId)).toBeNull();
    expect((await messages(sara, threadId)).some((m) => m.systemKey === 'system.priceAgreed')).toBe(false);
    expect((await sara.client.call<ChatMessage[]>('chat.listMessages', threadId))[0].priceOffer?.status).toBe('declined');
    await expectServiceError(ali.client.call('chat.respondToPriceOffer', mine.id, true), 'conflict');
    expect((await ali.client.call<ChatMessage>('chat.respondToPriceOffer', mine.id, false)).priceOffer?.status).toBe('declined');
  });

  it('refuses answers from outsiders, across a block, and once the booking is over', async () => {
    const { sara, ali, bookingId, threadId } = await bookingWorld();
    const noor = await api.signUp({ name: 'Noor Hadi' });
    const mine = await send(sara, threadId, offer(2000));
    await expectServiceError(noor.client.call('chat.respondToPriceOffer', mine.id, true), 'not_found');

    await insertBlock(api, ali.id, sara.id);
    await expectServiceError(ali.client.call('chat.respondToPriceOffer', mine.id, true), 'blocked');
    await api.db`delete from app.user_blocks`;
    await api.db`update app.bookings set status = 'cancelled', cancelled_by = 'rider' where id = ${bookingId}::uuid`;
    await expectServiceError(ali.client.call('chat.respondToPriceOffer', mine.id, true), 'conflict');
    expect((await messages(sara, threadId)).find((m) => m.id === mine.id)?.priceOffer?.status).toBe('pending');
  });

  it('two answers at once: one wins, a repeat of the same answer is fine, the opposite one is a conflict', async () => {
    const { sara, ali, bookingId, threadId } = await bookingWorld();
    const mine = await send(sara, threadId, offer(2000));
    const results = await Promise.allSettled([
      ali.client.call<ChatMessage>('chat.respondToPriceOffer', mine.id, true),
      ali.client.call<ChatMessage>('chat.respondToPriceOffer', mine.id, true),
      ali.client.call<ChatMessage>('chat.respondToPriceOffer', mine.id, false),
    ]);
    const done = results.filter((r): r is PromiseFulfilledResult<ChatMessage> => r.status === 'fulfilled');
    const final = (await messages(sara, threadId)).find((m) => m.id === mine.id)?.priceOffer?.status;
    expect(['accepted', 'declined']).toContain(final);
    for (const r of done) expect(r.value.priceOffer?.status).toBe(final);
    for (const r of results.filter((x) => x.status === 'rejected')) expect((r as PromiseRejectedResult).reason).toMatchObject({ code: 'conflict' });
    const agreed = (await messages(sara, threadId)).filter((m) => m.systemKey === 'system.priceAgreed');
    expect(agreed).toHaveLength(final === 'accepted' ? 1 : 0);
    expect(await agreedPriceOf(bookingId)).toEqual(final === 'accepted' ? expect.objectContaining({ amount: 2000 }) : null);
  });
});

describe('chat privacy', () => {
  it("never shows phone numbers, exact pickup points or other people's chats", async () => {
    const { sara, ali, threadId } = await bookingWorld();
    const noor = await api.signUp({ name: 'Noor Hadi' });
    await send(sara, threadId, text('Where do we meet?'));
    await send(ali, threadId, offer(2000));
    await send(sara, threadId, { kind: 'location', location: { label: 'Gate', location: { latitude: 33.31, longitude: 44.43 } }, clientId: 'l1' });
    const group = await insertThread(api, 'trip_group', [ali.id, noor.id]);
    await insertMessage(api, group, ali.id, { text: 'group only text' });

    const seenByNoor = JSON.stringify([
      await noor.client.call('chat.listThreads'),
      await noor.client.call('chat.openDirectThread', ali.id),
    ]);
    expect(seenByNoor).not.toContain('Where do we meet?');
    expect(seenByNoor).not.toContain(sara.id);

    const everything = JSON.stringify([
      await sara.client.call('chat.listThreads'),
      await sara.client.call('chat.getThread', threadId),
      await messages(sara, threadId),
      await ali.client.call('chat.listThreads'),
      await messages(ali, threadId),
    ]);
    for (const secret of [sara.phone, ali.phone, noor.phone, String(PICKUP_EXACT.latitude), String(PICKUP_EXACT.longitude)]) {
      expect(everything).not.toContain(secret);
    }
    expect(everything).not.toContain('phone');
    expect(everything).not.toContain('plate');
    expect(everything).not.toContain('direct_key');
  });

  it('shows the name of a deleted participant as Deleted user', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const gone = await insertUser(api, { displayName: 'Secret Name', deleted: true });
    const thread = await insertThread(api, 'direct', [sara.id, gone.id]);
    await insertMessage(api, thread, gone.id, { text: 'bye' });
    const view = await sara.client.withLang('ar').call<ChatThread>('chat.getThread', thread);
    expect(JSON.stringify(view)).not.toContain('Secret Name');
    expect(view.participants.find((p) => p.id === gone.id)?.displayName).not.toBe('Secret Name');
  });
});

describe('chat.setTyping', () => {
  it('tells the other people in the chat and stores nothing else', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const noor = await api.signUp({ name: 'Noor Hadi' });
    const group = await insertThread(api, 'trip_group', [sara.id, ali.id, noor.id]);
    await takeEvents(api);
    expect(await sara.client.call('chat.setTyping', group, true)).toBeNull();
    const events = await takeEvents(api);
    expect(events.map((e) => e.userId).sort()).toEqual([ali.id, noor.id].sort());
    for (const e of events) expect(e.ref).toEqual({ type: 'typing', threadId: group, userId: sara.id, isTyping: true });
    await sara.client.call('chat.setTyping', group, false);
    expect((await takeEvents(api)).every((e) => e.ref.type === 'typing' && !e.ref.isTyping)).toBe(true);
    const [{ count }] = await api.db<{ count: number }[]>`select count(*)::int as count from app.messages`;
    expect(count).toBe(0);
    await expectServiceError(sara.client.call('chat.setTyping', group, 'yes'), 'invalid_input');
  });

  it('says nothing across a block, and drops signals beyond 60 a minute, "stopped" included', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    await insertBlock(api, ali.id, sara.id);
    await takeEvents(api);
    await sara.client.call('chat.setTyping', thread, true);
    expect(await takeEvents(api)).toEqual([]);
    await api.db`delete from app.user_blocks`;
    // The blocked try above already used one of the 60.
    for (let i = 0; i < 59; i += 1) await sara.client.call('chat.setTyping', thread, true);
    expect(await takeEvents(api)).toHaveLength(59);
    await sara.client.call('chat.setTyping', thread, true);
    expect(await takeEvents(api)).toEqual([]);
    await sara.client.call('chat.setTyping', thread, false);
    expect(await takeEvents(api)).toEqual([]);
    // A minute later the window has moved on.
    api.clock.advance(61_000);
    await sara.client.call('chat.setTyping', thread, false);
    expect(await takeEvents(api)).toHaveLength(1);
  });

  it('limits "stopped typing" too: 150 calls in a minute store at most 60 events for the other person', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const noor = await api.signUp({ name: 'Noor Hadi' });
    const group = await insertThread(api, 'trip_group', [sara.id, ali.id, noor.id]);
    await takeEvents(api);
    for (let i = 0; i < 150; i += 1) await sara.client.call('chat.setTyping', group, false);
    const events = await takeEvents(api);
    expect(events.filter((e) => e.userId === ali.id)).toHaveLength(60);
    expect(events.filter((e) => e.userId === noor.id)).toHaveLength(60);
    expect(events.every((e) => e.ref.type === 'typing' && !e.ref.isTyping)).toBe(true);
    // Typing and stopped share the one limit, and other people have their own.
    await sara.client.call('chat.setTyping', group, true);
    await ali.client.call('chat.setTyping', group, true);
    expect((await takeEvents(api)).map((e) => e.userId).sort()).toEqual([sara.id, noor.id].sort());
  });
});

describe('chat.markRead', () => {
  it('moves my read mark, tells me and the senders, and is harmless to repeat', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const thread = await insertThread(api, 'direct', [sara.id, ali.id]);
    const m1 = await insertMessage(api, thread, ali.id, { text: 'one', createdAt: '2026-12-10T08:00:00.000Z' });
    await insertMessage(api, thread, sara.id, { text: 'mine', createdAt: '2026-12-10T08:01:00.000Z' });
    await takeEvents(api);
    expect(await sara.client.call('chat.markRead', thread)).toBeNull();
    const events = await takeEvents(api);
    expect(events.filter((e) => e.userId === sara.id).map((e) => e.ref)).toEqual([{ type: 'thread.upserted', threadId: thread }]);
    expect(events.filter((e) => e.userId === ali.id).map((e) => e.ref)).toEqual([{ type: 'message.upserted', messageId: m1 }]);
    await sara.client.call('chat.markRead', thread);
    expect((await takeEvents(api)).filter((e) => e.userId === ali.id)).toEqual([]);
    expect((await messages(ali, thread))[0].status).toBe('read');
  });
});

describe('chat in a request context', () => {
  it('does not need a seed world: a new user has no chats', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    expect(await sara.client.call('chat.listThreads')).toEqual([]);
    await withContext(api, { viewerId: sara.id }, async () => undefined);
  });
});
