import { LIMITS } from '@/utils/validation';

import type { ChatMessage, LanguageCode, SendMessageInput } from '../types';
import type { MockBackend } from './index';
import { ensureDirectThread } from './ops';
import { DEMO_USER_ID, SEED_IDS } from './seed-ids';
import { COUNTER_IQD, MIN_OFFER_IQD, REPLY_MAX_MS, REPLY_MIN_MS, replyKeyFor } from './simulation';
import {
  BAGHDAD,
  driverBackend,
  expectServiceError,
  recordEvents,
  signedInBackend,
  testBackend,
  THURSDAY_NOON,
} from './test-helpers';

const { ahmed: AHMED, mustafa: MUSTAFA, karwan: KARWAN } = SEED_IDS.drivers;
const T = SEED_IDS.threads;

let n = 0;
const text = (value: string, clientId = `c-${++n}`): SendMessageInput => ({ kind: 'text', text: value, clientId });
const offer = (
  amount: number,
  per: 'seat' | 'trip' = 'seat',
  currency: 'IQD' | 'USD' = 'IQD',
  bookingId?: string,
): SendMessageInput => ({ kind: 'price_offer', priceOffer: { amount, currency, per, bookingId }, clientId: `o-${++n}` });

async function messages(backend: MockBackend, threadId: string): Promise<ChatMessage[]> {
  return backend.services.chat.listMessages(threadId, { limit: 200 });
}

/** Messages after `since` (a message id), oldest first. */
async function after(backend: MockBackend, threadId: string, since: string): Promise<ChatMessage[]> {
  const all = await messages(backend, threadId);
  return all.slice(all.findIndex((m) => m.id === since) + 1);
}

