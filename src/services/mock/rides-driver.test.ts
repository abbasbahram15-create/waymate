import { PRIVACY_GRID_M } from '@/config/app';
import { snapToGrid } from '@/utils/privacy';
import { addDays, todayInBaghdad, weekdayOf } from '@/utils/time';

import type { DriverProfileInput, NewTripInput } from '../types';
import { areaNameAt } from './places';
import { DEMO_USER_ID, SEED_IDS } from './seed-ids';
import { VERIFY_AFTER_MS } from './simulation';
import {
  BAGHDAD,
  driverBackend,
  expectServiceError,
  pathsEndingWith,
  recordEvents,
  signedInBackend,
  signIn,
  SUNDAY_MORNING,
  THURSDAY_NOON,
} from './test-helpers';

const GRID = PRIVACY_GRID_M.driverBase;
const ids = SEED_IDS.myDriver;
const tomorrow = () => addDays(todayInBaghdad(new Date()), 1);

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

function trip(overrides: Partial<NewTripInput> = {}): NewTripInput {
  return {
    date: tomorrow(),
    departureTime: '10:00',
    flexMinutes: 15,
    from: { label: 'Home', location: BAGHDAD, baseKind: 'home' },
    to: { label: 'Mansour', location: { latitude: 33.3172, longitude: 44.3495 } },
    seatsTotal: 3,
    ...overrides,
  };
}

