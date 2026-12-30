import { PRIVACY_GRID_M } from '@/config/app';
import { distanceM } from '@/utils/geo';
import { snapToGrid } from '@/utils/privacy';
import { addDays, timeOfDayOf, todayInBaghdad } from '@/utils/time';

import type { BookingRequestInput, LatLng } from '../types';
import type { MockBackend } from './index';
import { DEMO_USER_ID, SEED_IDS } from './seed-ids';
import { ACCEPT_RATE, REPLY_MAX_MS, REPLY_MIN_MS, simulatedDecision } from './simulation';
import {
  BAGHDAD,
  driverBackend,
  expectServiceError,
  pathsEndingWith,
  recordEvents,
  signedInBackend,
  THURSDAY_NOON,
} from './test-helpers';

const GRID = PRIVACY_GRID_M.driverBase;
const PICKUP: LatLng = { latitude: 33.3121, longitude: 44.4302 };
const tomorrow = () => addDays(todayInBaghdad(new Date()), 1);

function request(tripId: string, seats = 1, extra: Partial<BookingRequestInput> = {}): BookingRequestInput {
  return { tripId, seats, pickup: { label: 'Near the pharmacy', location: PICKUP }, ...extra };
}

function plates(backend: MockBackend): string[] {
  return Object.values(backend.ctx.db.drivers).map((d) => d.vehicle.plate);
}

