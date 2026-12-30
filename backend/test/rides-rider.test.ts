/**
 * Rides, rider side (backend/src/services/rides-rider.ts): finding drivers, trips, asking for a seat,
 * cancelling, my bookings, rating, and the live trip. Ported from the rider tests of
 * src/services/mock/rides.test.ts to real, separate users, plus privacy, block, concurrency and retry tests.
 * Drivers, trips and answered bookings are created with the SQL fixtures (the driver side is another service).
 */
import { PRIVACY_GRID_M } from '@/config/app';
import type {
  Booking,
  BookingRequestInput,
  BookingWithContext,
  DriverProfile,
  DriverSummary,
  LiveTripState,
  Review,
  Trip,
} from '@/services/types';
import { distanceM } from '@/utils/geo';
import { snapToGrid } from '@/utils/privacy';
import { addDays, timeOfDayOf } from '@/utils/time';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  HOME_EXACT,
  insertBlock,
  insertBooking,
  insertDriver,
  insertThread,
  insertTrip,
  insertUser,
  PICKUP_EXACT,
  PICKUP_LABEL,
  readEvents,
  tomorrow,
  WORK_EXACT,
} from './fixtures';
import { BAGHDAD, createTestBackend, expectServiceError, KARRADA, type TestBackend, type TestUser, THURSDAY_NOON } from './harness';

const GRID = PRIVACY_GRID_M.driverBase;
const PICKUP = { latitude: 33.3121, longitude: 44.4302 };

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

function request(tripId: string, seats = 1, extra: Partial<BookingRequestInput> = {}): BookingRequestInput {
  return { tripId, seats, pickup: { label: 'Near the pharmacy', location: PICKUP }, ...extra };
}

interface World {
  driver: TestUser;
  noor: TestUser;
  sara: TestUser;
  stranger: TestUser;
  plate: string;
  /** Driver's trip tomorrow 07:45, 3 seats, group chat; Sara holds a confirmed seat. */
  tripId: string;
  groupId: string;
  saraBooking: string;
}

async function world(): Promise<World> {
  const driver = await api.signUp({ name: 'Ali Hassan' });
  const noor = await api.signUp({ name: 'Noor Haddad' });
  const sara = await api.signUp({ name: 'Sara Ahmed' });
  const stranger = await api.signUp({ name: 'Zainab Noor' });
  const car = await insertDriver(api, driver.id, { seats: 4, bio: 'Calm driver' });
  const groupId = await insertThread(api, 'trip_group', [driver.id, sara.id]);
  const tripId = await insertTrip(api, driver.id, { departureTime: '07:45', seatsTotal: 3, from: { baseKind: 'home' }, groupThreadId: groupId });
  const direct = await insertThread(api, 'direct', [driver.id, sara.id], { tripId });
  const saraBooking = await insertBooking(api, tripId, sara.id, { status: 'confirmed', threadId: direct });
  return { driver, noor, sara, stranger, plate: car.plate, tripId, groupId, saraBooking };
}

const messagesOf = (threadId: string) =>
  api.db<{ system_key: string | null; system_params: Record<string, unknown> | null; system_user_params: Record<string, string> | null }[]>`
    select system_key, system_params, system_user_params from app.messages where thread_id = ${threadId}::uuid order by created_at, seq`;

const bookingRow = async (id: string) => {
  const [row] = await api.db<{ status: string; thread_id: string | null; cancelled_by: string | null; rating_by_rider: number | null }[]>`
    select status, thread_id, cancelled_by, rating_by_rider from app.bookings where id = ${id}::uuid`;
  return row;
};

const findDrivers = (user: TestUser, extra: Record<string, unknown> = {}) =>
  user.client.call<DriverSummary[]>('rides.listNearbyDrivers', { center: BAGHDAD, radiusM: 15_000, ...extra });

