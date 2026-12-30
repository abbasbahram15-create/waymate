/**
 * The demo end to end (plan F2 Step 7): sign in, find a driver near Baghdad, book a seat for tomorrow,
 * agree a price in chat. Simulated people answer on fake timers; the seed is fixed so the driver says yes.
 */
import { addDays, todayInBaghdad } from '@/utils/time';

import type { LatLng } from '../types';
import { createMockBackend, type MockBackend } from './index';
import { memoryTokenStore } from './context';
import { SEED_IDS } from './seed-ids';
import { REPLY_MAX_MS, simulatedDecision } from './simulation';
import { BAGHDAD, THURSDAY_NOON } from './test-helpers';

/** A seed whose simulated driver accepts the request below (80 % of seeds do). */
const SEED = 42;
const PICKUP: LatLng = { latitude: 33.3121, longitude: 44.4302 };

describe('demo flow: from sign-in to an agreed price', () => {
  let backend: MockBackend;

  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
    backend = createMockBackend({
      storage: null,
      tokenStore: memoryTokenStore(),
      latencyMs: 0,
      seed: SEED,
      ambient: false,
      appState: null,
      language: () => 'en',
      isGhost: () => false,
    });
  });
  afterEach(() => {
    backend.dispose();
    jest.useRealTimers();
  });

  it('books a seat for tomorrow and agrees 2,500 IQD per seat in chat', async () => {
    const { auth, profile, rides, chat } = backend.services;

    // 1. Sign in with a phone number (the demo shows the code instead of sending an SMS).
    const { requestId, demoCode } = await auth.requestCode('0770 123 4567');
    const { session, isNewUser } = await auth.verifyCode(requestId, demoCode ?? '');
    expect(session.userId).toBe(SEED_IDS.me);
    expect(isNewUser).toBe(true);
    await profile.updateMe({ displayName: 'Noor Hassan', languages: ['ar', 'en'] });
    const me = session.userId;

    // 2. Drivers near Baghdad with a trip tomorrow.
    const tomorrow = addDays(todayInBaghdad(new Date()), 1);
    const drivers = await rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 15_000, date: tomorrow, minSeats: 1 });
    expect(drivers.length).toBeGreaterThan(3);
    const mine = new Set((await rides.listMyBookings()).map((b) => b.trip.id));
    const pick = drivers.find((d) => d.nextTrips.some((t) => !mine.has(t.id)));
    const trip = pick?.nextTrips.find((t) => !mine.has(t.id));
    if (!pick || !trip) throw new Error('No bookable trip near Baghdad');
    expect(trip.date).toBe(tomorrow);
    expect(simulatedDecision(SEED, trip.id, me, 0).accept).toBe(true);

    // 3. Ask for a seat.
    const requested = await rides.requestBooking({ tripId: trip.id, seats: 1, pickup: { label: 'By the bakery', location: PICKUP } });
    expect(requested.status).toBe('requested');
    expect((await rides.getBooking(requested.id)).driver.vehicle.plate).toBeUndefined();

    // 4. The driver answers within 6 s.
    jest.advanceTimersByTime(REPLY_MAX_MS);
    const confirmed = await rides.getBooking(requested.id);
    expect(confirmed.booking.status).toBe('confirmed');
    expect(confirmed.driver.vehicle.plate).toBeDefined();
    const threadId = confirmed.booking.threadId ?? '';
    const afterAccept = await chat.listMessages(threadId);
    expect(afterAccept.map((m) => m.systemKey ?? m.text)).toEqual(
      expect.arrayContaining(['system.bookingRequested', 'system.bookingConfirmed', 'Your seat is confirmed. See you at the pickup point!']),
    );
    const groupId = confirmed.trip.groupThreadId ?? '';
    expect((await chat.getThread(groupId)).participants.map((p) => p.id)).toContain(me);

    // 5. Offer 2,500 IQD per seat.
    const offer = await chat.send(threadId, {
      kind: 'price_offer',
      priceOffer: { amount: 2500, currency: 'IQD', per: 'seat' },
      clientId: 'offer-1',
    });
    expect(offer.priceOffer).toMatchObject({ status: 'pending', bookingId: requested.id });

    // 6. The driver takes it within 6 s; the booking records the price.
    jest.advanceTimersByTime(REPLY_MAX_MS);
    const messages = await chat.listMessages(threadId);
    expect(messages.find((m) => m.id === offer.id)?.priceOffer?.status).toBe('accepted');
    expect(messages.slice(-2).map((m) => m.systemKey ?? m.text)).toEqual(['system.priceAgreed', 'Deal, that works for me. See you then!']);
    const { booking } = await rides.getBooking(requested.id);
    expect(booking.agreedPrice?.amount).toBe(2500);
    expect(booking.agreedPrice).toMatchObject({ currency: 'IQD', per: 'seat' });

    // The inbox shows the chat on top.
    const [latest] = await chat.listThreads();
    expect(latest.id).toBe(threadId);
  });
});
