/**
 * End to end: the app's live services (`src/services/live`) against the real server, in-process. What a phone
 * does — sign in, publish a trip, book it, answer it, chat, follow realtime events, lose a connection, delete
 * the account — through the same code the app ships, over the real HTTP handler and a real database.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GeocodingService, RoutingService } from '@/services/contracts';
import { createLiveBackend, type LiveOptions } from '@/services/live/services';
import { memorySessionStorage } from '@/services/live/session';
import type { DriverProfileInput, LanguageCode, NewTripInput, ServiceEvent, Session } from '@/services/types';

import { BAGHDAD, createTestBackend, eventsSettled, expectServiceError, KARRADA, MANSOUR, THURSDAY_NOON, type TestBackend } from './harness';

const routing: RoutingService = { route: async () => [] };
const geocoding: GeocodingService = { search: async () => [], reverse: async () => null };

const PROFILE: DriverProfileInput = {
  vehicle: { make: 'Kia', model: 'Cerato', color: 'white', year: 2020, plate: 'بغداد ٤٥٦٧٨٩', seats: 4, hasAirConditioning: true },
  bases: [
    { kind: 'home', exact: { latitude: 33.3065, longitude: 44.4268 }, areaName: '14 Street, house 7' },
    { kind: 'work', exact: { latitude: 33.3172, longitude: 44.3495 } },
  ],
  bio: 'I drive to Mansour every morning.',
  preferences: { smokingAllowed: false, luggageOk: true },
};
/** The server stores plate digits as ASCII, as the app's setup sends them. */
const STORED_PLATE = 'بغداد 456789';

/** Tomorrow in Baghdad when the clock is THURSDAY_NOON. */
const TOMORROW = '2026-12-11';

const TRIP: NewTripInput = {
  date: TOMORROW,
  departureTime: '07:30',
  flexMinutes: 15,
  from: { label: 'Home', location: { latitude: 33.3065, longitude: 44.4268 }, baseKind: 'home' },
  to: { label: 'Mansour', location: MANSOUR },
  seatsTotal: 3,
};

const JPEG = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])], { type: 'image/jpeg' });

let api: TestBackend;

beforeAll(async () => {
  api = await createTestBackend();
});
afterAll(async () => {
  await api?.close();
});
beforeEach(async () => {
  await api.reset();
  api.clock.set(THURSDAY_NOON);
});

type Device = ReturnType<typeof device>;

/** One phone: the live services with their own saved session, talking to the in-process server. */
function device(lang: LanguageCode = 'en', extra: Partial<LiveOptions> = {}) {
  const storage = memorySessionStorage();
  const ended = vi.fn();
  const backend = createLiveBackend({
    baseUrl: 'http://api.test',
    language: () => lang,
    sessionStorage: storage,
    routing,
    geocoding,
    fetch: (url, init) => api.handler(new Request(url, init), { remoteAddr: '10.0.0.1' }),
    headers: () => ({ 'x-axiaway-test-now': api.clock.iso() }),
    appState: null,
    // Polls only when a test asks (`realtime.pollNow()`), apart from the first one on subscribe.
    pollIntervalMs: 3_600_000,
    retryDelayMs: () => 0,
    readFile: async () => JPEG(),
    onSessionEnded: ended,
    ...extra,
  });
  return { ...backend, storage, ended };
}

async function signIn(d: Device, name: string): Promise<Session> {
  const phone = api.nextPhone();
  const { requestId, demoCode } = await d.services.auth.requestCode(phone);
  expect(demoCode).toBeUndefined();
  const code = api.otp.lastCode(phone);
  if (!code) throw new Error('no code sent');
  const { session, isNewUser } = await d.services.auth.verifyCode(requestId, code);
  expect(isNewUser).toBe(true);
  await d.services.profile.updateMe({ displayName: name });
  api.clock.advance(61_000);
  return session;
}

/**
 * Subscribes to realtime events and waits for the first poll (which starts from "now"). The stored events are
 * settled first: a poll returns an event only once every older transaction on the Postgres server has ended
 * (other test files run in parallel on it), so a start taken earlier could land before this phone's own sign-in.
 */
async function listen(d: Device): Promise<ServiceEvent[]> {
  const events: ServiceEvent[] = [];
  await eventsSettled(api.db);
  d.services.realtime.subscribe((e) => events.push(e));
  await d.realtime.pollNow();
  return events;
}

