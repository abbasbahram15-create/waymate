import { distanceM, lineLengthM } from '@/utils/geo';

import { DB_STORAGE_KEY } from './db';
import { RESEED_DISTANCE_M } from './demo-controls';
import { DEMO_PHONE, DEMO_USER_ID, SEED_IDS } from './seed-ids';
import {
  BAGHDAD,
  ERBIL,
  expectServiceError,
  memoryStorage,
  RUTBA,
  signedInBackend,
  signIn,
  testBackend,
  THURSDAY_NOON,
} from './test-helpers';

const MANSOUR = { latitude: 33.3175, longitude: 44.3391 };

describe('demo controls', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('seeds once around the user, rebuilding an untouched world only when they are far away', async () => {
    const backend = testBackend();
    const demo = backend.services.demo;
    expect(await demo?.ensureSeeded?.(BAGHDAD)).toBe(true);
    // Nearby: the same world.
    expect(await demo?.ensureSeeded?.(MANSOUR)).toBe(false);
    expect(distanceM(BAGHDAD, MANSOUR)).toBeLessThan(RESEED_DISTANCE_M);
    // Far away and untouched: rebuilt around Erbil.
    expect(await demo?.ensureSeeded?.(ERBIL)).toBe(true);
    expect(backend.ctx.db.seed?.center).toEqual(ERBIL);
    const drivers = await backend.services.rides.listNearbyDrivers({ center: ERBIL, radiusM: 15_000 });
    expect(drivers.length).toBeGreaterThan(5);

    // Once a signed-in user did something, the world is theirs and is never moved.
    await signIn(backend, DEMO_PHONE);
    await backend.services.profile.updateMe({ displayName: 'Noor Ali' });
    expect(await demo?.ensureSeeded?.(BAGHDAD)).toBe(false);
    expect(backend.ctx.db.seed?.center).toEqual(ERBIL);
    await expectServiceError(demo?.ensureSeeded?.({ latitude: 0, longitude: 500 }) ?? Promise.resolve(), 'invalid_input');
  });

  it('"Seed around me" moves the world but keeps my account and session', async () => {
    const { backend, me } = await signedInBackend();
    await backend.services.profile.updateMe({ displayName: 'Noor Ali' });
    await backend.services.demo?.seedAround(ERBIL);
    expect((await backend.services.auth.getSession())?.userId).toBe(me);
    expect((await backend.services.profile.getMe()).displayName).toBe('Noor Ali');
    const reports = await backend.services.reports.listNear(ERBIL, 5000);
    expect(reports.length).toBeGreaterThan(0);
    expect((await backend.services.reports.listNear(BAGHDAD, 5000)).length).toBe(0);
  });

  it('signs in the demo user, as a verified driver with trips and requests when asked', async () => {
    const backend = testBackend();
    const session = await backend.services.demo?.signInDemoUser?.({ driver: true });
    expect(session?.userId).toBe(DEMO_USER_ID);
    const driver = await backend.services.rides.getMyDriverProfile();
    expect(driver?.profile.verification).toBe('verified');
    const trips = await backend.services.rides.listMyTrips();
    expect(trips.map((t) => t.id)).toEqual(
      expect.arrayContaining([SEED_IDS.myDriver.tomorrowMorning, SEED_IDS.myDriver.tomorrowEvening]),
    );
    const requests = await backend.services.rides.listTripBookings(SEED_IDS.myDriver.tomorrowMorning);
    expect(requests.map((b) => b.booking.id).sort()).toEqual([SEED_IDS.myDriver.confirmed, SEED_IDS.myDriver.requests[0]].sort());
  });

  it('"Reset demo" signs out, wipes saved data and starts a fresh world', async () => {
    const storage = memoryStorage();
    const { backend } = await signedInBackend(BAGHDAD, { storage });
    await backend.services.rides.cancelBooking(SEED_IDS.bookings.confirmed);
    jest.advanceTimersByTime(1000);
    expect(storage.data.has(DB_STORAGE_KEY)).toBe(true);

    await backend.services.demo?.reset();
    expect(await backend.services.auth.getSession()).toBeNull();
    expect(storage.data.has(DB_STORAGE_KEY)).toBe(false);
    await signIn(backend, DEMO_PHONE);
    const { booking } = await backend.services.rides.getBooking(SEED_IDS.bookings.confirmed);
    expect(booking.status).toBe('confirmed');
  });
});

describe('temporary demo routing and geocoding', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('routes along a line at city speed, with up to two alternatives', async () => {
    const backend = testBackend();
    const routes = await backend.services.routing.route({ origin: BAGHDAD, destination: MANSOUR, alternatives: true });
    expect(routes).toHaveLength(3);
    const [best] = routes;
    expect(best.source).toBe('mock');
    expect(best.geometry[0]).toEqual(BAGHDAD);
    expect(best.geometry.at(-1)).toEqual(MANSOUR);
    expect(best.distanceM).toBe(Math.round(lineLengthM(best.geometry)));
    expect(best.durationS).toBe(Math.round(best.distanceM / (32 / 3.6)));
    expect(best.steps.map((s) => s.maneuver.type)).toEqual(['depart', 'arrive']);
    for (const alternative of routes.slice(1)) expect(alternative.distanceM).toBeGreaterThan(best.distanceM);

    const short = await backend.services.routing.route({
      origin: BAGHDAD,
      destination: { latitude: 33.3297, longitude: 44.4219 },
      alternatives: true,
    });
    expect(short).toHaveLength(1);
    await expectServiceError(
      backend.services.routing.route({ origin: BAGHDAD, destination: { latitude: 120, longitude: 44 } }),
      'invalid_input',
    );
  });

  it('finds neighbourhoods by any of their names and labels points with the nearest one', async () => {
    const backend = testBackend();
    const [en] = await backend.services.geocoding.search('mansour', { near: BAGHDAD, lang: 'en' });
    expect(en).toMatchObject({ name: 'Mansour', city: 'Baghdad', nameLocalized: { ar: 'المنصور', ckb: 'مەنسوور' } });
    const [ar] = await backend.services.geocoding.search('منصور', { lang: 'ar' });
    expect(ar).toMatchObject({ id: en.id, name: 'المنصور' });
    const [ckb] = await backend.services.geocoding.search('کەڕادە', { lang: 'ckb' });
    const [arabicSpelling] = await backend.services.geocoding.search('كرادة', { lang: 'ckb' });
    expect(arabicSpelling.id).toBe(ckb.id);
    expect(await backend.services.geocoding.search('!!!')).toEqual([]);
    await expectServiceError(backend.services.geocoding.search('   '), 'invalid_input');

    const here = await backend.services.geocoding.reverse({ latitude: 33.3180, longitude: 44.3400 }, 'en');
    expect(here).toMatchObject({ name: 'Mansour', kind: 'pin' });
    const desert = await backend.services.geocoding.reverse(RUTBA, 'en');
    expect(desert?.kind).toBe('pin');
    expect(desert?.name).toBeTruthy();
    expect(await backend.services.geocoding.reverse({ latitude: 48.85, longitude: 2.35 }, 'en')).toBeNull();
  });
});
