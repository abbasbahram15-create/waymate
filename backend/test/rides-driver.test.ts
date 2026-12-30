/**
 * Rides, driver side (backend/src/services/rides-driver.ts): driver profile and documents, posting and
 * changing trips, answering requests, and the trip's life (start, pick-up, complete). Ported from
 * src/services/mock/rides-driver.test.ts to real, separate users, plus privacy, concurrency and retry tests.
 * Bookings (rider side is another service) are created with the SQL fixtures.
 */
import { PRIVACY_GRID_M } from '@/config/app';
import type { Booking, BookingWithContext, DriverProfileInput, NewTripInput, Trip } from '@/services/types';
import { snapToGrid } from '@/utils/privacy';
import { addDays, weekdayOf } from '@/utils/time';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildDrivers, buildTrips } from '../src/views';
import { createTestBackend, expectServiceError, KARRADA, MANSOUR, type TestBackend, type TestUser, THURSDAY_NOON } from './harness';
import {
  HOME_EXACT,
  insertBlock,
  insertBooking,
  insertDriver,
  insertTrip,
  insertUser,
  PICKUP_EXACT,
  readEvents,
  today,
  tomorrow,
  withContext,
} from './fixtures';

const GRID = PRIVACY_GRID_M.driverBase;
const SUNDAY_MORNING = '2026-12-13T05:00:00.000Z';
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);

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

/** Karrada (home) and Mansour (work), Baghdad. */
const PROFILE: DriverProfileInput = {
  vehicle: {
    make: 'Kia',
    model: 'Cerato',
    color: 'white',
    year: 2020,
    plate: 'بغداد ٤٥٦٧٨٩',
    seats: 4,
    hasAirConditioning: true,
  },
  bases: [
    { kind: 'home', exact: { latitude: 33.3065, longitude: 44.4268 }, areaName: '14 Street, house 7' },
    { kind: 'work', exact: { latitude: 33.3172, longitude: 44.3495 } },
  ],
  bio: 'I drive to Mansour every morning.',
  preferences: { smokingAllowed: false, luggageOk: true },
};

function newTrip(overrides: Partial<NewTripInput> = {}): NewTripInput {
  return {
    date: tomorrow(api),
    departureTime: '10:00',
    flexMinutes: 15,
    from: { label: 'Home', location: KARRADA, baseKind: 'home' },
    to: { label: 'Mansour', location: { latitude: 33.3172, longitude: 44.3495 } },
    seatsTotal: 3,
    ...overrides,
  };
}

interface World {
  driver: TestUser;
  hawre: TestUser;
  maryam: TestUser;
  stranger: TestUser;
  /** Driver's trip tomorrow 07:45 with a group thread-less confirmed rider (hawre) and a request (maryam). */
  tripId: string;
  confirmed: string;
  requested: string;
}

async function world(): Promise<World> {
  const driver = await api.signUp({ name: 'Ali Hassan' });
  const hawre = await api.signUp({ name: 'Hawre Karim' });
  const maryam = await api.signUp({ name: 'Maryam Salih' });
  const stranger = await api.signUp({ name: 'Zainab Noor' });
  await insertDriver(api, driver.id, { seats: 4 });
  const tripId = await insertTrip(api, driver.id, { departureTime: '07:45', seatsTotal: 3, from: { baseKind: 'home' } });
  const confirmed = await insertBooking(api, tripId, hawre.id, { status: 'confirmed' });
  const requested = await insertBooking(api, tripId, maryam.id, {
    status: 'requested',
    createdAt: new Date(api.clock.now() + 1000).toISOString(),
  });
  return { driver, hawre, maryam, stranger, tripId, confirmed, requested };
}

const messagesOf = (threadId: string) =>
  api.db<{ system_key: string | null; system_params: Record<string, unknown> | null; system_user_params: Record<string, string> | null }[]>`
    select system_key, system_params, system_user_params from app.messages where thread_id = ${threadId}::uuid order by created_at, seq`;

const bookingRow = async (id: string) => {
  const [row] = await api.db<
    { status: string; cancelled_by: string | null; cancel_reason: string | null; thread_id: string | null; picked_up_at: string | null }[]
  >`select status, cancelled_by, cancel_reason, thread_id, picked_up_at from app.bookings where id = ${id}::uuid`;
  return row;
};

const tripRow = async (id: string) => {
  const [row] = await api.db<{ status: string; group_thread_id: string | null; seats_total: number; note: string | null }[]>`
    select status, group_thread_id, seats_total, note from app.trips where id = ${id}::uuid`;
  return row;
};