describe('rides, rider side: finding drivers', () => {
  it('lists drivers by their public base only (no exact point, plate or phone) with distances rounded to 100 m', async () => {
    const w = await world();
    const list = await findDrivers(w.noor);
    expect(list).toHaveLength(1);
    const [summary] = list;
    expect(summary.driver.userId).toBe(w.driver.id);
    const json = JSON.stringify(list);
    for (const secret of [w.plate, w.driver.phone, String(HOME_EXACT.latitude), String(HOME_EXACT.longitude), String(WORK_EXACT.latitude), String(WORK_EXACT.longitude)]) {
      expect(json).not.toContain(secret);
    }
    expect(JSON.stringify(summary.driver.vehicle)).not.toContain('"plate"');
    expect(summary.driver.vehicle.plateMasked).toContain('••');

    const home = summary.driver.bases.find((b) => b.kind === 'home');
    expect(home?.approxCenter).toEqual(snapToGrid(HOME_EXACT, GRID));
    expect(home?.approxCenter).not.toEqual(HOME_EXACT);
    expect(home?.approxRadiusM).toBeGreaterThanOrEqual(GRID);
    expect(home?.areaName.length).toBeGreaterThan(0);

    // Measured from the public centre of the nearest base, rounded to 100 m, never 0.
    const nearest = Math.min(...[HOME_EXACT, WORK_EXACT].map((p) => distanceM(BAGHDAD, snapToGrid(p, GRID))));
    expect(summary.distanceM).toBe(Math.max(100, Math.round(nearest / 100) * 100));
    expect(summary.distanceM % 100).toBe(0);
    expect(summary.nearestBase).toBe('home');
    expect(summary.nextTrips).toHaveLength(1);
    expect(summary.nextTrips[0].from.location).toEqual(snapToGrid(summary.nextTrips[0].from.location, GRID));
  });

  it('never says 0 m: a search right on a base is 100 m away', async () => {
    const w = await world();
    const centre = snapToGrid(HOME_EXACT, GRID);
    const [summary] = await w.noor.client.call<DriverSummary[]>('rides.listNearbyDrivers', { center: centre, radiusM: 1000 });
    expect(summary.distanceM).toBe(100);
  });

  it('sorts by distance, shows at most 3 trips with free seats, and never myself', async () => {
    const w = await world();
    const far = await api.signUp({ name: 'Far Driver' });
    await insertDriver(api, far.id, { bases: [{ kind: 'home', exact: { latitude: 33.4, longitude: 44.5 } }] });
    await insertTrip(api, far.id);
    for (const time of ['09:00', '10:00', '11:00', '12:00']) await insertTrip(api, w.driver.id, { departureTime: time });
    // A full trip is not offered.
    const full = await insertTrip(api, w.driver.id, { departureTime: '14:00', seatsTotal: 1 });
    await insertBooking(api, full, w.sara.id, { status: 'confirmed' });

    const list = await findDrivers(w.noor);
    expect(list.map((s) => s.driver.userId)).toEqual([w.driver.id, far.id]);
    expect(list[0].distanceM).toBeLessThanOrEqual(list[1].distanceM);
    expect(list[0].nextTrips).toHaveLength(3);
    for (const t of list[0].nextTrips) expect(t.seatsTotal - t.seatsBooked).toBeGreaterThanOrEqual(1);
    expect(list[0].nextTrips.map((t) => t.departureTime)).toEqual(['07:45', '09:00', '10:00']);
    // A driver does not see themself.
    expect((await findDrivers(w.driver)).map((s) => s.driver.userId)).toEqual([far.id]);
  });

  it('filters by day, time of day, seats, verification and radius', async () => {
    const w = await world();
    const day = tomorrow(api);
    const evening = await api.signUp({ name: 'Evening Driver' });
    await insertDriver(api, evening.id, { verification: 'unverified' });
    await insertTrip(api, evening.id, { departureTime: '19:00', seatsTotal: 4 });
    const all = await findDrivers(w.noor);
    expect(all.map((s) => s.driver.userId).sort()).toEqual([w.driver.id, evening.id].sort());

    const byTime = await findDrivers(w.noor, { date: day, timeOfDay: 'evening' });
    expect(byTime.map((s) => s.driver.userId)).toEqual([evening.id]);
    for (const t of byTime[0].nextTrips) {
      expect(t.date).toBe(day);
      expect(timeOfDayOf(t.departureTime)).toBe('evening');
    }
    expect((await findDrivers(w.noor, { timeOfDay: 'any' })).length).toBe(2);
    expect((await findDrivers(w.noor, { minSeats: 4 })).map((s) => s.driver.userId)).toEqual([evening.id]);
    const verified = await findDrivers(w.noor, { verifiedOnly: true });
    expect(verified.map((s) => s.driver.userId)).toEqual([w.driver.id]);
    expect(verified.every((s) => s.driver.verification === 'verified')).toBe(true);
    // Too far ahead, and a tight radius.
    expect(await findDrivers(w.noor, { date: addDays(day, 8) })).toEqual([]);
    const close = await findDrivers(w.noor, { radiusM: 1500 });
    for (const s of close) expect(s.distanceM).toBeLessThanOrEqual(1500);
    expect(await findDrivers(w.noor, { center: { latitude: 36.19, longitude: 44.0 }, radiusM: 1000 })).toEqual([]);
    await expectServiceError(findDrivers(w.noor, { minSeats: 9 }), 'invalid_input');
    await expectServiceError(findDrivers(w.noor, { radiusM: 10 }), 'invalid_input');
  });

  it('offers only trips that are still bookable (scheduled, inside 7 days, not gone)', async () => {
    const w = await world();
    const d = await api.signUp({ name: 'Trips Driver' });
    await insertDriver(api, d.id);
    const day = tomorrow(api);
    await insertTrip(api, d.id, { date: addDays(day, 7), departureTime: '08:00' }); // 8 days ahead: outside
    await insertTrip(api, d.id, { departureTime: '08:00', status: 'cancelled' });
    await insertTrip(api, d.id, { departureTime: '09:00', status: 'in_progress' });
    await insertTrip(api, d.id, { date: '2026-12-10', departureTime: '08:00', flexMinutes: 0 }); // today 08:00, already gone
    const list = await findDrivers(w.noor);
    expect(list.map((s) => s.driver.userId)).toEqual([w.driver.id]);
    // Friday noon: Ali's Friday 07:45 trip has left, and the trip 8 days ahead has come into the window.
    api.clock.set('2026-12-11T09:00:00.000Z');
    expect((await findDrivers(w.noor)).map((s) => s.driver.userId)).toEqual([d.id]);
  });

  it('hides blocked, suspended, deleted and rejected drivers', async () => {
    const w = await world();
    const mk = async (name: string, opts: { verification?: 'rejected'; suspended?: boolean; deleted?: boolean } = {}) => {
      const u = await insertUser(api, { displayName: name, suspended: opts.suspended, deleted: opts.deleted });
      await insertDriver(api, u.id, { verification: opts.verification ?? 'verified' });
      await insertTrip(api, u.id);
      return u;
    };
    const blockedByMe = await mk('Blocked By Me');
    const blocksMe = await mk('Blocks Me');
    await mk('Suspended', { suspended: true });
    await mk('Gone', { deleted: true });
    await mk('Rejected', { verification: 'rejected' });
    await insertBlock(api, w.noor.id, blockedByMe.id);
    await insertBlock(api, blocksMe.id, w.noor.id);
    expect((await findDrivers(w.noor)).map((s) => s.driver.userId)).toEqual([w.driver.id]);
    // The driver who blocked me cannot be seen or booked either: looks like it does not exist.
    const [blockedTrip] = await api.db<{ id: string }[]>`select id from app.trips where driver_id = ${blocksMe.id}::uuid`;
    await expectServiceError(w.noor.client.call('rides.getDriver', blocksMe.id), 'not_found');
    await expectServiceError(w.noor.client.call('rides.getDriver', blockedByMe.id), 'not_found');
    await expectServiceError(w.noor.client.call('rides.getTrip', blockedTrip.id), 'not_found');
    await expectServiceError(w.noor.client.call('rides.listDriverTrips', blocksMe.id), 'not_found');
    await expectServiceError(w.noor.client.call('rides.listDriverReviews', blocksMe.id), 'not_found');
    await expectServiceError(w.noor.client.call('rides.requestBooking', request(blockedTrip.id)), 'not_found');
    const [mineTrip] = await api.db<{ id: string }[]>`select id from app.trips where driver_id = ${blockedByMe.id}::uuid`;
    await expectServiceError(w.noor.client.call('rides.requestBooking', request(mineTrip.id)), 'blocked');
  });

  it('leaves out drivers who do not share their area, until they share it again', async () => {
    const w = await world();
    expect((await findDrivers(w.noor)).map((s) => s.driver.userId)).toEqual([w.driver.id]);
    await api.db`update app.users set share_driver_area = false where id = ${w.driver.id}::uuid`;
    expect(await findDrivers(w.noor)).toEqual([]);
    // Their profile and trips are still reachable by whoever has the link: only discovery by area is off.
    await expect(w.noor.client.call('rides.getDriver', w.driver.id)).resolves.toMatchObject({ userId: w.driver.id });
    await api.db`update app.users set share_driver_area = true where id = ${w.driver.id}::uuid`;
    expect((await findDrivers(w.noor)).map((s) => s.driver.userId)).toEqual([w.driver.id]);
  });

  it('limits searches to 30 per minute per user', async () => {
    const w = await world();
    for (let i = 0; i < 30; i += 1) await findDrivers(w.noor);
    const e = await expectServiceError(findDrivers(w.noor), 'rate_limited');
    expect(e.retryAfterS).toBeGreaterThan(0);
    // Another user is not affected, and the wait ends.
    await expect(findDrivers(w.sara)).resolves.toHaveLength(1);
    api.clock.advance(61_000);
    await expect(findDrivers(w.noor)).resolves.toHaveLength(1);
  });

  it('needs a signed-in user', async () => {
    await world();
    await expectServiceError(api.client().call('rides.listNearbyDrivers', { center: BAGHDAD, radiusM: 5000 }), 'unauthorized');
  });
});