describe('demo rides, rider side', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('lists drivers near me with bases only as 500 m grid cells (never the exact point, plate or phone)', async () => {
    const { backend } = await signedInBackend();
    const list = await backend.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 15_000 });
    expect(list.length).toBeGreaterThanOrEqual(10);
    // Walk every returned object: no private field anywhere.
    expect(pathsEndingWith(list, ['exact', 'plate', 'phone'])).toEqual([]);
    const json = JSON.stringify(list);
    for (const plate of plates(backend)) expect(json).not.toContain(plate);

    for (const summary of list) {
      const record = backend.ctx.db.drivers[summary.driver.userId];
      for (const base of summary.driver.bases) {
        const exact = record.bases.find((b) => b.kind === base.kind)?.exact;
        if (!exact) throw new Error('missing base');
        expect(base.approxCenter).toEqual(snapToGrid(exact, GRID));
        expect(base.approxCenter).not.toEqual(exact);
        expect(json).not.toContain(String(exact.latitude));
        expect(base.approxRadiusM).toBeGreaterThanOrEqual(GRID);
        expect(base.areaName.length).toBeGreaterThan(0);
      }
      // Distances are rounded to 100 m and measured from the public centre.
      expect(summary.distanceM % 100).toBe(0);
      expect(summary.distanceM).toBeGreaterThanOrEqual(100);
      expect(summary.driver.vehicle.plateMasked).toContain('••');
      expect(summary.nextTrips.length).toBeGreaterThan(0);
      expect(summary.nextTrips.length).toBeLessThanOrEqual(3);
      for (const trip of summary.nextTrips) {
        expect(trip.seatsTotal - trip.seatsBooked).toBeGreaterThanOrEqual(1);
        if (trip.from.baseKind) expect(trip.from.location).toEqual(snapToGrid(trip.from.location, GRID));
        if (trip.to.baseKind) expect(trip.to.location).toEqual(snapToGrid(trip.to.location, GRID));
      }
    }
    const distances = list.map((s) => s.distanceM);
    expect([...distances].sort((a, b) => a - b)).toEqual(distances);
    // I never see myself.
    expect(list.some((s) => s.driver.userId === DEMO_USER_ID)).toBe(false);
  });

  it('filters by day, time of day, seats and verification', async () => {
    const { backend } = await signedInBackend();
    const all = await backend.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 15_000 });
    expect(all.some((s) => s.driver.verification !== 'verified')).toBe(true);

    const day = tomorrow();
    const filtered = await backend.services.rides.listNearbyDrivers({
      center: BAGHDAD,
      radiusM: 15_000,
      date: day,
      timeOfDay: 'evening',
      minSeats: 3,
      verifiedOnly: true,
    });
    expect(filtered.length).toBeGreaterThan(0);
    for (const s of filtered) {
      expect(s.driver.verification).toBe('verified');
      expect(s.driver.profile.driverVerified).toBe(true);
      for (const t of s.nextTrips) {
        expect(t.date).toBe(day);
        expect(timeOfDayOf(t.departureTime)).toBe('evening');
        expect(t.seatsTotal - t.seatsBooked).toBeGreaterThanOrEqual(3);
      }
    }
    // Too far ahead: nothing.
    expect(await backend.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 15_000, date: addDays(day, 8) })).toEqual([]);
    // A tight radius keeps only the drivers whose public centre is inside it.
    const close = await backend.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 1500 });
    for (const s of close) expect(s.distanceM).toBeLessThanOrEqual(1500);
    await expectServiceError(
      backend.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 15_000, minSeats: 9 }),
      'invalid_input',
    );
  });

  it('hides drivers I blocked', async () => {
    const { backend } = await signedInBackend();
    await backend.services.profile.block(SEED_IDS.drivers.karwan);
    const list = await backend.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 15_000 });
    expect(list.some((s) => s.driver.userId === SEED_IDS.drivers.karwan)).toBe(false);
    await expectServiceError(
      backend.services.rides.requestBooking(request(SEED_IDS.trips.karwanTomorrowMorning)),
      'blocked',
    );
  });

  it('shows a driver profile, trips and reviews without private fields', async () => {
    const { backend } = await signedInBackend();
    const id = SEED_IDS.drivers.karwan;
    const driver = await backend.services.rides.getDriver(id);
    const trips = await backend.services.rides.listDriverTrips(id);
    const reviews = await backend.services.rides.listDriverReviews(id);
    expect(driver.vehicle.plate).toBeUndefined();
    expect(pathsEndingWith([driver, trips, reviews], ['exact', 'plate', 'phone'])).toEqual([]);
    expect(trips.length).toBeGreaterThan(0);
    expect(trips.every((t) => t.driverId === id && t.status === 'scheduled')).toBe(true);
    expect(trips.map((t) => `${t.date} ${t.departureTime}`)).toEqual(
      trips.map((t) => `${t.date} ${t.departureTime}`).sort(),
    );
    expect(reviews.length).toBeGreaterThan(0);
    expect(reviews.every((r) => r.stars >= 1 && r.stars <= 5 && r.author.id !== id)).toBe(true);
    await expectServiceError(backend.services.rides.getDriver('drv-nobody'), 'not_found');
  });

  it("shows other people's riders on a trip by first name only", async () => {
    const { backend } = await signedInBackend();
    const { ctx } = backend;
    const trip = Object.values(ctx.db.trips).find((t) =>
      Object.values(ctx.db.bookings).some(
        (b) => b.tripId === t.id && b.status === 'confirmed' && b.riderId !== DEMO_USER_ID,
      ) && !Object.values(ctx.db.bookings).some((b) => b.tripId === t.id && b.riderId === DEMO_USER_ID),
    );
    if (!trip) throw new Error('no trip with riders');
    const view = await backend.services.rides.getTrip(trip.id);
    expect(view.riders?.length).toBeGreaterThan(0);
    for (const rider of view.riders ?? []) {
      expect(rider.displayName.trim()).not.toContain(' ');
      expect(rider.avatarUrl).toBeUndefined();
    }
    expect(view.groupThreadId).toBeUndefined();
    // On my own trip I see the group chat.
    const mine = await backend.services.rides.getTrip(SEED_IDS.trips.ahmedTomorrowMorning);
    expect(mine.groupThreadId).toBe(SEED_IDS.threads.tripGroup);
  });

  it('refuses more seats than are left', async () => {
    const { backend } = await signedInBackend();
    const tripId = SEED_IDS.trips.karwanTomorrowMorning;
    const trip = await backend.services.rides.getTrip(tripId);
    const left = trip.seatsTotal - trip.seatsBooked;
    const e = await expectServiceError(backend.services.rides.requestBooking(request(tripId, left + 1)), 'seats_unavailable');
    expect(e.details?.seatsLeft).toBe(left);
    await expectServiceError(backend.services.rides.requestBooking(request(tripId, 0)), 'invalid_input');
    // Seats typed in Arabic-Indic digits are fine.
    await expect(
      backend.services.rides.requestBooking({ ...request(tripId), seats: '٢' as unknown as number }),
    ).resolves.toMatchObject({ seats: 2, status: 'requested' });
  });

  it('turns a second active request for the same trip (double tap) into a conflict', async () => {
    const { backend } = await signedInBackend();
    const tripId = SEED_IDS.trips.karwanTomorrowMorning;
    const results = await Promise.allSettled([
      backend.services.rides.requestBooking(request(tripId)),
      backend.services.rides.requestBooking(request(tripId)),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    expect(ok).toHaveLength(1);
    const failed = results.find((r) => r.status === 'rejected');
    expect(failed?.status === 'rejected' && failed.reason).toMatchObject({ code: 'conflict' });
    const first = ok[0].status === 'fulfilled' ? ok[0].value : null;
    expect(failed?.status === 'rejected' && failed.reason.details?.bookingId).toBe(first?.id);
    // After cancelling, asking again is fine.
    await backend.services.rides.cancelBooking(first?.id ?? '', 'Plans changed');
    await expect(backend.services.rides.requestBooking(request(tripId))).resolves.toMatchObject({ status: 'requested' });
  });

  it('creates a requested booking with its chat and validates the input', async () => {
    const { backend } = await signedInBackend();
    const { events } = recordEvents(backend);
    const booking = await backend.services.rides.requestBooking(
      request(SEED_IDS.trips.karwanTomorrowMorning, 1, {
        note: `Two small\u202E bags ${'.'.repeat(300)}`,
        dropoff: { label: 'Mansour' },
      }),
    );
    expect(booking).toMatchObject({ status: 'requested', riderId: DEMO_USER_ID, driverId: SEED_IDS.drivers.karwan });
    expect(booking.pickup).toEqual({ label: 'Near the pharmacy', location: PICKUP });
    expect(booking.note?.length).toBe(140);
    expect(booking.note?.startsWith('Two small bags')).toBe(true);
    expect(booking.threadId).toBeDefined();
    const messages = await backend.services.chat.listMessages(booking.threadId ?? '');
    expect(messages.at(-1)).toMatchObject({ kind: 'system', systemKey: 'system.bookingRequested', systemParams: { seats: 1, name: 'Noor' } });
    expect(events).toContainEqual({ type: 'booking.upserted', booking: expect.objectContaining({ id: booking.id }) });

    await expectServiceError(
      backend.services.rides.requestBooking(
        request(SEED_IDS.trips.mustafaTomorrowEvening, 1, { pickup: { label: 'Kuwait', location: { latitude: 29.37, longitude: 47.98 } } }),
      ),
      'invalid_input',
    );
    await expectServiceError(backend.services.rides.requestBooking(request('trip-nope')), 'not_found');
  });

  it('refuses trips that have left or are outside the booking window', async () => {
    const { backend } = await signedInBackend();
    jest.advanceTimersByTime(24 * 3_600_000); // Friday noon: Ahmed's Friday 07:30 trip has left
    await expectServiceError(
      backend.services.rides.requestBooking(request(SEED_IDS.trips.karwanTomorrowMorning)),
      'conflict',
    );
  });

  it('gives the rider the full plate only once the booking is confirmed', async () => {
    const { backend } = await signedInBackend();
    const confirmed = await backend.services.rides.getBooking(SEED_IDS.bookings.confirmed);
    expect(confirmed.booking.status).toBe('confirmed');
    expect(confirmed.driver.vehicle.plate).toBe(backend.ctx.db.drivers[SEED_IDS.drivers.ahmed].vehicle.plate);
    expect(confirmed.booking.agreedPrice).toMatchObject({ amount: 3000, currency: 'IQD', per: 'seat' });

    const requested = await backend.services.rides.getBooking(SEED_IDS.bookings.requested);
    expect(requested.booking.status).toBe('requested');
    expect(requested.driver.vehicle.plate).toBeUndefined();
    expect(requested.driver.vehicle.plateMasked).toContain('••');
    expect(JSON.stringify(requested)).not.toContain(backend.ctx.db.drivers[SEED_IDS.drivers.mustafa].vehicle.plate);

    const mine = await backend.services.rides.listMyBookings();
    expect(mine.map((b) => b.booking.id).sort()).toEqual([SEED_IDS.bookings.confirmed, SEED_IDS.bookings.requested].sort());
    for (const ctxView of mine) {
      expect(ctxView.driver.vehicle.plate !== undefined).toBe(ctxView.booking.status === 'confirmed');
      expect(pathsEndingWith(ctxView, ['exact', 'phone'])).toEqual([]);
    }
    // After cancelling, the plate is hidden again.
    await backend.services.rides.cancelBooking(SEED_IDS.bookings.confirmed);
    expect((await backend.services.rides.getBooking(SEED_IDS.bookings.confirmed)).driver.vehicle.plate).toBeUndefined();
  });

  it('lets a simulated driver answer a request after 2–6 s', async () => {
    const { backend } = await signedInBackend();
    const booking = await backend.services.rides.requestBooking(request(SEED_IDS.trips.karwanTomorrowMorning));
    jest.advanceTimersByTime(REPLY_MIN_MS - 1);
    expect((await backend.services.rides.getBooking(booking.id)).booking.status).toBe('requested');
    jest.advanceTimersByTime(REPLY_MAX_MS - REPLY_MIN_MS + 1);
    const after = (await backend.services.rides.getBooking(booking.id)).booking;
    expect(['confirmed', 'declined']).toContain(after.status);
    const messages = await backend.services.chat.listMessages(after.threadId ?? '');
    const reply = messages.filter((m) => m.senderId === SEED_IDS.drivers.karwan).at(-1);
    expect(reply?.text).toBe(
      after.status === 'confirmed'
        ? 'Your seat is confirmed. See you at the pickup point!'
        : "Sorry, I can't take this booking.",
    );
    expect(messages.some((m) => m.systemKey === (after.status === 'confirmed' ? 'system.bookingConfirmed' : 'system.bookingDeclined'))).toBe(true);
  });

  it('simulated drivers accept about 80 % of requests, after 2–6 s, the same way for the same request', () => {
    let accepted = 0;
    const n = 2000;
    for (let i = 0; i < n; i++) {
      const d = simulatedDecision(42, `trip-${i}`, 'rider', 0);
      expect(d.delayMs).toBeGreaterThanOrEqual(REPLY_MIN_MS);
      expect(d.delayMs).toBeLessThan(REPLY_MAX_MS);
      if (d.accept) accepted++;
    }
    expect(ACCEPT_RATE).toBe(0.8);
    expect(accepted / n).toBeGreaterThan(0.77);
    expect(accepted / n).toBeLessThan(0.83);
    expect(simulatedDecision(7, 't', 'r', 1)).toEqual(simulatedDecision(7, 't', 'r', 1));
  });

  it('cancelling a confirmed seat frees it and tells the driver and the group', async () => {
    const { backend } = await signedInBackend();
    const tripId = SEED_IDS.trips.ahmedTomorrowMorning;
    const before = await backend.services.rides.getTrip(tripId);
    const cancelled = await backend.services.rides.cancelBooking(SEED_IDS.bookings.confirmed, 'Exam moved');
    expect(cancelled).toMatchObject({ status: 'cancelled', cancelledBy: 'rider', cancelReason: 'Exam moved' });
    const trip = backend.ctx.db.trips[tripId];
    const after = await backend.services.rides.listDriverTrips(SEED_IDS.drivers.ahmed);
    expect(after.find((t) => t.id === tripId)?.seatsBooked).toBe(before.seatsBooked - 1);
    const direct = await backend.services.chat.listMessages(SEED_IDS.threads.ahmed);
    expect(direct.at(-1)).toMatchObject({ systemKey: 'system.bookingCancelled', systemParams: { name: 'Noor' } });
    const groupMessages = Object.values(backend.ctx.db.messages).filter((m) => m.threadId === trip.groupThreadId);
    expect(groupMessages.some((m) => m.systemKey === 'system.riderLeft')).toBe(true);
    expect(backend.ctx.db.threads[SEED_IDS.threads.tripGroup].participantIds).not.toContain(DEMO_USER_ID);
    // Cancelling twice is harmless; other people's bookings are not mine to cancel.
    await expect(backend.services.rides.cancelBooking(SEED_IDS.bookings.confirmed)).resolves.toMatchObject({ status: 'cancelled' });
    const saraBooking = Object.values(backend.ctx.db.bookings).find((b) => b.riderId === SEED_IDS.riders.sara);
    await expectServiceError(backend.services.rides.cancelBooking(saraBooking?.id ?? ''), 'not_found');
  });

  it('only shows a live trip to the people on it', async () => {
    const { backend } = await signedInBackend();
    await expect(backend.services.rides.getLiveTrip(SEED_IDS.trips.ahmedTomorrowMorning)).resolves.toMatchObject({
      phase: 'not_started',
    });
    await expectServiceError(backend.services.rides.getLiveTrip(SEED_IDS.trips.karwanTomorrowMorning), 'not_found');
  });

  it('needs a signed-in rider to book', async () => {
    const { backend } = await signedInBackend();
    await backend.services.auth.signOut();
    await expectServiceError(backend.services.rides.requestBooking(request(SEED_IDS.trips.karwanTomorrowMorning)), 'unauthorized');
    // Browsing works signed out.
    expect((await backend.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 10_000 })).length).toBeGreaterThan(0);
  });
});

describe('demo rides, distances', () => {
  it('measures distances from the public centre, so the exact home cannot be worked out', async () => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
    try {
      const { backend } = await driverBackend();
      const summary = (await backend.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 15_000 }))[0];
      const record = backend.ctx.db.drivers[summary.driver.userId];
      const nearest = Math.min(...record.bases.map((b) => distanceM(BAGHDAD, snapToGrid(b.exact, GRID))));
      expect(summary.distanceM).toBe(Math.max(100, Math.round(nearest / 100) * 100));
    } finally {
      jest.useRealTimers();
    }
  });
});