describe('rides, driver side: requests', () => {
  it('shows a requested pickup to the driver only as its 500 m cell and area name, and the exact point after accepting', async () => {
    const w = await world();
    const list = await w.driver.client.call<BookingWithContext[]>('rides.listTripBookings', w.tripId);
    const requested = list.find((b) => b.booking.id === w.requested);
    expect(requested?.booking.status).toBe('requested');
    expect(requested?.booking.pickup.location).toEqual(snapToGrid(PICKUP_EXACT, GRID));
    expect(requested?.booking.pickup.location).not.toEqual(PICKUP_EXACT);
    expect(requested?.booking.pickup.label).toBe('Karrada');
    const text = JSON.stringify(list.filter((b) => b.booking.id === w.requested));
    expect(text).not.toContain(String(PICKUP_EXACT.latitude));
    expect(text).not.toContain(String(PICKUP_EXACT.longitude));
    expect(text).not.toContain('Bab Al-Sharqi');
    expect(text).not.toContain('phone');

    const accepted = await w.driver.client.call<Booking>('rides.respondToBooking', w.requested, true);
    expect(accepted.status).toBe('confirmed');
    expect(accepted.pickup.location).toEqual(PICKUP_EXACT);
    expect(accepted.pickup.label).toBe('Bab Al-Sharqi, gate of building 9');
    // The confirmed rider's pickup was exact all along.
    const confirmed = (await w.driver.client.call<BookingWithContext[]>('rides.listTripBookings', w.tripId)).find(
      (b) => b.booking.id === w.confirmed,
    );
    expect(confirmed?.booking.pickup.location).toEqual(PICKUP_EXACT);
    // Lists come oldest first.
    expect(list.map((b) => b.booking.id)).toEqual([w.confirmed, w.requested]);
  });

  it('never shows the driver the full plate of other drivers or phones of riders', async () => {
    const w = await world();
    const [row] = await api.db<{ plate_full: string }[]>`select plate_full from app.drivers where user_id = ${w.driver.id}::uuid`;
    const list = await w.driver.client.call<BookingWithContext[]>('rides.listTripBookings', w.tripId);
    const text = JSON.stringify(list);
    expect(text).not.toContain(w.hawre.phone);
    expect(text).not.toContain(w.maryam.phone);
    // The driver sees their own plate on their own bookings.
    expect(list[0].driver.vehicle.plate).toBe(row.plate_full);
  });

  it('accepting posts the system messages and creates or joins the trip group', async () => {
    const w = await world();
    await api.db`delete from app.bookings where id = ${w.confirmed}::uuid`;
    expect((await tripRow(w.tripId)).group_thread_id).toBeNull();
    const accepted = await w.driver.client.call<Booking>('rides.respondToBooking', w.requested, true);
    expect(accepted.threadId).toBeDefined();
    const direct = await messagesOf(accepted.threadId ?? '');
    expect(direct.at(-1)).toMatchObject({ system_key: 'system.bookingConfirmed', system_user_params: { name: w.driver.id } });

    const groupId = (await tripRow(w.tripId)).group_thread_id ?? '';
    expect(groupId).not.toBe('');
    const members = await api.db<{ user_id: string }[]>`select user_id from app.thread_participants where thread_id = ${groupId}::uuid`;
    expect(members.map((m) => m.user_id).sort()).toEqual([w.driver.id, w.maryam.id].sort());
    expect((await messagesOf(groupId)).at(-1)).toMatchObject({ system_key: 'system.riderJoined', system_user_params: { name: w.maryam.id } });

    // The trip as the driver and the rider see it carries the group thread; strangers do not get it.
    const asDriver = await w.driver.client.call<Trip[]>('rides.listMyTrips');
    expect(asDriver[0]).toMatchObject({ id: w.tripId, seatsBooked: 1, groupThreadId: groupId });
    const asStranger = await withContext(api, { viewerId: w.stranger.id }, async (ctx) => (await buildTrips(ctx, w.stranger.id, [w.tripId])).get(w.tripId));
    expect(asStranger?.groupThreadId).toBeUndefined();

    // Events: the rider hears about the booking and the trip, the driver too.
    const riderEvents = (await readEvents(api, w.maryam.id)).map((e) => e.ref);
    expect(riderEvents).toContainEqual({ type: 'booking.upserted', bookingId: w.requested });
    expect(riderEvents).toContainEqual({ type: 'trip.upserted', tripId: w.tripId });
    expect((await readEvents(api, w.driver.id)).map((e) => e.ref)).toContainEqual({ type: 'booking.upserted', bookingId: w.requested });

    // A second rider joins the same group.
    const third = await api.signUp({ name: 'Third Rider' });
    const later = await insertBooking(api, w.tripId, third.id, { status: 'requested' });
    await w.driver.client.call('rides.respondToBooking', later, true);
    expect((await tripRow(w.tripId)).group_thread_id).toBe(groupId);
    expect((await messagesOf(groupId)).at(-1)).toMatchObject({ system_key: 'system.riderJoined', system_user_params: { name: third.id } });
  });

  it('never accepts more riders than seats', async () => {
    const w = await world();
    // Hawre holds one seat; the car has room for 1 more after this change.
    await w.driver.client.call('rides.updateTrip', w.tripId, { seatsTotal: 1 });
    const e = await expectServiceError(w.driver.client.call('rides.respondToBooking', w.requested, true), 'seats_unavailable');
    expect(e.details?.seatsLeft).toBe(0);
    expect((await bookingRow(w.requested)).status).toBe('requested');
    // Seats cannot be reduced below what riders hold, and not above the car.
    await w.driver.client.call('rides.updateTrip', w.tripId, { seatsTotal: 4 });
    await w.driver.client.call('rides.respondToBooking', w.requested, true);
    const low = await expectServiceError(w.driver.client.call('rides.updateTrip', w.tripId, { seatsTotal: 1 }), 'seats_unavailable');
    expect(low.details?.seatsTaken).toBe(2);
    await expectServiceError(w.driver.client.call('rides.updateTrip', w.tripId, { seatsTotal: 5 }), 'invalid_input');
  });

  it('two requests for the last seat at once: one wins, the other gets seats_unavailable', async () => {
    const driver = await api.signUp({ name: 'Ali Hassan' });
    await insertDriver(api, driver.id);
    const tripId = await insertTrip(api, driver.id, { seatsTotal: 1 });
    const a = await api.signUp({ name: 'Rider A' });
    const b = await api.signUp({ name: 'Rider B' });
    const ba = await insertBooking(api, tripId, a.id);
    const bb = await insertBooking(api, tripId, b.id);
    const results = await Promise.allSettled([
      driver.client.call('rides.respondToBooking', ba, true),
      driver.client.call('rides.respondToBooking', bb, true),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: 'seats_unavailable' });
    const [{ n }] = await api.db<{ n: number }[]>`
      select coalesce(sum(seats), 0)::int as n from app.bookings where trip_id = ${tripId}::uuid and status = 'confirmed'`;
    expect(n).toBe(1);
  });

  it('answers a double tap the same way, and refuses to change an answer', async () => {
    const w = await world();
    const [x, y] = await Promise.all([
      w.driver.client.call<Booking>('rides.respondToBooking', w.requested, true),
      w.driver.client.call<Booking>('rides.respondToBooking', w.requested, true),
    ]);
    expect(x.status).toBe('confirmed');
    expect(y.status).toBe('confirmed');
    const group = (await tripRow(w.tripId)).group_thread_id ?? '';
    const joined = (await messagesOf(group)).filter((m) => m.system_key === 'system.riderJoined' && m.system_user_params?.name === w.maryam.id);
    expect(joined).toHaveLength(1);
    await expectServiceError(w.driver.client.call('rides.respondToBooking', w.requested, false), 'conflict');

    const other = await api.signUp({ name: 'Other Rider' });
    const second = await insertBooking(api, w.tripId, other.id);
    const declined = await w.driver.client.call<Booking>('rides.respondToBooking', second, false, 'Car is full');
    expect(declined).toMatchObject({ status: 'declined', cancelReason: 'Car is full' });
    await expect(w.driver.client.call('rides.respondToBooking', second, false)).resolves.toMatchObject({ status: 'declined' });
    await expectServiceError(w.driver.client.call('rides.respondToBooking', second, true), 'conflict');
    const third = await insertBooking(api, w.tripId, (await api.signUp({ name: 'Third' })).id);
    await expectServiceError(w.driver.client.call('rides.respondToBooking', third, 'yes'), 'invalid_input');
    // The decline said so in the booking's chat.
    expect((await messagesOf((await bookingRow(second)).thread_id ?? '')).at(-1)).toMatchObject({ system_key: 'system.bookingDeclined' });
  });

  it('only the driver answers requests and sees a trip’s bookings', async () => {
    const w = await world();
    await expectServiceError(w.maryam.client.call('rides.respondToBooking', w.requested, true), 'forbidden');
    await expectServiceError(w.stranger.client.call('rides.respondToBooking', w.requested, true), 'not_found');
    await expectServiceError(w.maryam.client.call('rides.listTripBookings', w.tripId), 'forbidden');
    await expectServiceError(w.maryam.client.call('rides.startTrip', w.tripId), 'forbidden');
    await expectServiceError(w.hawre.client.call('rides.markPickedUp', w.confirmed), 'forbidden');
    await expectServiceError(w.stranger.client.call('rides.markPickedUp', w.confirmed), 'not_found');
    await expectServiceError(w.maryam.client.call('rides.updateTrip', w.tripId, { seatsTotal: 2 }), 'forbidden');
    await expectServiceError(w.maryam.client.call('rides.cancelTrip', w.tripId), 'forbidden');
    await expectServiceError(w.maryam.client.call('rides.completeTrip', w.tripId), 'forbidden');
    await expectServiceError(w.driver.client.call('rides.respondToBooking', 'not-an-id', true), 'not_found');
    await expectServiceError(w.driver.client.call('rides.listTripBookings', 'not-an-id'), 'not_found');
    await expectServiceError(w.driver.client.call('rides.startTrip', crypto.randomUUID()), 'not_found');
    expect((await bookingRow(w.requested)).status).toBe('requested');
  });
});