describe('demo chat', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('lists my three seeded chats, newest first, with translated system messages and unread badges', async () => {
    const { backend } = await signedInBackend();
    const threads = await backend.services.chat.listThreads();
    expect(threads.map((t) => t.id).sort()).toEqual([T.ahmed, T.mustafa, T.tripGroup].sort());
    const times = threads.map((t) => Date.parse(t.updatedAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    const ahmed = threads.find((t) => t.id === T.ahmed);
    expect(ahmed?.unreadCount).toBe(1);
    expect(ahmed?.blockedByMe).toBe(false);
    expect(ahmed?.participants.map((p) => p.id).sort()).toEqual([AHMED, DEMO_USER_ID].sort());
    // Nobody's phone number travels with a chat.
    expect(JSON.stringify(threads)).not.toContain('+964');

    await backend.services.chat.markRead(T.ahmed);
    expect((await backend.services.chat.getThread(T.ahmed)).unreadCount).toBe(0);

    const ahmedMessages = await messages(backend, T.ahmed);
    expect(ahmedMessages.find((m) => m.systemKey === 'system.priceAgreed')?.systemParams).toEqual({
      amount: 3000,
      per: 'seat',
      currency: 'IQD',
    });
    expect(ahmedMessages.at(-1)?.text).toBeTruthy();
  });

  it('pages messages from the newest backwards, oldest first within a page', async () => {
    const { backend } = await signedInBackend();
    const all = await messages(backend, T.ahmed);
    expect(all).toHaveLength(7);
    const page1 = await backend.services.chat.listMessages(T.ahmed, { limit: 3 });
    expect(page1.map((m) => m.id)).toEqual(all.slice(4).map((m) => m.id));
    const page2 = await backend.services.chat.listMessages(T.ahmed, { limit: 3, before: page1[0].createdAt });
    expect(page2.map((m) => m.id)).toEqual(all.slice(1, 4).map((m) => m.id));
    const page3 = await backend.services.chat.listMessages(T.ahmed, { limit: 3, before: page2[0].createdAt });
    expect(page3.map((m) => m.id)).toEqual([all[0].id]);
    expect(await backend.services.chat.listMessages(T.ahmed, { before: page3[0].createdAt })).toEqual([]);
    await expectServiceError(backend.services.chat.listMessages(T.ahmed, { limit: 0 }), 'invalid_input');
    await expectServiceError(backend.services.chat.listMessages(T.ahmed, { limit: 201 }), 'invalid_input');
    await expectServiceError(backend.services.chat.listMessages(T.ahmed, { before: 'yesterday' }), 'invalid_input');
  });

  it('keeps one message per clientId (retries and double taps), per sender and chat', async () => {
    const { backend } = await signedInBackend();
    const input = text('On my way', 'same-client-id');
    const first = await backend.services.chat.send(T.ahmed, input);
    const again = await backend.services.chat.send(T.ahmed, input);
    const [x, y] = await Promise.all([
      backend.services.chat.send(T.ahmed, input),
      backend.services.chat.send(T.ahmed, input),
    ]);
    expect(new Set([first.id, again.id, x.id, y.id]).size).toBe(1);
    expect((await messages(backend, T.ahmed)).filter((m) => m.clientId === 'same-client-id')).toHaveLength(1);
    // Repeats are free: they do not count towards the rate limit.
    for (let i = 0; i < 25; i++) await backend.services.chat.send(T.ahmed, input);
    // The same clientId in another chat is another message.
    const elsewhere = await backend.services.chat.send(T.mustafa, input);
    expect(elsewhere.id).not.toBe(first.id);
  });

  it('allows 20 messages a minute: the 21st within 60 s is rate limited', async () => {
    const { backend } = await signedInBackend();
    for (let i = 0; i < 20; i++) {
      await backend.services.chat.send(i % 2 ? T.ahmed : T.tripGroup, text(`Message ${i}`));
    }
    const error = await expectServiceError(backend.services.chat.send(T.mustafa, text('One more')), 'rate_limited');
    expect(error.retryAfterS).toBe(60);
    jest.advanceTimersByTime(30_000);
    expect((await expectServiceError(backend.services.chat.send(T.ahmed, text('Still too soon')), 'rate_limited')).retryAfterS).toBe(30);
    jest.advanceTimersByTime(30_000);
    await expect(backend.services.chat.send(T.ahmed, text('Now it works'))).resolves.toMatchObject({ text: 'Now it works' });
  });

  it('sanitises text, caps it at 1000 characters and keeps markup as plain text', async () => {
    const { backend } = await signedInBackend();
    const send = (value: string) => backend.services.chat.send(T.ahmed, text(value));
    expect((await send('  hi\u202Ethere\u0007 ')).text).toBe('hithere');
    expect((await send('a'.repeat(2000))).text).toHaveLength(LIMITS.message);
    expect((await send('line 1\r\n\r\n\r\n\r\nline 2')).text).toBe('line 1\n\nline 2');
    expect((await send('<b>hi</b> <script>alert(1)</script>')).text).toBe('<b>hi</b> <script>alert(1)</script>');
    const empty = await expectServiceError(send(' \u200B\u202E '), 'invalid_input');
    expect(empty.details).toMatchObject({ field: 'text' });
    await expectServiceError(backend.services.chat.send(T.ahmed, { kind: 'text', text: 'hi', clientId: '' }), 'invalid_input');
    await expectServiceError(
      backend.services.chat.send(T.ahmed, { kind: 'location', location: { location: { latitude: 95, longitude: 44 } }, clientId: 'loc' }),
      'invalid_input',
    );
  });

  it('demo drivers read, type and reply within 2–6 s, in the language I use now', async () => {
    let lang: LanguageCode = 'ar';
    const { backend } = await signedInBackend(BAGHDAD, { language: () => lang });
    const { events } = recordEvents(backend);
    const sent = await backend.services.chat.send(T.ahmed, text('Hello!'));
    expect(sent.status).toBe('sent');
    jest.advanceTimersByTime(REPLY_MIN_MS - 1);
    expect(await after(backend, T.ahmed, sent.id)).toEqual([]);
    // Seen before the answer comes.
    expect((await messages(backend, T.ahmed)).find((m) => m.id === sent.id)?.status).toBe('read');

    jest.advanceTimersByTime(REPLY_MAX_MS - REPLY_MIN_MS + 1);
    const [reply, ...rest] = await after(backend, T.ahmed, sent.id);
    expect(rest).toEqual([]);
    expect(reply).toMatchObject({ senderId: AHMED, kind: 'text', text: 'أهلاً! كيف يمكنني مساعدتك؟' });
    const typing = events.filter((e) => e.type === 'typing' && e.userId === AHMED).map((e) => e.type === 'typing' && e.isTyping);
    expect(typing).toEqual([true, false]);

    // Canned replies are kept as keys, so they follow a language change.
    lang = 'ckb';
    expect((await messages(backend, T.ahmed)).find((m) => m.id === reply.id)?.text).toBe('سڵاو! چۆن یارمەتیت بدەم؟');
    lang = 'en';
    expect((await messages(backend, T.ahmed)).find((m) => m.id === reply.id)?.text).toBe('Hello! How can I help?');

    // A shared location gets its own answer.
    const location = await backend.services.chat.send(T.ahmed, {
      kind: 'location',
      location: { label: 'Gate 2', location: { latitude: 33.31, longitude: 44.43 } },
      clientId: 'loc-1',
    });
    jest.advanceTimersByTime(REPLY_MAX_MS);
    expect((await after(backend, T.ahmed, location.id)).map((m) => m.text)).toEqual(['Thanks, I can see the location.']);
  });

  it('picks canned replies from words in English, Arabic and Kurdish', () => {
    const pick = (value: string, role: 'driver' | 'rider' = 'driver') => replyKeyFor(value, role, () => 0);
    expect(pick("I'm outside")).toBe('demo.reply.outside');
    expect(pick('تأخرت ١٠ دقائق')).toBe('demo.reply.late');
    expect(pick('لە ڕێگام')).toBe('demo.reply.onMyWay');
    expect(pick('Where exactly?')).toBe('demo.reply.whereExactly');
    expect(pick('Where exactly?', 'rider')).toBe('demo.seed.riderAsk');
    expect(pick('شكد الأجرة؟')).toBe('demo.reply.price');
    expect(pick('سوپاس')).toBe('demo.reply.thanks');
    expect(pick('مرحبا')).toBe('demo.reply.greeting');
    expect(pick('The blue car')).toBe('demo.reply.generic1');
    expect(replyKeyFor('The blue car', 'driver', () => 0.99)).toBe('demo.reply.generic3');
  });

  it('demo drivers take offers of at least 2,000 IQD per seat and otherwise counter with 3,000', async () => {
    const { backend } = await signedInBackend();
    // Mustafa's trip: my request for 2 seats.
    const cases: [SendMessageInput, 'accepted' | 'declined'][] = [
      [offer(1999), 'declined'],
      [offer(MIN_OFFER_IQD), 'accepted'],
      [offer(2500), 'accepted'],
      [offer(3000, 'trip'), 'declined'], // 1,500 per seat
      [offer(4000, 'trip'), 'accepted'], // 2,000 per seat
      [offer(1, 'seat', 'USD'), 'declined'],
      [offer(2, 'seat', 'USD'), 'accepted'],
    ];
    for (const [input, expected] of cases) {
      const mine = await backend.services.chat.send(T.mustafa, input);
      expect(mine.priceOffer).toMatchObject({ status: 'pending', bookingId: SEED_IDS.bookings.requested });
      jest.advanceTimersByTime(REPLY_MAX_MS);
      const all = await messages(backend, T.mustafa);
      expect(all.find((m) => m.id === mine.id)?.priceOffer?.status).toBe(expected);
      const answer = await after(backend, T.mustafa, mine.id);
      if (expected === 'accepted') {
        expect(answer.map((m) => m.systemKey ?? m.text)).toEqual(['system.priceAgreed', 'Deal, that works for me. See you then!']);
        expect((await backend.services.rides.getBooking(SEED_IDS.bookings.requested)).booking.agreedPrice).toMatchObject({
          amount: input.priceOffer?.amount,
          currency: input.priceOffer?.currency,
          per: input.priceOffer?.per,
        });
      } else {
        expect(answer.map((m) => m.text ?? m.kind)).toEqual(["That's a bit low for me. How about this?", 'price_offer']);
        expect(answer[1]).toMatchObject({
          senderId: MUSTAFA,
          priceOffer: { amount: COUNTER_IQD, currency: 'IQD', per: 'seat', status: 'pending', bookingId: SEED_IDS.bookings.requested },
        });
      }
    }
  });

  it('accepting a counter-offer sets Booking.agreedPrice and posts system.priceAgreed', async () => {
    const { backend } = await signedInBackend();
    const { events } = recordEvents(backend);
    const low = await backend.services.chat.send(T.mustafa, offer(1000));
    jest.advanceTimersByTime(REPLY_MAX_MS);
    const counter = (await after(backend, T.mustafa, low.id)).find((m) => m.kind === 'price_offer');
    if (!counter) throw new Error('No counter-offer');

    // My own offer is not mine to answer; bad input is refused before anything changes.
    await expectServiceError(backend.services.chat.respondToPriceOffer(low.id, true), 'forbidden');
    await expectServiceError(backend.services.chat.respondToPriceOffer(counter.id, 'yes' as unknown as boolean), 'invalid_input');
    await expectServiceError(backend.services.chat.respondToPriceOffer('msg-nope', true), 'not_found');

    const accepted = await backend.services.chat.respondToPriceOffer(counter.id, true);
    expect(accepted.priceOffer).toMatchObject({ amount: COUNTER_IQD, status: 'accepted' });
    expect(accepted.priceOffer?.respondedAt).toBe(new Date(THURSDAY_NOON.getTime() + REPLY_MAX_MS).toISOString());
    const { booking } = await backend.services.rides.getBooking(SEED_IDS.bookings.requested);
    expect(booking.agreedPrice).toEqual({ amount: COUNTER_IQD, currency: 'IQD', per: 'seat', agreedAt: accepted.priceOffer?.respondedAt });
    const last = (await messages(backend, T.mustafa)).at(-1);
    expect(last).toMatchObject({ kind: 'system', systemKey: 'system.priceAgreed', systemParams: { amount: COUNTER_IQD, per: 'seat', currency: 'IQD' } });
    expect(events.some((e) => e.type === 'booking.upserted' && e.booking.id === booking.id && e.booking.agreedPrice?.amount === COUNTER_IQD)).toBe(true);

    // Answering again the same way changes nothing; changing the answer is refused.
    const again = await backend.services.chat.respondToPriceOffer(counter.id, true);
    expect(again.priceOffer?.status).toBe('accepted');
    expect((await messages(backend, T.mustafa)).filter((m) => m.systemKey === 'system.priceAgreed')).toHaveLength(1);
    await expectServiceError(backend.services.chat.respondToPriceOffer(counter.id, false), 'conflict');
  });

  it('refuses to answer an offer in a chat with someone I blocked', async () => {
    const { backend } = await signedInBackend();
    const low = await backend.services.chat.send(T.mustafa, offer(1000));
    jest.advanceTimersByTime(REPLY_MAX_MS);
    const counter = (await after(backend, T.mustafa, low.id)).find((m) => m.kind === 'price_offer');
    if (!counter) throw new Error('No counter-offer');
    await backend.services.profile.block(MUSTAFA);
    await expectServiceError(backend.services.chat.respondToPriceOffer(counter.id, true), 'blocked');
    expect((await messages(backend, T.mustafa)).find((m) => m.id === counter.id)?.priceOffer?.status).toBe('pending');
  });

  it('a newer offer replaces my pending one; offers belong to the chat booking and to direct chats', async () => {
    const { backend } = await signedInBackend();
    const first = await backend.services.chat.send(T.mustafa, offer(2000));
    const second = await backend.services.chat.send(T.mustafa, offer(2500));
    let all = await messages(backend, T.mustafa);
    expect(all.find((m) => m.id === first.id)?.priceOffer?.status).toBe('withdrawn');
    expect(all.find((m) => m.id === second.id)?.priceOffer?.status).toBe('pending');
    jest.advanceTimersByTime(REPLY_MAX_MS);
    all = await messages(backend, T.mustafa);
    expect(all.find((m) => m.id === second.id)?.priceOffer?.status).toBe('accepted');
    expect((await backend.services.rides.getBooking(SEED_IDS.bookings.requested)).booking.agreedPrice?.amount).toBe(2500);

    // Group chats have no price offers; an offer names a booking of this pair, and an active one.
    const inGroup = await expectServiceError(backend.services.chat.send(T.tripGroup, offer(3000)), 'invalid_input');
    expect(inGroup.details).toMatchObject({ field: 'kind' });
    const otherPair = await expectServiceError(
      backend.services.chat.send(T.mustafa, offer(3000, 'seat', 'IQD', SEED_IDS.bookings.confirmed)),
      'invalid_input',
    );
    expect(otherPair.details).toMatchObject({ field: 'priceOffer.bookingId' });
    await backend.services.rides.cancelBooking(SEED_IDS.bookings.requested);
    await expectServiceError(backend.services.chat.send(T.mustafa, offer(3000, 'seat', 'IQD', SEED_IDS.bookings.requested)), 'conflict');
    await expectServiceError(
      backend.services.chat.send(T.mustafa, { kind: 'price_offer', priceOffer: { amount: 0, currency: 'IQD', per: 'seat' }, clientId: 'zero' }),
      'invalid_input',
    );
  });

  it('simulated riders take a driver offer up to 4,000 IQD per seat', async () => {
    const { backend } = await driverBackend();
    const thread = 'th-maryam-me';
    const high = await backend.services.chat.send(thread, offer(5000));
    jest.advanceTimersByTime(REPLY_MAX_MS);
    const answer = await after(backend, thread, high.id);
    expect(answer.map((m) => m.text ?? m.kind)).toEqual(["That's a bit much for me. Could you do this price?", 'price_offer']);
    expect(answer[1].priceOffer).toMatchObject({ amount: COUNTER_IQD, per: 'seat', status: 'pending' });

    const fair = await backend.services.chat.send(thread, offer(3500));
    jest.advanceTimersByTime(REPLY_MAX_MS);
    expect((await after(backend, thread, fair.id)).map((m) => m.systemKey ?? m.text)).toEqual(['system.priceAgreed', 'Okay, agreed.']);
    expect(backend.ctx.db.bookings[SEED_IDS.myDriver.requests[1]].agreedPrice?.amount).toBe(3500);
  });

  it('blocking hides our direct chat (not the trip group) and stops messages both ways', async () => {
    const { backend, me } = await signedInBackend();
    await backend.services.profile.block(AHMED);
    const ids = (await backend.services.chat.listThreads()).map((t) => t.id);
    expect(ids).not.toContain(T.ahmed);
    expect(ids).toEqual(expect.arrayContaining([T.mustafa, T.tripGroup]));
    expect((await backend.services.chat.getThread(T.ahmed)).blockedByMe).toBe(true);
    await expectServiceError(backend.services.chat.send(T.ahmed, text('Hello?')), 'blocked');
    // Opening the chat from the profile still works (the screen offers "Unblock").
    expect((await backend.services.chat.openDirectThread(AHMED)).id).toBe(T.ahmed);
    // The trip group keeps working.
    await expect(backend.services.chat.send(T.tripGroup, text('See you all tomorrow'))).resolves.toBeTruthy();

    await backend.services.profile.unblock(AHMED);
    expect((await backend.services.chat.listThreads()).map((t) => t.id)).toContain(T.ahmed);
    const hello = await backend.services.chat.send(T.ahmed, text('Sorry, wrong button'));

    // Someone who blocked me (even while answering): I can see our old chat, but cannot write or open a new one.
    backend.ctx.db.users[KARWAN].blocked.push(me);
    backend.ctx.db.users[AHMED].blocked.push(me);
    jest.advanceTimersByTime(REPLY_MAX_MS);
    expect(await after(backend, T.ahmed, hello.id)).toEqual([]);
    await expectServiceError(backend.services.chat.send(T.ahmed, text('Hello?')), 'blocked');
    await expectServiceError(backend.services.chat.openDirectThread(KARWAN), 'blocked');
    expect((await backend.services.chat.listThreads()).map((t) => t.id)).toContain(T.ahmed);
  });

  it('opens one direct chat per pair, keeps only context of that pair, and lists it once used', async () => {
    const { backend, me } = await signedInBackend();
    const thread = await backend.services.chat.openDirectThread(KARWAN, {
      tripId: SEED_IDS.trips.karwanTomorrowMorning,
      bookingId: SEED_IDS.bookings.confirmed, // Ahmed's booking: not ours
    });
    expect(thread).toMatchObject({ kind: 'direct', tripId: SEED_IDS.trips.karwanTomorrowMorning, unreadCount: 0 });
    expect(thread.bookingId).toBeUndefined();
    expect(thread.participants.map((p) => p.id).sort()).toEqual([KARWAN, me].sort());
    expect((await backend.services.chat.openDirectThread(KARWAN)).id).toBe(thread.id);
    expect((await backend.services.chat.listThreads()).map((t) => t.id)).not.toContain(thread.id);
    await backend.services.chat.send(thread.id, text('Hi, do you go to Mansour?'));
    expect((await backend.services.chat.listThreads())[0].id).toBe(thread.id);

    const self = await expectServiceError(backend.services.chat.openDirectThread(me), 'invalid_input');
    expect(self.details).toMatchObject({ field: 'otherUserId' });
    await expectServiceError(backend.services.chat.openDirectThread('usr-nobody'), 'not_found');
  });

  it("keeps other people's chats private and needs a signed-in user", async () => {
    const { backend } = await signedInBackend();
    const theirs = ensureDirectThread(backend.ctx, AHMED, KARWAN);
    await expectServiceError(backend.services.chat.getThread(theirs.id), 'not_found');
    await expectServiceError(backend.services.chat.listMessages(theirs.id), 'not_found');
    await expectServiceError(backend.services.chat.send(theirs.id, text('Hi')), 'not_found');
    await expectServiceError(backend.services.chat.markRead(theirs.id), 'not_found');
    await expectServiceError(backend.services.chat.getThread('th-nope'), 'not_found');

    await backend.services.auth.signOut();
    await expectServiceError(backend.services.chat.listThreads(), 'unauthorized');
    await expectServiceError(backend.services.chat.send(T.ahmed, text('Hi')), 'unauthorized');

    const fresh = testBackend();
    await expectServiceError(fresh.services.chat.listThreads(), 'unauthorized');
  });
});
