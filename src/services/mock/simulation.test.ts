import { distanceM } from '@/utils/geo';
import { addDays, todayInBaghdad } from '@/utils/time';

import type { LivePhase, NewTripInput, ServiceEvent } from '../types';
import { DEMO_PHONE, SEED_IDS } from './seed-ids';
import { REPLY_MAX_MS } from './simulation';
import {
  BAGHDAD,
  driverBackend,
  expectServiceError,
  recordEvents,
  signedInBackend,
  signIn,
  testBackend,
  THURSDAY_NOON,
} from './test-helpers';


function livePhases(events: ServiceEvent[]): LivePhase[] {
  const phases: LivePhase[] = [];
  for (const e of events) {
    if (e.type === 'live.updated' && phases.at(-1) !== e.state.phase) phases.push(e.state.phase);
  }
  return phases;
}

function newTrip(dayOffset: number): NewTripInput {
  return {
    date: addDays(todayInBaghdad(new Date()), dayOffset),
    departureTime: '09:15',
    flexMinutes: 10,
    from: { label: 'Home', location: BAGHDAD, baseKind: 'home' },
    to: { label: 'Mansour', location: { latitude: 33.3172, longitude: 44.3495 } },
    seatsTotal: 3,
  };
}

describe('demo simulation', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('"Simulate trip day" drives my driver to my pickup, waits, and takes me to the destination', async () => {
    const { backend } = await signedInBackend();
    const { events } = recordEvents(backend);
    const bookingId = SEED_IDS.bookings.confirmed;
    const tripId = SEED_IDS.trips.ahmedTomorrowMorning;
    await backend.services.demo?.simulateTripDay(bookingId);

    const trip = await backend.services.rides.getTrip(tripId);
    expect(trip.status).toBe('in_progress');
    expect(trip.date).toBe(todayInBaghdad(new Date()));
    const start = await backend.services.rides.getLiveTrip(tripId);
    expect(start.phase).toBe('driver_en_route');
    expect(start.etaToPickupS).toBeGreaterThan(0);
    const { booking } = await backend.services.rides.getBooking(bookingId);
    expect(distanceM(start.driverLocation ?? BAGHDAD, booking.pickup.location)).toBeGreaterThan(1000);
    const chat = await backend.services.chat.listMessages(SEED_IDS.threads.ahmed);
    expect(chat.at(-1)?.text).toBe("I'm on my way to pick you up.");

    // About a minute to the pickup, a 15 s wait, about a minute of riding.
    jest.advanceTimersByTime(30_000);
    const halfway = await backend.services.rides.getLiveTrip(tripId);
    expect(halfway.phase).toBe('driver_en_route');
    expect(halfway.etaToPickupS ?? 0).toBeLessThan(start.etaToPickupS ?? 0);
    jest.advanceTimersByTime(31_000);
    const arrived = await backend.services.rides.getLiveTrip(tripId);
    expect(arrived).toMatchObject({ phase: 'arrived_at_pickup', etaToPickupS: 0 });
    expect(distanceM(arrived.driverLocation ?? BAGHDAD, booking.pickup.location)).toBeLessThan(5);
    expect((await backend.services.chat.listMessages(SEED_IDS.threads.ahmed)).at(-1)?.text).toBe("I've arrived at the pickup point.");

    jest.advanceTimersByTime(15_000);
    expect((await backend.services.rides.getLiveTrip(tripId)).phase).toBe('on_board');
    expect((await backend.services.rides.getBooking(bookingId)).booking.pickedUpAt).toBeDefined();

    jest.advanceTimersByTime(61_000);
    expect((await backend.services.rides.getLiveTrip(tripId)).phase).toBe('completed');
    expect((await backend.services.rides.getTrip(tripId)).status).toBe('completed');
    expect(livePhases(events)).toEqual(['driver_en_route', 'arrived_at_pickup', 'on_board', 'completed']);

    // The drive is over: no more updates.
    const count = events.length;
    jest.advanceTimersByTime(60_000);
    expect(events.filter((e) => e.type === 'live.updated')).toHaveLength(
      events.slice(0, count).filter((e) => e.type === 'live.updated').length,
    );
  });

  it('simulates only my own confirmed bookings', async () => {
    const { backend } = await signedInBackend();
    await expectServiceError(backend.services.demo?.simulateTripDay(SEED_IDS.bookings.requested) ?? Promise.resolve(), 'conflict');
    await expectServiceError(backend.services.demo?.simulateTripDay('bk-nope') ?? Promise.resolve(), 'not_found');

    const { backend: driver } = await driverBackend();
    // Bilal's seat on my own trip: I am the driver, not the rider.
    await expectServiceError(driver.services.demo?.simulateTripDay(SEED_IDS.myDriver.confirmed) ?? Promise.resolve(), 'not_found');
  });

  it('a simulated rider thanks me after I accept them, and asks for seats on trips I post', async () => {
    const { backend } = await driverBackend();
    const [hawreBooking] = SEED_IDS.myDriver.requests;
    await backend.services.rides.respondToBooking(hawreBooking, true);
    jest.advanceTimersByTime(REPLY_MAX_MS);
    const thanks = await backend.services.chat.listMessages('th-hawre-me');
    expect(thanks.at(-1)).toMatchObject({ senderId: SEED_IDS.riders.hawre, text: 'Thank you for accepting my request!' });

    const { events } = recordEvents(backend);
    const posted = [];
    for (const day of [2, 3, 4, 5]) posted.push(await backend.services.rides.postTrip(newTrip(day)));
    jest.advanceTimersByTime(19_999);
    expect(events.filter((e) => e.type === 'booking.upserted')).toEqual([]);
    jest.advanceTimersByTime(20_001);
    const requests = (await Promise.all(posted.map((t) => backend.services.rides.listTripBookings(t.id)))).flat();
    expect(requests.length).toBeGreaterThan(0);
    for (const r of requests) {
      expect(r.booking).toMatchObject({ status: 'requested', seats: 1 });
      // In our direct chat (the one we already have, if any).
      const messages = await backend.services.chat.listMessages(r.booking.threadId ?? '');
      expect(messages.slice(-2).map((m) => m.systemKey ?? m.text)).toEqual([
        'Hello, can you pick me up near the main road?',
        'system.bookingRequested',
      ]);
    }
    expect(events.filter((e) => e.type === 'booking.upserted')).toHaveLength(requests.length);
  });

  it('keeps the map alive while someone listens: new reports, traffic changes, expired reports swept', async () => {
    const backend = testBackend({ ambient: true });
    await backend.services.demo?.ensureSeeded?.(BAGHDAD);
    await signIn(backend, DEMO_PHONE);
    const expiring = Object.values(backend.ctx.db.reports).find((r) => r.reporterId !== backend.ctx.userId);
    if (!expiring) throw new Error('No seeded report');
    expiring.expiresAt = new Date(Date.now() + 10_000).toISOString();

    const { events, stop } = recordEvents(backend);
    jest.advanceTimersByTime(30_000);
    expect(events).toContainEqual({ type: 'report.removed', reportId: expiring.id });
    expect(backend.ctx.db.reports[expiring.id]).toBeUndefined();
    jest.advanceTimersByTime(30_000);
    expect(events.some((e) => e.type === 'traffic.updated' && e.segments.length === 3)).toBe(true);
    jest.advanceTimersByTime(30_000);
    expect(events.some((e) => e.type === 'report.upserted')).toBe(true);

    stop();
    const count = events.length;
    jest.advanceTimersByTime(10 * 60_000);
    expect(events).toHaveLength(count);
    backend.dispose();
  });
});