describe('rides, driver side: a trip’s life', () => {
  /** A trip today at 15:00 with one confirmed and one requested rider, with a group chat. */
  async function tripToday() {
    const w = await world();
    const id = await insertTrip(api, w.driver.id, { date: today(api), departureTime: '15:00', seatsTotal: 3 });
    const confirmed = await insertBooking(api, id, w.hawre.id, { status: 'confirmed' });
    const requested = await insertBooking(api, id, w.maryam.id, { status: 'requested' });
    return { ...w, id, confirmed, requested };
  }

  it('runs a trip: start, pick up, complete', async () => {
    const t = await tripToday();
    // The booking got its group chat when it was accepted by the driver at some earlier point: make it real here.
    const extra = await insertBooking(api, t.id, (await api.signUp({ name: 'No Show' })).id, { status: 'confirmed' });
    await expectServiceError(t.driver.client.call('rides.markPickedUp', t.confirmed), 'conflict'); // not started
    await expectServiceError(t.driver.client.call('rides.completeTrip', t.id), 'conflict');

    const started = await t.driver.client.call<Trip>('rides.startTrip', t.id);
    expect(started.status).toBe('in_progress');
    await expect(t.driver.client.call('rides.startTrip', t.id)).resolves.toMatchObject({ status: 'in_progress' });
    const picked = await t.driver.client.call<Booking>('rides.markPickedUp', t.confirmed);
    expect(picked.pickedUpAt).toBeDefined();
    await expect(t.driver.client.call('rides.markPickedUp', t.confirmed)).resolves.toMatchObject({ pickedUpAt: picked.pickedUpAt });
    await expectServiceError(t.driver.client.call('rides.markPickedUp', t.requested), 'conflict');

    const done = await t.driver.client.call<Trip>('rides.completeTrip', t.id);
    expect(done.status).toBe('completed');
    await expect(t.driver.client.call('rides.completeTrip', t.id)).resolves.toMatchObject({ status: 'completed' });
    expect((await bookingRow(t.confirmed)).status).toBe('completed');
    expect((await bookingRow(extra)).status).toBe('no_show');
    // A request nobody answered is closed by the driver.
    expect(await bookingRow(t.requested)).toMatchObject({ status: 'cancelled', cancelled_by: 'driver' });
    const [driverRow] = await api.db<{ completed_trips: number; reliability: number }[]>`
      select completed_trips, reliability from app.drivers where user_id = ${t.driver.id}::uuid`;
    expect(driverRow.completed_trips).toBe(1);
    // Two accepted bookings, none cancelled by the driver (the open request was never accepted).
    expect(driverRow.reliability).toBe(1);

    const group = (await tripRow(t.id)).group_thread_id;
    // Nobody was accepted through the service, so no group chat exists; the system messages need one.
    expect(group).toBeNull();
    // Both riders hear that the trip changed.
    const events = (await readEvents(api, t.hawre.id)).map((e) => e.ref);
    expect(events).toContainEqual({ type: 'trip.upserted', tripId: t.id });
    expect(events).toContainEqual({ type: 'booking.upserted', bookingId: t.confirmed });
  });

  it('posts the group messages of a trip whose riders were accepted through the service', async () => {
    const w = await world();
    const id = await insertTrip(api, w.driver.id, { date: today(api), departureTime: '15:00', seatsTotal: 3 });
    const requested = await insertBooking(api, id, w.hawre.id);
    await w.driver.client.call('rides.respondToBooking', requested, true);
    const groupId = (await tripRow(id)).group_thread_id ?? '';
    await w.driver.client.call('rides.startTrip', id);
    await w.driver.client.call('rides.markPickedUp', requested);
    await w.driver.client.call('rides.completeTrip', id);
    const keys = (await messagesOf(groupId)).map((m) => m.system_key);
    expect(keys).toEqual(expect.arrayContaining(['system.riderJoined', 'system.tripStarted', 'system.pickedUp', 'system.tripCompleted']));
  });

  it('starts a trip only inside its start window, and says why not (too early or too late)', async () => {
    const w = await world();
    // Tomorrow's trip cannot be started today: too early (the demo allowed it).
    const early = await expectServiceError(w.driver.client.call('rides.startTrip', w.tripId), 'conflict');
    expect(early.details).toEqual({ reason: 'too_early' });
    // 00:30 on Friday in Baghdad is still Thursday 21:30 UTC.
    api.clock.set('2026-12-10T21:30:00.000Z');
    expect(today(api)).toBe('2026-12-11');
    const friday = await insertTrip(api, w.driver.id, { date: '2026-12-11', departureTime: '09:00' });
    const lateThursday = await insertTrip(api, w.driver.id, { date: '2026-12-10', departureTime: '23:00' });
    const earlyThursday = await insertTrip(api, w.driver.id, { date: '2026-12-10', departureTime: '18:00' });
    // The window of a late trip reaches past midnight; an earlier one closed at midnight.
    const late = await expectServiceError(w.driver.client.call('rides.startTrip', earlyThursday), 'conflict');
    expect(late.details).toEqual({ reason: 'too_late' });
    await expect(w.driver.client.call('rides.startTrip', friday)).resolves.toMatchObject({ status: 'in_progress' });
    await expect(w.driver.client.call('rides.startTrip', lateThursday)).resolves.toMatchObject({ status: 'in_progress' });
  });

  it('cancelling a trip cancels its bookings and tells the riders', async () => {
    const w = await world();
    await w.driver.client.call('rides.respondToBooking', w.requested, true);
    const group = (await tripRow(w.tripId)).group_thread_id ?? '';
    const cancelled = await w.driver.client.call<Trip>('rides.cancelTrip', w.tripId, 'Car repair');
    expect(cancelled.status).toBe('cancelled');
    for (const id of [w.confirmed, w.requested]) {
      expect(await bookingRow(id)).toMatchObject({ status: 'cancelled', cancelled_by: 'driver', cancel_reason: 'Car repair' });
    }
    expect((await messagesOf(group)).at(-1)).toMatchObject({ system_key: 'system.tripCancelled', system_params: { reason: 'Car repair' } });
    await expectServiceError(w.driver.client.call('rides.startTrip', w.tripId), 'conflict');
    expect((await w.driver.client.call<Trip[]>('rides.listMyTrips')).find((t) => t.id === w.tripId)?.status).toBe('cancelled');
    // Cancelling again is fine; a started trip cannot be cancelled this way.
    await expect(w.driver.client.call('rides.cancelTrip', w.tripId)).resolves.toMatchObject({ status: 'cancelled' });
    const riderEvents = (await readEvents(api, w.hawre.id)).map((e) => e.ref);
    expect(riderEvents).toContainEqual({ type: 'booking.upserted', bookingId: w.confirmed });
    // Accepted bookings cancelled by the driver count against reliability (2 of 2 accepted were cancelled).
    const [{ reliability }] = await api.db<{ reliability: number }[]>`select reliability from app.drivers where user_id = ${w.driver.id}::uuid`;
    expect(reliability).toBeLessThan(1);
  });

  it('cannot cancel a trip that has started', async () => {
    const w = await world();
    const id = await insertTrip(api, w.driver.id, { date: today(api), departureTime: '16:00' });
    await w.driver.client.call('rides.startTrip', id);
    await expectServiceError(w.driver.client.call('rides.cancelTrip', id), 'conflict');
    await expectServiceError(w.driver.client.call('rides.updateTrip', id, { seatsTotal: 2 }), 'conflict');
  });
});