describe('rides, rider side: driver profile, trips and reviews', () => {
  it('shows a driver without private fields, and the plate only to the driver themself', async () => {
    const w = await world();
    const view = await w.noor.client.call<DriverProfile>('rides.getDriver', w.driver.id);
    expect(view.userId).toBe(w.driver.id);
    expect(view.vehicle.plate).toBeUndefined();
    expect(view.vehicle.plateMasked).toContain('••');
    const bases = view.bases.map((b) => b.approxCenter);
    expect(bases).toContainEqual(snapToGrid(HOME_EXACT, GRID));
    const json = JSON.stringify(view);
    for (const secret of [w.plate, w.driver.phone, String(HOME_EXACT.latitude), String(WORK_EXACT.longitude)]) expect(json).not.toContain(secret);
    // Even a rider with a confirmed booking does not get the plate from getDriver (only from getBooking).
    expect((await w.sara.client.call<DriverProfile>('rides.getDriver', w.driver.id)).vehicle.plate).toBeUndefined();
    expect((await w.driver.client.call<DriverProfile>('rides.getDriver', w.driver.id)).vehicle.plate).toBe(w.plate);
    await expectServiceError(w.noor.client.call('rides.getDriver', w.noor.id), 'not_found'); // not a driver
    await expectServiceError(w.noor.client.call('rides.getDriver', 'drv-nobody'), 'not_found');
    await expectServiceError(w.noor.client.call('rides.getDriver', '00000000-0000-4000-8000-000000000000'), 'not_found');
  });

  it("lists a driver's bookable trips soonest first, from a date", async () => {
    const w = await world();
    const day = tomorrow(api);
    await insertTrip(api, w.driver.id, { departureTime: '06:00', date: addDays(day, 1) });
    await insertTrip(api, w.driver.id, { departureTime: '10:00' });
    await insertTrip(api, w.driver.id, { departureTime: '12:00', status: 'cancelled' });
    const trips = await w.noor.client.call<Trip[]>('rides.listDriverTrips', w.driver.id);
    expect(trips.map((t) => `${t.date} ${t.departureTime}`)).toEqual([`${day} 07:45`, `${day} 10:00`, `${addDays(day, 1)} 06:00`]);
    expect(trips.every((t) => t.driverId === w.driver.id && t.status === 'scheduled')).toBe(true);
    const later = await w.noor.client.call<Trip[]>('rides.listDriverTrips', w.driver.id, addDays(day, 1));
    expect(later).toHaveLength(1);
    // A trip in progress is shown too; trip start labels are areas, never the typed address.
    const live = await insertTrip(api, w.driver.id, { status: 'in_progress', date: '2026-12-10', departureTime: '11:00' });
    expect((await w.noor.client.call<Trip[]>('rides.listDriverTrips', w.driver.id)).map((t) => t.id)).toContain(live);
    expect(JSON.stringify(trips)).not.toContain('Street 62');
    await expectServiceError(w.noor.client.call('rides.listDriverTrips', w.driver.id, 'tomorrow'), 'invalid_input');
    await expectServiceError(w.noor.client.call('rides.listDriverTrips', w.stranger.id), 'not_found');
  });

  it('lists reviews with the authors as public profiles (no phone), newest first', async () => {
    const w = await world();
    const trip2 = await insertTrip(api, w.driver.id, { date: '2026-12-09', status: 'completed' });
    for (const [n, who] of [w.sara, w.noor].entries()) {
      const b = await insertBooking(api, trip2, who.id, { status: 'completed' });
      await api.db`
        insert into app.reviews (booking_id, author_id, subject_id, stars, comment, created_at)
        values (${b}::uuid, ${who.id}::uuid, ${w.driver.id}::uuid, ${5 - n}::smallint, ${`Review ${n}`}, ${new Date(api.clock.now() - n * 60_000).toISOString()}::timestamptz)`;
    }
    const reviews = await w.stranger.client.call<Review[]>('rides.listDriverReviews', w.driver.id);
    expect(reviews.map((r) => r.comment)).toEqual(['Review 0', 'Review 1']);
    expect(reviews.every((r) => r.stars >= 1 && r.stars <= 5)).toBe(true);
    expect(JSON.stringify(reviews)).not.toContain(w.sara.phone);
    // A reviewer who blocked me is not shown to me.
    await insertBlock(api, w.noor.id, w.stranger.id);
    expect((await w.stranger.client.call<Review[]>('rides.listDriverReviews', w.driver.id)).map((r) => r.comment)).toEqual(['Review 0']);
    await expectServiceError(w.stranger.client.call('rides.listDriverReviews', '00000000-0000-4000-8000-000000000000'), 'not_found');
  });

  it("shows other people's riders on a trip by first name only, and the group chat only to people on it", async () => {
    const w = await world();
    const stranger = await w.stranger.client.call<Trip>('rides.getTrip', w.tripId);
    expect(stranger.riders).toHaveLength(1);
    expect(stranger.riders?.[0].displayName).toBe('Sara');
    expect(stranger.riders?.[0].avatarUrl).toBeUndefined();
    expect(stranger.groupThreadId).toBeUndefined();
    expect(stranger.seatsBooked).toBe(1);
    expect(stranger.from.location).toEqual(snapToGrid(stranger.from.location, GRID));
    expect(JSON.stringify(stranger)).not.toContain(String(HOME_EXACT.latitude));
    // The rider and the driver are on the trip: full names and the group chat.
    for (const user of [w.sara, w.driver]) {
      const view = await user.client.call<Trip>('rides.getTrip', w.tripId);
      expect(view.groupThreadId).toBe(w.groupId);
      expect(view.riders?.[0].displayName).toBe('Sara Ahmed');
    }
    await expectServiceError(w.stranger.client.call('rides.getTrip', 'trip-nope'), 'not_found');
    await expectServiceError(w.stranger.client.call('rides.getTrip', '00000000-0000-4000-8000-000000000000'), 'not_found');
  });

  it('keeps showing a trip to a rider who has a booking on it, even after a block', async () => {
    const w = await world();
    await insertBlock(api, w.sara.id, w.driver.id);
    await expect(w.sara.client.call('rides.getTrip', w.tripId)).resolves.toMatchObject({ id: w.tripId });
    // Somebody with no booking on it, blocked by the driver, does not see it.
    await insertBlock(api, w.driver.id, w.noor.id);
    await expectServiceError(w.noor.client.call('rides.getTrip', w.tripId), 'not_found');
  });
});