/** Polls (after the stored events have settled) until an event the test expects has arrived, or fails after a deadline. */
async function pollUntil(d: Device, events: readonly ServiceEvent[], expected: (e: ServiceEvent) => boolean): Promise<void> {
  const deadline = Date.now() + 8_000;
  for (;;) {
    await eventsSettled(api.db);
    await d.realtime.pollNow();
    if (events.some(expected)) return;
    if (Date.now() > deadline) throw new Error(`the expected realtime event did not arrive (got ${events.map((e) => e.type).join(', ') || 'none'})`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe('live services: sessions', () => {
  it('signs in, restores the session on the next start, and signs out on the server too', async () => {
    const phone = device();
    const session = await signIn(phone, 'Sara Ahmed');
    await expect(phone.storage.load()).resolves.toMatchObject({ userId: session.userId, token: session.token });

    // Next app start: same saved session, checked with the server.
    const restarted = device('en', { sessionStorage: phone.storage });
    await expect(restarted.services.auth.getSession()).resolves.toMatchObject({ userId: session.userId });
    await expect(restarted.services.profile.getMe()).resolves.toMatchObject({ id: session.userId, displayName: 'Sara Ahmed' });

    const stolenCopy = memorySessionStorage(session);
    await restarted.services.auth.signOut();
    await expect(restarted.storage.load()).resolves.toBeNull();
    // The token is dead on the server as well: a copy of it restores nothing.
    const other = device('en', { sessionStorage: stolenCopy });
    await expect(other.services.auth.getSession()).resolves.toBeNull();
    await expect(stolenCopy.load()).resolves.toBeNull();
  });

  it('signs the device out when the server refuses its session', async () => {
    const phone = device();
    const session = await signIn(phone, 'Sara Ahmed');
    await api.db`update app.sessions set revoked_at = ${api.clock.iso()}::timestamptz where user_id = ${session.userId}`;
    await expectServiceError(phone.services.profile.getMe(), 'unauthorized');
    await vi.waitFor(() => expect(phone.ended).toHaveBeenCalledTimes(1));
    await expect(phone.storage.load()).resolves.toBeNull();
  });
});

describe('live services: a ride from post to chat', () => {
  it('publishes, finds, books, confirms and chats, with realtime events on both phones', async () => {
    const driver = device('en');
    const rider = device('en');
    const driverSession = await signIn(driver, 'Ali Hassan');
    const riderSession = await signIn(rider, 'Sara Ahmed');

    const mine = await driver.services.rides.upsertDriverProfile(PROFILE);
    expect(mine.plate).toBe(STORED_PLATE);
    await expect(
      driver.services.rides.submitVerification([
        { kind: 'driving_license', uri: 'file:///license.jpg' },
        { kind: 'taxi_permit', uri: 'file:///permit.jpg' },
        { kind: 'vehicle_registration', uri: 'file:///registration.jpg' },
      ]),
    ).resolves.toBe('pending');
    const trip = await driver.services.rides.postTrip(TRIP);

    const found = await rider.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 10_000 });
    const summary = found.find((s) => s.driver.userId === driverSession.userId);
    expect(summary?.nextTrips.map((t) => t.id)).toContain(trip.id);
    // Public view: no full plate, no exact base.
    expect(JSON.stringify(found)).not.toContain('4567');
    expect(JSON.stringify(found)).not.toContain('٤٥٦٧');
    expect(JSON.stringify(found)).not.toContain('14 Street');

    const driverEvents = await listen(driver);
    const riderEvents = await listen(rider);

    const requested = await rider.services.rides.requestBooking({ tripId: trip.id, seats: 1, pickup: { label: 'Karrada', location: KARRADA } });
    expect(requested.status).toBe('requested');
    await pollUntil(driver, driverEvents, (e) => e.type === 'booking.upserted' && e.booking.id === requested.id);

    const confirmed = await driver.services.rides.respondToBooking(requested.id, true);
    expect(confirmed.status).toBe('confirmed');
    await pollUntil(rider, riderEvents, (e) => e.type === 'booking.upserted' && e.booking.id === requested.id && e.booking.status === 'confirmed');

    // A confirmed rider sees the full plate.
    const booked = await rider.services.rides.getBooking(requested.id);
    expect(booked.driver.vehicle.plate).toBe(STORED_PLATE);

    // Chat: a message repeated after a lost answer is kept once.
    const thread = await rider.services.chat.openDirectThread(driverSession.userId, { bookingId: requested.id });
    const input = { kind: 'text' as const, text: 'I am at the gate', clientId: 'msg_gate_1' };
    const first = await rider.services.chat.send(thread.id, input);
    const again = await rider.services.chat.send(thread.id, input);
    expect(again.id).toBe(first.id);
    const messages = await driver.services.chat.listMessages(thread.id);
    expect(messages.filter((m) => m.text === 'I am at the gate')).toHaveLength(1);
    await pollUntil(driver, driverEvents, (e) => e.type === 'message.upserted' && e.message.id === first.id);
    expect(riderSession.userId).not.toBe(driverSession.userId);

    driver.dispose();
    rider.dispose();
  });

  it('repeats a booking request whose answer was lost without booking twice', async () => {
    const driver = device();
    await signIn(driver, 'Ali Hassan');
    await driver.services.rides.upsertDriverProfile(PROFILE);
    const trip = await driver.services.rides.postTrip(TRIP);

    // The first answer is lost on the way back (the server did book).
    let dropped = false;
    const rider = device('en', {
      fetch: async (url, init) => {
        const response = await api.handler(new Request(url, init), { remoteAddr: '10.0.0.1' });
        if (!dropped && url.endsWith('/rides.requestBooking')) {
          dropped = true;
          throw new TypeError('Network request failed');
        }
        return response;
      },
    });
    await signIn(rider, 'Sara Ahmed');
    const booking = await rider.services.rides.requestBooking({ tripId: trip.id, seats: 1, pickup: { label: 'Karrada', location: KARRADA } });
    expect(dropped).toBe(true);
    const mine = await rider.services.rides.listMyBookings();
    expect(mine.map((b) => b.booking.id)).toEqual([booking.id]);
  });
});

describe('live services: account deletion', () => {
  it('deletes the account, forgets the session and leaves "Deleted user" in the other language', async () => {
    const driver = device('ar');
    const rider = device('en');
    await signIn(driver, 'Ali Hassan');
    await signIn(rider, 'Sara Ahmed');
    await driver.services.rides.upsertDriverProfile(PROFILE);
    const trip = await driver.services.rides.postTrip(TRIP);
    const booking = await rider.services.rides.requestBooking({ tripId: trip.id, seats: 1, pickup: { label: 'Karrada', location: KARRADA } });
    await driver.services.rides.respondToBooking(booking.id, true);

    await rider.services.auth.deleteAccount();
    await expect(rider.storage.load()).resolves.toBeNull();

    const bookings = await driver.services.rides.listTripBookings(trip.id);
    const row = bookings.find((b) => b.booking.id === booking.id);
    expect(row?.rider.displayName).toBe('مستخدم محذوف');
    expect(JSON.stringify(bookings)).not.toContain('Sara');
  });
});