describe('rides, driver side: posting and changing trips', () => {
  async function driverWithProfile() {
    const user = await api.signUp({ name: 'Ali Hassan' });
    await user.client.call('rides.upsertDriverProfile', PROFILE);
    return user;
  }

  it('posts trips inside the rules: seats of the car, the next 7 days, in the future, 30 min apart', async () => {
    const d = await driverWithProfile();
    const post = (t: NewTripInput) => d.client.call<Trip>('rides.postTrip', t);
    expect((await expectServiceError(post(newTrip({ seatsTotal: 5 })), 'invalid_input')).details?.field).toBe('seatsTotal');
    expect((await expectServiceError(post(newTrip({ date: addDays(tomorrow(api), 7) })), 'invalid_input')).details?.field).toBe('date');
    expect((await expectServiceError(post(newTrip({ date: addDays(today(api), -1) })), 'invalid_input')).details?.field).toBe('date');
    expect((await expectServiceError(post(newTrip({ date: today(api), departureTime: '11:00' })), 'invalid_input')).details?.field).toBe(
      'departureTime',
    );
    await expectServiceError(post(newTrip({ departureTime: '25:00' })), 'invalid_input');
    await expectServiceError(
      post(newTrip({ to: { label: 'Tehran', location: { latitude: 35.6892, longitude: 51.389 } } })),
      'invalid_input',
    );
    await expectServiceError(
      post(newTrip({ from: { label: 'Tehran', location: { latitude: 35.6892, longitude: 51.389 } } })),
      'invalid_input',
    );
    // Today, later than now, is fine; the end of the window too.
    await post(newTrip({ date: today(api), departureTime: '13:00' }));
    await post(newTrip({ date: addDays(today(api), 7), departureTime: '09:00' }));

    const posted = await post(newTrip({ departureTime: '١٠:٣٠', note: '  Quiet‮ ride ' }));
    expect(posted).toMatchObject({ departureTime: '10:30', seatsTotal: 3, seatsBooked: 0, status: 'scheduled', note: 'Quiet ride', driverId: d.id });
    await expectServiceError(post(newTrip({ departureTime: '10:59' })), 'conflict');
    await expectServiceError(post(newTrip({ departureTime: '10:01' })), 'conflict');
    await post(newTrip({ departureTime: '11:00' }));
    // My home is public only as its grid cell and area name.
    expect(posted.from.location).toEqual(snapToGrid(PROFILE.bases[0].exact, GRID));
    expect(posted.from.label).toBe('Karrada');
    expect(posted.from.baseKind).toBe('home');
    expect((await d.client.call<Trip[]>('rides.listMyTrips')).map((t) => t.id)).toContain(posted.id);
    // Trips are listed soonest first.
    const mine = await d.client.call<Trip[]>('rides.listMyTrips');
    expect(mine.map((t) => `${t.date} ${t.departureTime}`)).toEqual([...mine.map((t) => `${t.date} ${t.departureTime}`)].sort());
  });

  it('stores a custom start only as an area name, never the typed label or exact point', async () => {
    const d = await driverWithProfile();
    const custom = { latitude: 33.3152, longitude: 44.3661 };
    const posted = await d.client.call<Trip>('rides.postTrip', newTrip({ from: { label: 'Street 14, house 22 (my home)', location: custom } }));
    expect(JSON.stringify(posted)).not.toContain('house 22');
    expect(posted.from.baseKind).toBeUndefined();
    expect(posted.from.location).toEqual(snapToGrid(custom, GRID));
    const [row] = await api.db<{ from_label: string; from_lat: number; from_lng: number }[]>`
      select from_label, from_lat, from_lng from app.trips where id = ${posted.id}::uuid`;
    expect(row.from_label).not.toContain('house 22');
    expect(row).toMatchObject({ from_lat: snapToGrid(custom, GRID).latitude, from_lng: snapToGrid(custom, GRID).longitude });
  });

  it('refuses a trip that starts or ends at a base the driver has not set', async () => {
    const d = await api.signUp({ name: 'Ali Hassan' });
    await d.client.call('rides.upsertDriverProfile', { ...PROFILE, bases: [PROFILE.bases[0]] });
    const e = await expectServiceError(
      d.client.call('rides.postTrip', newTrip({ to: { label: 'Work', location: MANSOUR, baseKind: 'work' } })),
      'invalid_input',
    );
    expect(e.details?.field).toBe('to.baseKind');
  });

  it('repeats a trip on the chosen weekdays inside the booking window', async () => {
    api.clock.set(SUNDAY_MORNING);
    const d = await driverWithProfile();
    const first = await d.client.call<Trip>('rides.postTrip', newTrip({ departureTime: '12:00', repeatWeekdays: [4, 0, 1, 2, 3, 3] }));
    expect(first.repeatWeekdays).toEqual([0, 1, 2, 3, 4]);
    const series = await api.db<{ date: string; series_id: string }[]>`
      select date, series_id from app.trips where series_id = (select series_id from app.trips where id = ${first.id}::uuid) order by date`;
    const start = today(api);
    // Monday (tomorrow) to next Sunday, Sunday–Thursday only.
    expect(series.map((t) => t.date)).toEqual([1, 2, 3, 4, 7].map((n) => addDays(start, n)));
    for (const t of series) expect([0, 1, 2, 3, 4]).toContain(weekdayOf(t.date));
    expect((await d.client.call<Trip[]>('rides.listMyTrips')).length).toBe(5);
  });

  it('only drivers post trips; a rejected driver cannot; the switch for unverified drivers works', async () => {
    const nobody = await api.signUp({ name: 'Rider Only' });
    await expectServiceError(nobody.client.call('rides.postTrip', newTrip()), 'forbidden');
    await expect(nobody.client.call('rides.getMyDriverProfile')).resolves.toBeNull();
    expect(await nobody.client.call<Trip[]>('rides.listMyTrips')).toEqual([]);

    const d = await driverWithProfile(); // unverified
    await d.client.call('rides.postTrip', newTrip());
    await api.db`update app.app_config set value = 'false'::jsonb where key = 'unverified_drivers_can_post'`;
    await expectServiceError(d.client.call('rides.postTrip', newTrip({ departureTime: '14:00' })), 'forbidden');
    await api.db`update app.drivers set verification = 'verified' where user_id = ${d.id}::uuid`;
    await d.client.call('rides.postTrip', newTrip({ departureTime: '14:00' }));
    await api.db`update app.drivers set verification = 'rejected' where user_id = ${d.id}::uuid`;
    await api.db`update app.app_config set value = 'true'::jsonb where key = 'unverified_drivers_can_post'`;
    await expectServiceError(d.client.call('rides.postTrip', newTrip({ departureTime: '16:00' })), 'forbidden');
  });

  it('a retry with the same Idempotency-Key returns the first trip, not a second', async () => {
    const d = await driverWithProfile();
    const first = await d.client.callWith<Trip>({ idempotencyKey: 'post-trip-key-1' }, 'rides.postTrip', newTrip());
    const retry = await d.client.callWith<Trip>({ idempotencyKey: 'post-trip-key-1' }, 'rides.postTrip', newTrip());
    expect(retry.id).toBe(first.id);
    const [{ n }] = await api.db<{ n: number }[]>`select count(*)::int as n from app.trips where driver_id = ${d.id}::uuid`;
    expect(n).toBe(1);
    // Without the key the same trip is a duplicate in time.
    await expectServiceError(d.client.call('rides.postTrip', newTrip()), 'conflict');
  });

  it('two posts at the same time cannot both take the same slot', async () => {
    const d = await driverWithProfile();
    const results = await Promise.allSettled([
      d.client.call('rides.postTrip', newTrip({ departureTime: '09:00' })),
      d.client.call('rides.postTrip', newTrip({ departureTime: '09:10' })),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ code: 'conflict' });
  });

  it('changes a scheduled trip, keeps the rules, and clears a note', async () => {
    const d = await driverWithProfile();
    const a = await d.client.call<Trip>('rides.postTrip', newTrip({ note: 'Quiet ride' }));
    const b = await d.client.call<Trip>('rides.postTrip', newTrip({ departureTime: '14:00' }));
    const moved = await d.client.call<Trip>('rides.updateTrip', a.id, { departureTime: '11:00', flexMinutes: 5 });
    expect(moved).toMatchObject({ departureTime: '11:00', flexMinutes: 5, note: 'Quiet ride' });
    await expectServiceError(d.client.call('rides.updateTrip', a.id, { departureTime: '14:10' }), 'conflict');
    await expectServiceError(d.client.call('rides.updateTrip', a.id, { date: addDays(tomorrow(api), 9) }), 'invalid_input');
    await expectServiceError(d.client.call('rides.updateTrip', a.id, { date: today(api), departureTime: '09:00' }), 'invalid_input');
    // A trip does not collide with itself.
    await expect(d.client.call('rides.updateTrip', b.id, { departureTime: '14:10' })).resolves.toMatchObject({ departureTime: '14:10' });
    const cleared = await d.client.call<Trip>('rides.updateTrip', a.id, { note: '' });
    expect(cleared.note).toBeUndefined();
    expect((await tripRow(a.id)).note).toBeNull();
    // A new start is stored as an area, a base end as its cell.
    const newStart = { latitude: 33.3152, longitude: 44.3661 };
    const changed = await d.client.call<Trip>('rides.updateTrip', a.id, { from: { label: 'My exact door', location: newStart } });
    expect(changed.from.location).toEqual(snapToGrid(newStart, GRID));
    expect(JSON.stringify(changed)).not.toContain('exact door');
    await expectServiceError(d.client.call('rides.updateTrip', a.id, { seatsTotal: 0 }), 'invalid_input');
  });

  it('does not let a driver change or see the trips of another driver', async () => {
    const d = await driverWithProfile();
    const other = await api.signUp({ name: 'Other Driver' });
    await insertDriver(api, other.id);
    const trip = await d.client.call<Trip>('rides.postTrip', newTrip());
    await expectServiceError(other.client.call('rides.updateTrip', trip.id, { seatsTotal: 1 }), 'forbidden');
    await expectServiceError(other.client.call('rides.cancelTrip', trip.id), 'forbidden');
    await expectServiceError(other.client.call('rides.listTripBookings', trip.id), 'forbidden');
    expect(await other.client.call<Trip[]>('rides.listMyTrips')).toEqual([]);
  });
});