describe('rides, rider side: requesting a seat', () => {
  it('creates a requested booking with its chat, a system message and events, and sanitises the input', async () => {
    const w = await world();
    const booking = await w.noor.client.call<Booking>(
      'rides.requestBooking',
      request(w.tripId, 1, { note: `Two small‮ bags ${'.'.repeat(300)}`, dropoff: { label: 'Mansour' } }),
    );
    expect(booking).toMatchObject({ status: 'requested', riderId: w.noor.id, driverId: w.driver.id, tripId: w.tripId, seats: 1 });
    expect(booking.pickup).toEqual({ label: 'Near the pharmacy', location: PICKUP });
    expect(booking.dropoff).toEqual({ label: 'Mansour' });
    expect(booking.note?.length).toBe(140);
    expect(booking.note?.startsWith('Two small bags')).toBe(true);
    expect(booking.threadId).toBeDefined();
    const messages = await messagesOf(booking.threadId ?? '');
    expect(messages.at(-1)).toMatchObject({
      system_key: 'system.bookingRequested',
      system_params: { seats: 1 },
      system_user_params: { name: w.noor.id },
    });

    const events = await readEvents(api);
    const forBooking = events.filter((e) => e.ref.type === 'booking.upserted' && e.ref.bookingId === booking.id).map((e) => e.userId);
    expect(forBooking.sort()).toEqual([w.driver.id, w.noor.id].sort());
    // The request holds no seat yet.
    expect((await w.stranger.client.call<Trip>('rides.getTrip', w.tripId)).seatsBooked).toBe(1);
  });

  it('turns seat numbers into seats_unavailable with the seats left, accepts Arabic-Indic digits', async () => {
    const w = await world();
    const e = await expectServiceError(w.noor.client.call('rides.requestBooking', request(w.tripId, 3)), 'seats_unavailable');
    expect(e.details?.seatsLeft).toBe(2);
    await expectServiceError(w.noor.client.call('rides.requestBooking', request(w.tripId, 0)), 'invalid_input');
    await expect(
      w.noor.client.call('rides.requestBooking', { ...request(w.tripId), seats: '٢' as unknown as number }),
    ).resolves.toMatchObject({ seats: 2, status: 'requested' });
  });

  it('turns a second active request for the same trip into a conflict naming the first (double tap)', async () => {
    const w = await world();
    const results = await Promise.allSettled([
      w.noor.client.call<Booking>('rides.requestBooking', request(w.tripId)),
      w.noor.client.call<Booking>('rides.requestBooking', request(w.tripId)),
      w.noor.client.call<Booking>('rides.requestBooking', request(w.tripId)),
    ]);
    const ok = results.filter((r): r is PromiseFulfilledResult<Booking> => r.status === 'fulfilled');
    expect(ok).toHaveLength(1);
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(failed).toHaveLength(2);
    for (const f of failed) {
      expect(f.reason).toMatchObject({ code: 'conflict' });
      expect(f.reason.details?.bookingId).toBe(ok[0].value.id);
    }
    const [{ n }] = await api.db<{ n: number }[]>`select count(*)::int as n from app.bookings where rider_id = ${w.noor.id}::uuid`;
    expect(n).toBe(1);
    // After cancelling, asking again is fine.
    await w.noor.client.call('rides.cancelBooking', ok[0].value.id, 'Plans changed');
    await expect(w.noor.client.call('rides.requestBooking', request(w.tripId))).resolves.toMatchObject({ status: 'requested' });
  });

  it('a retry with the same Idempotency-Key returns the first booking, never a second one', async () => {
    const w = await world();
    const first = await w.noor.client.callWith<Booking>({ idempotencyKey: 'booking-key-0001' }, 'rides.requestBooking', request(w.tripId));
    const retry = await w.noor.client.callWith<Booking>({ idempotencyKey: 'booking-key-0001' }, 'rides.requestBooking', request(w.tripId));
    expect(retry).toEqual(first);
    const [{ n }] = await api.db<{ n: number }[]>`select count(*)::int as n from app.bookings where rider_id = ${w.noor.id}::uuid`;
    expect(n).toBe(1);
    const messages = (await messagesOf(first.threadId ?? '')).filter((m) => m.system_key === 'system.bookingRequested');
    expect(messages).toHaveLength(1);
  });

  it('refuses own trips, unknown trips, trips that are gone or outside the window, pickups outside Iraq', async () => {
    const w = await world();
    await expectServiceError(w.driver.client.call('rides.requestBooking', request(w.tripId)), 'forbidden');
    await expectServiceError(w.noor.client.call('rides.requestBooking', request('trip-nope')), 'not_found');
    await expectServiceError(w.noor.client.call('rides.requestBooking', request('00000000-0000-4000-8000-000000000000')), 'not_found');
    await expectServiceError(
      w.noor.client.call('rides.requestBooking', request(w.tripId, 1, { pickup: { label: 'Kuwait', location: { latitude: 29.37, longitude: 47.98 } } })),
      'invalid_input',
    );
    const cancelled = await insertTrip(api, w.driver.id, { departureTime: '12:00', status: 'cancelled' });
    await expectServiceError(w.noor.client.call('rides.requestBooking', request(cancelled)), 'conflict');
    const farAhead = await insertTrip(api, w.driver.id, { date: addDays(tomorrow(api), 7), departureTime: '08:00' });
    await expectServiceError(w.noor.client.call('rides.requestBooking', request(farAhead)), 'conflict');
    // Friday noon: the 07:45 trip has left.
    api.clock.set('2026-12-11T09:00:00.000Z');
    await expectServiceError(w.noor.client.call('rides.requestBooking', request(w.tripId)), 'conflict');
  });

  it('pauses with the bookings kill switch', async () => {
    const w = await world();
    await api.db`update app.app_config set value = 'false'::jsonb where key = 'bookings_enabled'`;
    try {
      await expectServiceError(w.noor.client.call('rides.requestBooking', request(w.tripId)), 'forbidden');
    } finally {
      await api.db`update app.app_config set value = 'true'::jsonb where key = 'bookings_enabled'`;
    }
    await expect(w.noor.client.call('rides.requestBooking', request(w.tripId))).resolves.toMatchObject({ status: 'requested' });
  });

  it('two riders asking for the last seat both get a request; the seat is decided when the driver answers', async () => {
    const w = await world();
    const solo = await insertTrip(api, w.driver.id, { departureTime: '16:00', seatsTotal: 1 });
    const [a, b] = await Promise.all([
      w.noor.client.call<Booking>('rides.requestBooking', request(solo)),
      w.stranger.client.call<Booking>('rides.requestBooking', request(solo)),
    ]);
    const answers = await Promise.allSettled([
      w.driver.client.call('rides.respondToBooking', a.id, true),
      w.driver.client.call('rides.respondToBooking', b.id, true),
    ]);
    expect(answers.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const [{ n }] = await api.db<{ n: number }[]>`
      select coalesce(sum(seats), 0)::int as n from app.bookings where trip_id = ${solo}::uuid and status = 'confirmed'`;
    expect(n).toBe(1);
    // And now nobody else can ask: the seats are gone.
    const late = await api.signUp({ name: 'Late Rider' });
    await expectServiceError(late.client.call('rides.requestBooking', request(solo)), 'seats_unavailable');
  });
});

describe('rides, rider side: cancelling', () => {
  it('cancelling a confirmed seat frees it and tells the driver and the group', async () => {
    const w = await world();
    const cancelled = await w.sara.client.call<Booking>('rides.cancelBooking', w.saraBooking, 'Exam moved');
    expect(cancelled).toMatchObject({ status: 'cancelled', cancelledBy: 'rider', cancelReason: 'Exam moved' });
    expect((await w.stranger.client.call<Trip>('rides.getTrip', w.tripId)).seatsBooked).toBe(0);
    const row = await bookingRow(w.saraBooking);
    const direct = await messagesOf(row.thread_id ?? '');
    expect(direct.at(-1)).toMatchObject({ system_key: 'system.bookingCancelled', system_user_params: { name: w.sara.id } });
    expect((await messagesOf(w.groupId)).some((m) => m.system_key === 'system.riderLeft')).toBe(true);
    const [member] = await api.db`select 1 from app.thread_participants where thread_id = ${w.groupId}::uuid and user_id = ${w.sara.id}::uuid`;
    expect(member).toBeUndefined();
    const events = (await readEvents(api)).filter((e) => e.ref.type === 'booking.upserted' && e.ref.bookingId === w.saraBooking);
    expect(events.map((e) => e.userId).sort()).toEqual([w.driver.id, w.sara.id].sort());
    // Cancelling twice is harmless.
    await expect(w.sara.client.call('rides.cancelBooking', w.saraBooking)).resolves.toMatchObject({ status: 'cancelled' });
  });

  it('cancels an open request, and the plate is hidden again afterwards', async () => {
    const w = await world();
    const b = await w.noor.client.call<Booking>('rides.requestBooking', request(w.tripId));
    const cancelled = await w.noor.client.call<Booking>('rides.cancelBooking', b.id);
    expect(cancelled.status).toBe('cancelled');
    expect((await w.noor.client.call<BookingWithContext>('rides.getBooking', b.id)).driver.vehicle.plate).toBeUndefined();
    const confirmed = await w.sara.client.call<BookingWithContext>('rides.getBooking', w.saraBooking);
    expect(confirmed.driver.vehicle.plate).toBe(w.plate);
    await w.sara.client.call('rides.cancelBooking', w.saraBooking);
    expect((await w.sara.client.call<BookingWithContext>('rides.getBooking', w.saraBooking)).driver.vehicle.plate).toBeUndefined();
  });

  it("is not for other people's bookings, nor for rides already under way or done", async () => {
    const w = await world();
    await expectServiceError(w.stranger.client.call('rides.cancelBooking', w.saraBooking), 'not_found');
    await expectServiceError(w.noor.client.call('rides.cancelBooking', 'bk-nope'), 'not_found');
    const live = await insertTrip(api, w.driver.id, { status: 'in_progress', date: '2026-12-10', departureTime: '11:00' });
    const picked = await insertBooking(api, live, w.sara.id, { status: 'confirmed', pickedUpAt: api.clock.iso() });
    await expectServiceError(w.sara.client.call('rides.cancelBooking', picked), 'conflict');
    const done = await insertBooking(api, live, w.noor.id, { status: 'completed' });
    await expectServiceError(w.noor.client.call('rides.cancelBooking', done), 'conflict');
    const declined = await insertBooking(api, w.tripId, w.stranger.id, { status: 'declined' });
    await expectServiceError(w.stranger.client.call('rides.cancelBooking', declined), 'conflict');
  });

  it("lets the driver cancel through the same method; it lowers the driver's reliability", async () => {
    const w = await world();
    const cancelled = await w.driver.client.call<Booking>('rides.cancelBooking', w.saraBooking, 'Car broke down');
    expect(cancelled).toMatchObject({ status: 'cancelled', cancelledBy: 'driver' });
    const [d] = await api.db<{ reliability: number }[]>`select reliability from app.drivers where user_id = ${w.driver.id}::uuid`;
    expect(d.reliability).toBeLessThan(1);
  });
});

describe('rides, rider side: my bookings', () => {
  it('gives the rider the full plate only while the booking is confirmed, and lists mine newest first', async () => {
    const w = await world();
    api.clock.advance(1000);
    const requested = await w.sara.client.call<Booking>('rides.requestBooking', request(await insertTrip(api, w.driver.id, { departureTime: '13:00' })));
    const mine = await w.sara.client.call<BookingWithContext[]>('rides.listMyBookings');
    expect(mine.map((b) => b.booking.id)).toEqual([requested.id, w.saraBooking]);
    for (const view of mine) {
      expect(view.driver.vehicle.plate !== undefined).toBe(view.booking.status === 'confirmed');
      expect(view.rider.id).toBe(w.sara.id);
      expect(JSON.stringify(view)).not.toContain(w.driver.phone);
    }
    const confirmed = mine.find((b) => b.booking.status === 'confirmed');
    expect(confirmed?.booking.pickup).toEqual({ label: PICKUP_LABEL, location: PICKUP_EXACT });
    expect(confirmed?.trip.groupThreadId).toBe(w.groupId);
    // Other people's lists do not include mine.
    expect(await w.noor.client.call<BookingWithContext[]>('rides.listMyBookings')).toEqual([]);
  });

  it('shows a booking to its rider and its driver only, each with their own view', async () => {
    const w = await world();
    const b = await w.noor.client.call<Booking>('rides.requestBooking', request(w.tripId));
    const rider = await w.noor.client.call<BookingWithContext>('rides.getBooking', b.id);
    expect(rider.booking.pickup).toEqual({ label: 'Near the pharmacy', location: PICKUP });
    expect(rider.driver.vehicle.plate).toBeUndefined();
    const driver = await w.driver.client.call<BookingWithContext>('rides.getBooking', b.id);
    // The driver does not see the exact pickup of a request.
    expect(driver.booking.pickup.location).toEqual(snapToGrid(PICKUP, GRID));
    expect(JSON.stringify(driver)).not.toContain(String(PICKUP.latitude));
    expect(JSON.stringify(driver)).not.toContain('Near the pharmacy');
    await expectServiceError(w.stranger.client.call('rides.getBooking', b.id), 'not_found');
    await expectServiceError(w.sara.client.call('rides.getBooking', b.id), 'not_found');
    await expectServiceError(w.noor.client.call('rides.getBooking', 'bk-nope'), 'not_found');
  });
});

describe('rides, rider side: rating', () => {
  async function completed() {
    const w = await world();
    const trip = await insertTrip(api, w.driver.id, { date: '2026-12-09', status: 'completed' });
    const booking = await insertBooking(api, trip, w.noor.id, { status: 'completed', pickedUpAt: api.clock.iso() });
    return { w, booking };
  }

  it('lets the rider rate the driver once, and updates the driver rating and reviews', async () => {
    const { w, booking } = await completed();
    await expect(w.noor.client.call('rides.rateBooking', booking, 5, 'Very kind driver')).resolves.toBeNull();
    const [d] = await api.db<{ rating_sum: number; rating_count: number }[]>`select rating_sum, rating_count from app.users where id = ${w.driver.id}::uuid`;
    expect(d).toEqual({ rating_sum: 5, rating_count: 1 });
    const view = await w.noor.client.call<BookingWithContext>('rides.getBooking', booking);
    expect(view.booking.ratingByRider).toBe(5);
    expect(view.driver.profile.rating).toBe(5);
    const reviews = await w.stranger.client.call<Review[]>('rides.listDriverReviews', w.driver.id);
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({ stars: 5, comment: 'Very kind driver', bookingId: booking });
    expect(reviews[0].author.id).toBe(w.noor.id);
    await expectServiceError(w.noor.client.call('rides.rateBooking', booking, 4), 'conflict');
    const events = (await readEvents(api)).filter((e) => e.ref.type === 'booking.upserted' && e.ref.bookingId === booking);
    expect(events.map((e) => e.userId).sort()).toEqual([w.driver.id, w.noor.id].sort());
  });

  it('lets the driver rate the rider too (decided by who is signed in), once each', async () => {
    const { w, booking } = await completed();
    await w.driver.client.call('rides.rateBooking', booking, 4);
    const [rider] = await api.db<{ rating_sum: number; rating_count: number }[]>`select rating_sum, rating_count from app.users where id = ${w.noor.id}::uuid`;
    expect(rider).toEqual({ rating_sum: 4, rating_count: 1 });
    await expectServiceError(w.driver.client.call('rides.rateBooking', booking, 3), 'conflict');
    // The rider may still rate the driver.
    await expect(w.noor.client.call('rides.rateBooking', booking, 5)).resolves.toBeNull();
    // Two ratings at once count once.
    const second = await insertBooking(api, await insertTrip(api, w.driver.id, { date: '2026-12-09', status: 'completed', departureTime: '15:00' }), w.noor.id, { status: 'completed' });
    const results = await Promise.allSettled([w.noor.client.call('rides.rateBooking', second, 5), w.noor.client.call('rides.rateBooking', second, 1)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('only rates completed rides, with 1 to 5 stars, by a party', async () => {
    const { w, booking } = await completed();
    await expectServiceError(w.sara.client.call('rides.rateBooking', w.saraBooking, 5), 'conflict'); // confirmed, not completed
    await expectServiceError(w.noor.client.call('rides.rateBooking', booking, 0), 'invalid_input');
    await expectServiceError(w.noor.client.call('rides.rateBooking', booking, 6), 'invalid_input');
    await expectServiceError(w.stranger.client.call('rides.rateBooking', booking, 5), 'not_found');
    await expectServiceError(w.noor.client.call('rides.rateBooking', 'bk-nope', 5), 'not_found');
    expect((await bookingRow(booking)).rating_by_rider).toBeNull();
  });
});

describe('rides, rider side: rating a person who deleted their account', () => {
  async function completedWith(opts: { riderDeleted?: boolean; driverDeleted?: boolean }) {
    const w = await world();
    const trip = await insertTrip(api, w.driver.id, { date: '2026-12-09', status: 'completed' });
    const booking = await insertBooking(api, trip, w.noor.id, { status: 'completed', pickedUpAt: api.clock.iso() });
    if (opts.riderDeleted) await api.db`update app.users set deleted_at = ${api.clock.iso()}::timestamptz, rating_sum = 0, rating_count = 0 where id = ${w.noor.id}::uuid`;
    if (opts.driverDeleted) await api.db`update app.users set deleted_at = ${api.clock.iso()}::timestamptz, rating_sum = 0, rating_count = 0 where id = ${w.driver.id}::uuid`;
    return { w, booking };
  }
  const ratings = (booking: string) =>
    api.db<{ rating_by_rider: number | null; rating_by_driver: number | null }[]>`
      select rating_by_rider, rating_by_driver from app.bookings where id = ${booking}::uuid`;
  const stored = async (userId: string) => ({
    reviews: (await api.db`select 1 from app.reviews where subject_id = ${userId}::uuid`).length,
    users: await api.db<{ rating_count: number }[]>`select rating_count from app.users where id = ${userId}::uuid`,
  });

  it('only marks the booking as rated when the rider is gone (no rating, no review about them)', async () => {
    const { w, booking } = await completedWith({ riderDeleted: true });
    await expect(w.driver.client.call('rides.rateBooking', booking, 1, 'Late')).resolves.toBeNull();
    expect(await ratings(booking)).toEqual([{ rating_by_rider: null, rating_by_driver: 1 }]);
    expect(await stored(w.noor.id)).toEqual({ reviews: 0, users: [{ rating_count: 0 }] });
    // The app sees it as done, and rating again is still a conflict.
    await expectServiceError(w.driver.client.call('rides.rateBooking', booking, 5), 'conflict');
    const events = (await readEvents(api, w.driver.id)).map((e) => e.ref);
    expect(events).toContainEqual({ type: 'booking.upserted', bookingId: booking });
  });

  it('does the same when the driver is gone, and still rates a person who is there', async () => {
    const { w, booking } = await completedWith({ driverDeleted: true });
    await expect(w.noor.client.call('rides.rateBooking', booking, 2)).resolves.toBeNull();
    expect(await ratings(booking)).toEqual([{ rating_by_rider: 2, rating_by_driver: null }]);
    expect(await stored(w.driver.id)).toEqual({ reviews: 0, users: [{ rating_count: 0 }] });
    // The deleted driver cannot call, but the other direction of a live pair is unchanged.
    const live = await completedWith({});
    await live.w.driver.client.call('rides.rateBooking', live.booking, 4);
    expect(await stored(live.w.noor.id)).toEqual({ reviews: 1, users: [{ rating_count: 1 }] });
  });
});

describe('rides, rider side: live trip', () => {
  async function liveWorld() {
    const w = await world();
    const live = await insertTrip(api, w.driver.id, { status: 'in_progress', date: '2026-12-10', departureTime: '11:30' });
    const confirmed = await insertBooking(api, live, w.sara.id, { status: 'confirmed' });
    const requested = await insertBooking(api, live, w.noor.id, { status: 'requested' });
    return { w, live, confirmed, requested };
  }

  it('shows the live trip only to the people on it', async () => {
    const w = await world();
    await expect(w.driver.client.call<LiveTripState>('rides.getLiveTrip', w.tripId)).resolves.toMatchObject({ tripId: w.tripId, phase: 'not_started' });
    await expect(w.sara.client.call<LiveTripState>('rides.getLiveTrip', w.tripId)).resolves.toMatchObject({ phase: 'not_started' });
    await expectServiceError(w.noor.client.call('rides.getLiveTrip', w.tripId), 'not_found');
    await expectServiceError(w.stranger.client.call('rides.getLiveTrip', w.tripId), 'not_found');
    await expectServiceError(w.sara.client.call('rides.getLiveTrip', 'trip-nope'), 'not_found');
  });

  it("gives the driver's position, phase and ETA to a confirmed rider while the trip is in progress, nobody else", async () => {
    const { w, live } = await liveWorld();
    const position = { latitude: KARRADA.latitude + 0.02, longitude: KARRADA.longitude };
    await api.db`
      insert into app.trip_live (trip_id, driver_lat, driver_lng, driver_heading, updated_at)
      values (${live}::uuid, ${position.latitude}::float8, ${position.longitude}::float8, 90, ${api.clock.iso()}::timestamptz)`;
    const rider = await w.sara.client.call<LiveTripState>('rides.getLiveTrip', live);
    expect(rider.phase).toBe('driver_en_route');
    expect(rider.driverLocation).toEqual(position);
    expect(rider.driverHeading).toBe(90);
    expect(rider.etaToPickupS).toBeGreaterThan(0);
    const driver = await w.driver.client.call<LiveTripState>('rides.getLiveTrip', live);
    expect(driver.driverLocation).toEqual(position);
    expect(driver.etaToPickupS).toBeUndefined();
    // A request that is not confirmed is not on the trip: not_found, never a position.
    await expectServiceError(w.noor.client.call('rides.getLiveTrip', live), 'not_found');
    await expectServiceError(w.stranger.client.call('rides.getLiveTrip', live), 'not_found');
  });

  it('says on_board after pickup, and hides the position before the trip starts', async () => {
    const { w, live, confirmed } = await liveWorld();
    await api.db`update app.bookings set picked_up_at = ${api.clock.iso()}::timestamptz where id = ${confirmed}::uuid`;
    expect(await w.sara.client.call<LiveTripState>('rides.getLiveTrip', live)).toMatchObject({ phase: 'on_board' });
    // A scheduled trip never shows a position, even if one was stored.
    await api.db`
      insert into app.trip_live (trip_id, driver_lat, driver_lng, updated_at) values (${w.tripId}::uuid, 33.3, 44.4, ${api.clock.iso()}::timestamptz)`;
    const before = await w.sara.client.call<LiveTripState>('rides.getLiveTrip', w.tripId);
    expect(before.phase).toBe('not_started');
    expect(before.driverLocation).toBeUndefined();
  });
});

describe('rides, rider side: privacy', () => {
  it("never puts a request's exact pickup, the plate, a phone number or an exact base in another person's answers", async () => {
    const w = await world();
    const b = await w.noor.client.call<Booking>('rides.requestBooking', request(w.tripId, 1, { dropoff: { label: 'Mansour Mall', location: { latitude: 33.31911, longitude: 44.33471 } } }));
    const secrets = [
      w.plate,
      w.driver.phone,
      w.noor.phone,
      w.sara.phone,
      String(HOME_EXACT.latitude),
      String(HOME_EXACT.longitude),
      String(WORK_EXACT.latitude),
      String(WORK_EXACT.longitude),
      String(PICKUP.latitude),
      String(PICKUP.longitude),
      'Near the pharmacy',
      '33.31911',
      'Street 62',
    ];
    // What the driver and a stranger can get hold of about this request and trip.
    const driverSees = [
      await w.driver.client.call('rides.getBooking', b.id),
      await w.driver.client.call('rides.listTripBookings', w.tripId),
      await w.driver.client.call('rides.getTrip', w.tripId),
    ];
    const strangerSees = [
      await w.stranger.client.call('rides.getTrip', w.tripId),
      await w.stranger.client.call('rides.getDriver', w.driver.id),
      await w.stranger.client.call('rides.listDriverTrips', w.driver.id),
      await w.stranger.client.call('rides.listDriverReviews', w.driver.id),
      await findDrivers(w.stranger),
    ];
    for (const secret of secrets) {
      if (!secret) continue;
      expect(JSON.stringify(strangerSees)).not.toContain(secret);
    }
    // The driver may know the driver's own plate and bases, but not the pickup of an open request.
    for (const secret of [String(PICKUP.latitude), String(PICKUP.longitude), 'Near the pharmacy', '33.31911', w.noor.phone, w.sara.phone]) {
      expect(JSON.stringify(driverSees)).not.toContain(secret);
    }
    // A rider's own answers hold no other person's phone or the driver's exact base.
    const riderSees = [await w.noor.client.call('rides.getBooking', b.id), await w.noor.client.call('rides.listMyBookings')];
    for (const secret of [w.driver.phone, w.sara.phone, w.plate, String(HOME_EXACT.latitude), String(WORK_EXACT.latitude)]) {
      expect(JSON.stringify(riderSees)).not.toContain(secret);
    }
  });
});