describe('demo rides, driver side', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows a requested pickup to the driver only as its 500 m cell and area name, and the exact point after accepting', async () => {
    const { backend } = await driverBackend();
    const record = backend.ctx.db.bookings[ids.requests[0]];
    const exact = record.pickup.location;
    const list = await backend.services.rides.listTripBookings(ids.tomorrowMorning);
    const requested = list.find((b) => b.booking.id === ids.requests[0]);
    expect(requested?.booking.status).toBe('requested');
    expect(requested?.booking.pickup.location).toEqual(snapToGrid(exact, GRID));
    expect(requested?.booking.pickup.location).not.toEqual(exact);
    expect(requested?.booking.pickup.label).toBe(backend.ctx.text(areaNameAt(backend.ctx, exact), 'en'));
    expect(JSON.stringify(requested)).not.toContain(String(exact.latitude));
    expect(pathsEndingWith(requested, ['phone', 'exact'])).toEqual([]);

    const accepted = await backend.services.rides.respondToBooking(ids.requests[0], true);
    expect(accepted.status).toBe('confirmed');
    expect(accepted.pickup.location).toEqual(exact);
    expect(accepted.pickup.label).toBe(backend.ctx.text(record.pickup.label, 'en'));
    // The confirmed rider's pickup was exact all along.
    const confirmed = (await backend.services.rides.listTripBookings(ids.tomorrowMorning)).find((b) => b.booking.id === ids.confirmed);
    expect(confirmed?.booking.pickup.location).toEqual(backend.ctx.db.bookings[ids.confirmed].pickup.location);
  });

  it('accepting posts the system messages and creates or joins the trip group', async () => {
    const { backend, me } = await driverBackend();
    const { events } = recordEvents(backend);
    // The evening trip has no group yet.
    expect(backend.ctx.db.trips[ids.tomorrowEvening].groupThreadId).toBeUndefined();
    await backend.services.rides.respondToBooking(ids.requests[1], true);
    const evening = await backend.services.rides.getTrip(ids.tomorrowEvening);
    expect(evening.groupThreadId).toBeDefined();
    const group = await backend.services.chat.getThread(evening.groupThreadId ?? '');
    expect(group.kind).toBe('trip_group');
    expect(group.participants.map((p) => p.id).sort()).toEqual([me, SEED_IDS.riders.maryam].sort());
    const groupMessages = await backend.services.chat.listMessages(group.id);
    expect(groupMessages.at(-1)).toMatchObject({ systemKey: 'system.riderJoined', systemParams: { name: 'Maryam' } });
    const direct = await backend.services.chat.listMessages(backend.ctx.db.bookings[ids.requests[1]].threadId ?? '');
    expect(direct.at(-1)).toMatchObject({ systemKey: 'system.bookingConfirmed', systemParams: { name: 'Noor' } });
    expect(events).toContainEqual({ type: 'trip.upserted', trip: expect.objectContaining({ id: ids.tomorrowEvening, seatsBooked: 2 }) });
    expect(events).toContainEqual({ type: 'booking.upserted', booking: expect.objectContaining({ id: ids.requests[1], status: 'confirmed' }) });

    // The morning trip already has a group: the rider joins it.
    const morningGroup = backend.ctx.db.trips[ids.tomorrowMorning].groupThreadId ?? '';
    await backend.services.rides.respondToBooking(ids.requests[0], true);
    expect(backend.ctx.db.trips[ids.tomorrowMorning].groupThreadId).toBe(morningGroup);
    expect(backend.ctx.db.threads[morningGroup].participantIds).toContain(SEED_IDS.riders.hawre);
    expect((await backend.services.chat.listMessages(morningGroup)).at(-1)).toMatchObject({
      systemKey: 'system.riderJoined',
      systemParams: { name: 'Hawre' },
    });
  });

  it('never accepts more riders than seats', async () => {
    const { backend } = await driverBackend();
    // Bilal holds the only seat left after this change.
    await backend.services.rides.updateTrip(ids.tomorrowMorning, { seatsTotal: 1 });
    const e = await expectServiceError(backend.services.rides.respondToBooking(ids.requests[0], true), 'seats_unavailable');
    expect(e.details?.seatsLeft).toBe(0);
    const trip = await backend.services.rides.getTrip(ids.tomorrowMorning);
    expect(trip.seatsBooked).toBeLessThanOrEqual(trip.seatsTotal);
    // Seats cannot be reduced below what riders hold.
    await backend.services.rides.updateTrip(ids.tomorrowMorning, { seatsTotal: 4 });
    await backend.services.rides.respondToBooking(ids.requests[0], true);
    await expectServiceError(backend.services.rides.updateTrip(ids.tomorrowMorning, { seatsTotal: 1 }), 'seats_unavailable');
    await expectServiceError(backend.services.rides.updateTrip(ids.tomorrowMorning, { seatsTotal: 5 }), 'invalid_input');
  });

  it('answers a double tap the same way, and refuses to change an answer', async () => {
    const { backend } = await driverBackend();
    const [a, b] = await Promise.all([
      backend.services.rides.respondToBooking(ids.requests[0], true),
      backend.services.rides.respondToBooking(ids.requests[0], true),
    ]);
    expect(a.status).toBe('confirmed');
    expect(b.status).toBe('confirmed');
    const joined = Object.values(backend.ctx.db.messages).filter(
      (m) => m.systemKey === 'system.riderJoined' && m.systemUserParams?.name === SEED_IDS.riders.hawre,
    );
    expect(joined).toHaveLength(1);
    await expectServiceError(backend.services.rides.respondToBooking(ids.requests[0], false), 'conflict');
    const declined = await backend.services.rides.respondToBooking(ids.requests[1], false, 'Car is full');
    expect(declined).toMatchObject({ status: 'declined', cancelReason: 'Car is full' });
    await expectServiceError(backend.services.rides.respondToBooking(ids.requests[1], 'yes' as unknown as boolean), 'invalid_input');
  });

  it('only the driver answers requests', async () => {
    const { backend } = await signedInBackend();
    await expectServiceError(backend.services.rides.respondToBooking(SEED_IDS.bookings.requested, true), 'forbidden');
    await expectServiceError(backend.services.rides.listTripBookings(SEED_IDS.trips.ahmedTomorrowMorning), 'forbidden');
    await expectServiceError(backend.services.rides.startTrip(SEED_IDS.trips.ahmedTomorrowMorning), 'forbidden');
  });

  it('runs a trip: start, pick up, complete, then both sides rate', async () => {
    const { backend } = await driverBackend();
    const groupId = backend.ctx.db.trips[ids.tomorrowMorning].groupThreadId ?? '';
    const completedBefore = backend.ctx.db.drivers[DEMO_USER_ID].completedTrips;
    await expectServiceError(backend.services.rides.markPickedUp(ids.confirmed), 'conflict'); // not started
    await expectServiceError(backend.services.rides.completeTrip(ids.tomorrowMorning), 'conflict');

    const started = await backend.services.rides.startTrip(ids.tomorrowMorning);
    expect(started.status).toBe('in_progress');
    await expect(backend.services.rides.startTrip(ids.tomorrowMorning)).resolves.toMatchObject({ status: 'in_progress' });
    const picked = await backend.services.rides.markPickedUp(ids.confirmed);
    expect(picked.pickedUpAt).toBeDefined();
    await expectServiceError(backend.services.rides.markPickedUp(ids.requests[0]), 'conflict');
    // A picked-up rider can no longer cancel.
    await expectServiceError(backend.services.rides.cancelBooking(ids.confirmed), 'conflict');

    const done = await backend.services.rides.completeTrip(ids.tomorrowMorning);
    expect(done.status).toBe('completed');
    expect(backend.ctx.db.bookings[ids.confirmed].status).toBe('completed');
    // A request nobody answered is closed.
    expect(backend.ctx.db.bookings[ids.requests[0]]).toMatchObject({ status: 'cancelled', cancelledBy: 'driver' });
    expect(backend.ctx.db.drivers[DEMO_USER_ID].completedTrips).toBe(completedBefore + 1);
    const keys = (await backend.services.chat.listMessages(groupId)).map((m) => m.systemKey).filter(Boolean);
    expect(keys).toEqual(expect.arrayContaining(['system.tripStarted', 'system.pickedUp', 'system.tripCompleted']));

    const bilal = backend.ctx.db.users[SEED_IDS.riders.bilal];
    const countBefore = bilal.ratingCount;
    await backend.services.rides.rateBooking(ids.confirmed, 5, 'Very punctual');
    expect(bilal.ratingCount).toBe(countBefore + 1);
    expect(backend.ctx.db.bookings[ids.confirmed].ratingByDriver).toBe(5);
    await expectServiceError(backend.services.rides.rateBooking(ids.confirmed, 4), 'conflict');
    await expectServiceError(backend.services.rides.rateBooking(ids.requests[1], 4), 'conflict');
    await expectServiceError(backend.services.rides.rateBooking(ids.requests[1], 6), 'invalid_input');
  });

  it('cancelling a trip cancels its bookings and tells the riders', async () => {
    const { backend } = await driverBackend();
    const groupId = backend.ctx.db.trips[ids.tomorrowMorning].groupThreadId ?? '';
    const cancelled = await backend.services.rides.cancelTrip(ids.tomorrowMorning, 'Car repair');
    expect(cancelled.status).toBe('cancelled');
    for (const id of [ids.confirmed, ids.requests[0]]) {
      expect(backend.ctx.db.bookings[id]).toMatchObject({ status: 'cancelled', cancelledBy: 'driver', cancelReason: 'Car repair' });
    }
    expect((await backend.services.chat.listMessages(groupId)).at(-1)).toMatchObject({
      systemKey: 'system.tripCancelled',
      systemParams: { reason: 'Car repair' },
    });
    await expectServiceError(backend.services.rides.startTrip(ids.tomorrowMorning), 'conflict');
    expect((await backend.services.rides.listMyTrips()).find((t) => t.id === ids.tomorrowMorning)?.status).toBe('cancelled');
  });

  it('posts trips inside the rules: seats of the car, the next 7 days, in the future, 30 min apart', async () => {
    const { backend } = await driverBackend();
    const rides = backend.services.rides;
    expect((await expectServiceError(rides.postTrip(trip({ seatsTotal: 5 })), 'invalid_input')).details?.field).toBe('seatsTotal');
    expect(
      (await expectServiceError(rides.postTrip(trip({ date: addDays(tomorrow(), 7) })), 'invalid_input')).details?.field,
    ).toBe('date');
    const today = todayInBaghdad(new Date());
    expect(
      (await expectServiceError(rides.postTrip(trip({ date: today, departureTime: '11:00' })), 'invalid_input')).details?.field,
    ).toBe('departureTime');
    await expectServiceError(rides.postTrip(trip({ departureTime: '08:00' })), 'conflict'); // 07:45 exists
    await expectServiceError(rides.postTrip(trip({ departureTime: '25:00' })), 'invalid_input');
    await expectServiceError(
      rides.postTrip(trip({ to: { label: 'Tehran', location: { latitude: 35.6892, longitude: 51.389 } } })),
      'invalid_input',
    );

    const posted = await rides.postTrip(trip({ departureTime: '١٠:٣٠', note: '  Quiet\u202E ride ' }));
    expect(posted).toMatchObject({ departureTime: '10:30', seatsTotal: 3, seatsBooked: 0, status: 'scheduled', note: 'Quiet ride' });
    // My home is public only as its grid cell and area name.
    const home = backend.ctx.db.drivers[DEMO_USER_ID].bases.find((b) => b.kind === 'home');
    expect(posted.from.location).toEqual(snapToGrid(home?.exact ?? BAGHDAD, GRID));
    expect(posted.from.label).toBe(backend.ctx.text(home?.areaName ?? '', 'en'));
    expect(posted.from.baseKind).toBe('home');
    expect((await rides.listMyTrips()).map((t) => t.id)).toContain(posted.id);
  });

  it('stores a custom start only as an area name, never the typed label', async () => {
    const { backend } = await driverBackend();
    const custom = { latitude: 33.3152, longitude: 44.3661 };
    const posted = await backend.services.rides.postTrip(
      trip({ from: { label: 'Street 14, house 22 (my home)', location: custom } }),
    );
    expect(JSON.stringify(posted.from.label)).not.toContain('house 22');
    expect(posted.from.label).toBe(backend.ctx.text(areaNameAt(backend.ctx, custom), 'en'));
    expect(posted.from.baseKind).toBeUndefined();
  });

  it('repeats a trip on the chosen weekdays inside the booking window', async () => {
    jest.setSystemTime(SUNDAY_MORNING);
    const { backend } = await driverBackend();
    const first = await backend.services.rides.postTrip(trip({ departureTime: '12:00', repeatWeekdays: [4, 0, 1, 2, 3, 3] }));
    expect(first.repeatWeekdays).toEqual([0, 1, 2, 3, 4]);
    const series = Object.values(backend.ctx.db.trips).filter((t) => t.seriesId && t.seriesId === backend.ctx.db.trips[first.id].seriesId);
    const today = todayInBaghdad(new Date());
    // Monday (tomorrow) to next Sunday, Sunday–Thursday only.
    expect(series.map((t) => t.date).sort()).toEqual(
      [1, 2, 3, 4, 7].map((d) => addDays(today, d)),
    );
    for (const t of series) expect([0, 1, 2, 3, 4]).toContain(weekdayOf(t.date));
  });

  it('only drivers post trips', async () => {
    const { backend } = await signedInBackend();
    await expectServiceError(backend.services.rides.postTrip(trip()), 'forbidden');
    await expect(backend.services.rides.getMyDriverProfile()).resolves.toBeNull();
    expect(await backend.services.rides.listMyTrips()).toEqual([]);
  });

  it('sets up a driver profile: exact bases and plate for the owner only, a neighbourhood name for everyone else', async () => {
    const { backend } = await signedInBackend();
    const mine = await backend.services.rides.upsertDriverProfile(PROFILE);
    expect(mine.profile.verification).toBe('unverified');
    expect(mine.plate).toBe('بغداد 456789');
    expect(mine.profile.vehicle.plateMasked).toBe('بغداد ••••89');
    expect(mine.privateBases.map((b) => b.exact)).toEqual(PROFILE.bases.map((b) => b.exact));
    for (const base of mine.privateBases) expect(base.approxCenter).toEqual(snapToGrid(base.exact, GRID));
    // A typed street address is never published: the known neighbourhood is.
    expect(mine.profile.bases.find((b) => b.kind === 'home')?.areaName).toBe('Karrada');
    expect((await backend.services.profile.getMe()).hasDriverProfile).toBe(true);

    // Someone else sees no exact point and no plate.
    await backend.services.auth.signOut();
    await signIn(backend, '+9647701111111');
    await backend.services.auth.signOut();
    await signIn(backend, '+9647502222222');
    const publicView = await backend.services.rides.getDriver(DEMO_USER_ID);
    expect(pathsEndingWith(publicView, ['exact', 'plate', 'phone'])).toEqual([]);
    expect(JSON.stringify(publicView)).not.toContain('456789');
  });

  it('refuses bases outside Iraq and a plate that belongs to another driver', async () => {
    const { backend } = await signedInBackend();
    const abroad = { ...PROFILE, bases: [{ kind: 'home' as const, exact: { latitude: 29.37, longitude: 47.98 } }] };
    expect((await expectServiceError(backend.services.rides.upsertDriverProfile(abroad), 'invalid_input')).details?.field).toBe(
      'bases.0.exact',
    );
    const taken = backend.ctx.db.drivers[SEED_IDS.drivers.ahmed].vehicle.plate;
    const e = await expectServiceError(
      backend.services.rides.upsertDriverProfile({ ...PROFILE, vehicle: { ...PROFILE.vehicle, plate: taken.replace(' ', '  ') } }),
      'conflict',
    );
    expect(e.details?.field).toBe('vehicle.plate');
    const twoHomes = { ...PROFILE, bases: [PROFILE.bases[0], { ...PROFILE.bases[0] }] };
    await expectServiceError(backend.services.rides.upsertDriverProfile(twoHomes), 'invalid_input');
  });

  it('checks the documents: pending at once, verified about 5 s later (demo)', async () => {
    const { backend, me } = await signedInBackend();
    const { events } = recordEvents(backend);
    await expectServiceError(backend.services.rides.submitVerification([{ kind: 'driving_license', uri: 'file:///a.jpg' }]), 'conflict');
    await backend.services.rides.upsertDriverProfile(PROFILE);
    const missing = await expectServiceError(
      backend.services.rides.submitVerification([{ kind: 'driving_license', uri: 'file:///a.jpg' }]),
      'invalid_input',
    );
    expect(missing.details?.missing).toEqual(['taxi_permit', 'vehicle_registration']);
    const docs = [
      { kind: 'driving_license' as const, uri: 'file:///a.jpg' },
      { kind: 'taxi_permit' as const, uri: 'file:///b.jpg' },
      { kind: 'vehicle_registration' as const, uri: 'file:///c.jpg' },
    ];
    await expect(backend.services.rides.submitVerification(docs)).resolves.toBe('pending');
    jest.advanceTimersByTime(VERIFY_AFTER_MS - 100);
    expect((await backend.services.rides.getMyDriverProfile())?.profile.verification).toBe('pending');
    jest.advanceTimersByTime(200);
    expect((await backend.services.rides.getMyDriverProfile())?.profile.verification).toBe('verified');
    expect(events).toContainEqual({ type: 'me.updated', me: expect.objectContaining({ id: me, driverVerified: true }) });

    // A new car needs new documents.
    const changed = await backend.services.rides.upsertDriverProfile({ ...PROFILE, vehicle: { ...PROFILE.vehicle, plate: 'Baghdad 777888' } });
    expect(changed.profile.verification).toBe('unverified');
  });
});