describe('rides, driver side: driver profile and documents', () => {
  it('sets up a driver profile: exact bases and plate for the owner only, a neighbourhood name for everyone else', async () => {
    const me = await api.signUp({ name: 'Ali Hassan' });
    const other = await api.signUp({ name: 'Rider' });
    const mine = await me.client.call<{
      profile: { verification: string; vehicle: { plateMasked: string; plate?: string }; bases: { kind: string; areaName: string; approxCenter: object }[] };
      privateBases: { kind: string; exact: object; approxCenter: object }[];
      plate: string;
    }>('rides.upsertDriverProfile', PROFILE);
    expect(mine.profile.verification).toBe('unverified');
    expect(mine.plate).toBe('بغداد 456789');
    expect(mine.profile.vehicle.plateMasked).toBe('بغداد ••••89');
    expect(mine.privateBases.map((b) => b.exact)).toEqual(PROFILE.bases.map((b) => b.exact));
    for (const base of mine.privateBases) expect(base.approxCenter).toEqual(snapToGrid(base.exact as { latitude: number; longitude: number }, GRID));
    // A typed street address is never published: the known neighbourhood is.
    expect(mine.profile.bases.find((b) => b.kind === 'home')?.areaName).toBe('Karrada');
    expect((await me.client.call<{ hasDriverProfile: boolean }>('profile.getMe')).hasDriverProfile).toBe(true);
    expect((await me.client.call<{ plate: string }>('rides.getMyDriverProfile')).plate).toBe('بغداد 456789');
    expect((await readEvents(api, me.id)).map((e) => e.ref)).toContainEqual({ type: 'me.updated' });

    // Someone else sees no exact point and no plate, in any language.
    for (const lang of ['en', 'ar', 'ckb'] as const) {
      const view = await withContext(api, { viewerId: other.id, lang }, async (ctx) => (await buildDrivers(ctx, [me.id], {})).get(me.id));
      const text = JSON.stringify(view);
      expect(text).not.toContain('456789');
      expect(text).not.toContain(String(PROFILE.bases[0].exact.latitude));
      expect(text).not.toContain(String(PROFILE.bases[0].exact.longitude));
      expect(text).not.toContain('house 7');
      expect(text).not.toContain('"exact"');
      expect(text).not.toContain(me.phone);
    }
    // The database keeps the exact point only in the private table.
    const [{ n }] = await api.db<{ n: number }[]>`
      select count(*)::int as n from app.driver_bases where approx_lat = ${PROFILE.bases[0].exact.latitude}::float8`;
    expect(n).toBe(0);
  });

  it('updates the profile in place: bases move or go, other fields stay, a new car needs new documents', async () => {
    const me = await api.signUp({ name: 'Ali Hassan' });
    await me.client.call('rides.upsertDriverProfile', PROFILE);
    await api.db`update app.drivers set verification = 'verified', completed_trips = 7 where user_id = ${me.id}::uuid`;
    // Only the home base now, a little further away: the work base is removed.
    const moved = { latitude: 33.3265, longitude: 44.4368 };
    const second = await me.client.call<{ profile: { verification: string; completedTrips: number; bases: { kind: string }[] }; privateBases: { exact: object }[] }>(
      'rides.upsertDriverProfile',
      { ...PROFILE, bases: [{ kind: 'home', exact: moved }], bio: undefined },
    );
    expect(second.profile.bases.map((b) => b.kind)).toEqual(['home']);
    expect(second.privateBases.map((b) => b.exact)).toEqual([moved]);
    expect(second.profile.verification).toBe('verified');
    expect(second.profile.completedTrips).toBe(7);

    const changed = await me.client.call<{ profile: { verification: string } }>('rides.upsertDriverProfile', {
      ...PROFILE,
      vehicle: { ...PROFILE.vehicle, plate: 'Baghdad 777888' },
    });
    expect(changed.profile.verification).toBe('unverified');
  });

  it('refuses bases outside Iraq and a plate that belongs to another driver', async () => {
    const me = await api.signUp({ name: 'Ali Hassan' });
    const abroad = { ...PROFILE, bases: [{ kind: 'home' as const, exact: { latitude: 29.37, longitude: 47.98 } }] };
    expect((await expectServiceError(me.client.call('rides.upsertDriverProfile', abroad), 'invalid_input')).details?.field).toBe('bases.0.exact');
    const ahmed = await api.signUp({ name: 'Ahmed' });
    await insertDriver(api, ahmed.id, { plate: 'Baghdad 998877' });
    const e = await expectServiceError(
      me.client.call('rides.upsertDriverProfile', { ...PROFILE, vehicle: { ...PROFILE.vehicle, plate: 'baghdad  998877' } }),
      'conflict',
    );
    expect(e.details?.field).toBe('vehicle.plate');
    await expectServiceError(me.client.call('rides.upsertDriverProfile', { ...PROFILE, bases: [PROFILE.bases[0], { ...PROFILE.bases[0] }] }), 'invalid_input');
    await expectServiceError(me.client.call('rides.upsertDriverProfile', { ...PROFILE, vehicle: { ...PROFILE.vehicle, seats: 9 } }), 'invalid_input');
    await expect(me.client.call('rides.getMyDriverProfile')).resolves.toBeNull();
    // My own plate again is fine.
    await me.client.call('rides.upsertDriverProfile', PROFILE);
    await me.client.call('rides.upsertDriverProfile', PROFILE);
  });

  it('two drivers claiming one plate at once: one wins, the other gets a conflict', async () => {
    const a = await api.signUp({ name: 'Driver A' });
    const b = await api.signUp({ name: 'Driver B' });
    const results = await Promise.allSettled([
      a.client.call('rides.upsertDriverProfile', PROFILE),
      b.client.call('rides.upsertDriverProfile', PROFILE),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ code: 'conflict' });
  });

  it('names a base per reader’s language and shows a typed name only where no neighbourhood is known', async () => {
    const me = await api.signUp({ name: 'Ali Hassan' });
    const desert = { latitude: 32.0, longitude: 42.0 };
    await me.client.call('rides.upsertDriverProfile', {
      ...PROFILE,
      bases: [{ kind: 'home', exact: desert, areaName: 'Near the old well' }],
    });
    const [base] = await api.db<{ area_name: string | null }[]>`select area_name from app.driver_bases where user_id = ${me.id}::uuid`;
    expect(base.area_name).toBe('Near the old well');
    await me.client.call('rides.upsertDriverProfile', PROFILE);
    const rows = await api.db<{ kind: string; area_name: string | null }[]>`select kind, area_name from app.driver_bases where user_id = ${me.id}::uuid`;
    expect(rows.map((r) => r.area_name)).toEqual([null, null]);
    const ar = await me.client.withLang('ar').call<{ profile: { bases: { areaName: string }[] } }>('rides.getMyDriverProfile');
    const en = await me.client.call<{ profile: { bases: { areaName: string }[] } }>('rides.getMyDriverProfile');
    expect(ar.profile.bases[0].areaName).not.toBe(en.profile.bases[0].areaName);
  });

  it('checks the documents: pending at once, never verified by itself, staff decide', async () => {
    const me = await api.signUp({ name: 'Ali Hassan' });
    const doc = async (user: TestUser = me) => (await user.client.upload(PNG)).uri;
    await expectServiceError(me.client.call('rides.submitVerification', [{ kind: 'driving_license', uri: await doc() }]), 'conflict');
    await me.client.call('rides.upsertDriverProfile', PROFILE);
    const missing = await expectServiceError(
      me.client.call('rides.submitVerification', [{ kind: 'driving_license', uri: await doc() }]),
      'invalid_input',
    );
    expect(missing.details?.missing).toEqual(['taxi_permit', 'vehicle_registration']);
    // A missing-documents answer does not use up the upload.
    const license = await doc();
    const docs = async () => [
      { kind: 'driving_license', uri: license },
      { kind: 'taxi_permit', uri: await doc() },
      { kind: 'vehicle_registration', uri: await doc() },
    ];
    // Someone else's upload, a made-up upload and a local file are refused.
    const stranger = await api.signUp({ name: 'Stranger' });
    const theirs = await doc(stranger);
    await expectServiceError(
      me.client.call('rides.submitVerification', [
        { kind: 'driving_license', uri: theirs },
        { kind: 'taxi_permit', uri: await doc() },
        { kind: 'vehicle_registration', uri: await doc() },
      ]),
      'invalid_input',
    );
    await expectServiceError(
      me.client.call('rides.submitVerification', [
        { kind: 'driving_license', uri: 'file:///a.jpg' },
        { kind: 'taxi_permit', uri: 'file:///b.jpg' },
        { kind: 'vehicle_registration', uri: 'file:///c.jpg' },
      ]),
      'invalid_input',
    );
    const [{ before }] = await api.db<{ before: number }[]>`select count(*)::int as before from app.verification_docs`;
    expect(before).toBe(0);

    await expect(me.client.call('rides.submitVerification', await docs())).resolves.toBe('pending');
    const stored = await api.db<{ kind: string; status: string; storage_path: string }[]>`
      select kind, status, storage_path from app.verification_docs where user_id = ${me.id}::uuid order by kind`;
    expect(stored.map((d) => [d.kind, d.status])).toEqual([
      ['driving_license', 'submitted'],
      ['taxi_permit', 'submitted'],
      ['vehicle_registration', 'submitted'],
    ]);
    expect(stored.every((d) => d.storage_path.startsWith(`verification/${me.id}/`))).toBe(true);
    api.clock.advance(3_600_000);
    expect((await me.client.call<{ profile: { verification: string } }>('rides.getMyDriverProfile')).profile.verification).toBe('pending');
    expect((await readEvents(api, me.id)).map((e) => e.ref)).toContainEqual({ type: 'me.updated' });
    // The documents are not part of any answer.
    expect(JSON.stringify(await me.client.call('rides.getMyDriverProfile'))).not.toContain('verification/');

    // Resubmitting while pending replaces the documents; a used upload cannot be reused.
    await expectServiceError(
      me.client.call('rides.submitVerification', [
        { kind: 'driving_license', uri: license },
        { kind: 'taxi_permit', uri: await doc() },
        { kind: 'vehicle_registration', uri: await doc() },
      ]),
      'invalid_input',
    );
    await expect(me.client.call('rides.submitVerification', await Promise.all([
      doc().then((uri) => ({ kind: 'driving_license', uri })),
      doc().then((uri) => ({ kind: 'taxi_permit', uri })),
      doc().then((uri) => ({ kind: 'vehicle_registration', uri })),
      doc().then((uri) => ({ kind: 'national_id', uri })),
    ]))).resolves.toBe('pending');
    const live = await api.db<{ n: number }[]>`select count(*)::int as n from app.verification_docs where user_id = ${me.id}::uuid and status = 'submitted'`;
    expect(live[0].n).toBe(4);

    // Once staff verified the driver, resubmitting changes nothing and uses no upload.
    await api.db`update app.drivers set verification = 'verified' where user_id = ${me.id}::uuid`;
    const fresh = [
      { kind: 'driving_license', uri: await doc() },
      { kind: 'taxi_permit', uri: await doc() },
      { kind: 'vehicle_registration', uri: await doc() },
    ];
    const unusedCount = async () => {
      const [{ n }] = await api.db<{ n: number }[]>`select count(*)::int as n from app.uploads where user_id = ${me.id}::uuid and used_at is null`;
      return n;
    };
    const unusedBefore = await unusedCount();
    await expect(me.client.call('rides.submitVerification', fresh)).resolves.toBe('verified');
    expect(await unusedCount()).toBe(unusedBefore);
  });
});

describe('rides, driver side: privacy and blocks', () => {
  it('no other user can read the driver’s exact base, full plate or a rider’s exact pickup before accepting', async () => {
    const w = await world();
    const [driverRow] = await api.db<{ plate_full: string }[]>`select plate_full from app.drivers where user_id = ${w.driver.id}::uuid`;
    const seen: unknown[] = [];
    for (const viewer of [w.stranger, w.maryam]) {
      seen.push(
        await withContext(api, { viewerId: viewer.id }, async (ctx) => [
          ...(await buildTrips(ctx, viewer.id, [w.tripId])).values(),
          ...(await buildDrivers(ctx, [w.driver.id], {})).values(),
        ]),
      );
    }
    const text = JSON.stringify(seen);
    expect(text).not.toContain(driverRow.plate_full);
    expect(text).not.toContain(String(HOME_EXACT.latitude));
    expect(text).not.toContain(String(HOME_EXACT.longitude));
    expect(text).not.toContain(w.driver.phone);
    // Strangers are not told about trips' groups or riders' pickups.
    expect(text).not.toContain(String(PICKUP_EXACT.latitude));
  });

  it('does not accept a request when either side blocked the other, but the driver can still decline', async () => {
    const w = await world();
    // The rider blocked the driver.
    await insertBlock(api, w.maryam.id, w.driver.id);
    await expectServiceError(w.driver.client.call('rides.respondToBooking', w.requested, true), 'blocked');
    expect((await bookingRow(w.requested)).status).toBe('requested');
    // Declining is always possible.
    await expect(w.driver.client.call('rides.respondToBooking', w.requested, false)).resolves.toMatchObject({ status: 'declined' });

    // The driver blocked the rider.
    const other = await api.signUp({ name: 'Third Rider' });
    const later = await insertBooking(api, w.tripId, other.id, { status: 'requested' });
    await insertBlock(api, w.driver.id, other.id);
    await expectServiceError(w.driver.client.call('rides.respondToBooking', later, true), 'blocked');
    expect((await bookingRow(later)).status).toBe('requested');
    // Nothing was opened for the refused request: no group chat, no seat taken.
    expect((await tripRow(w.tripId)).group_thread_id).toBeNull();
  });

  it('unknown users cannot reach any driver method', async () => {
    const anon = api.client();
    await expectServiceError(anon.call('rides.getMyDriverProfile'), 'unauthorized');
    await expectServiceError(anon.call('rides.postTrip', newTrip()), 'unauthorized');
    await expectServiceError(anon.call('rides.respondToBooking', crypto.randomUUID(), true), 'unauthorized');
    const stranger = await insertUser(api);
    expect(stranger.id).toBeDefined();
  });
});
