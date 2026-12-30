import { DEMO_USER_ID as BOOTSTRAP_DEMO_USER_ID } from '@/services/bootstrap';
import { MAX_BOOKING_DAYS_AHEAD } from '@/config/app';
import { distanceM } from '@/utils/geo';
import { addDays, todayInBaghdad, weekdayOf } from '@/utils/time';

import { isReportActive } from '../rules/reports';
import { CITIES } from './areas';
import type { MockContext } from './context';
import { DRIVER_DEFS, RIDER_DEFS } from './names';
import { DEMO_PHONE, DEMO_USER_ID, driverIdOf, riderIdOf, SEED_IDS, seedTripId } from './seed-ids';
import { BAGHDAD, ERBIL, RUTBA, SUNDAY_MORNING, testBackend, THURSDAY_NOON } from './test-helpers';

const ARABIC_SCRIPT = /[؀-ۿ]/;
const LATIN = /[A-Za-z]/;

async function seeded(center = BAGHDAD, seed = 42) {
  const backend = testBackend({ seed });
  await backend.services.demo?.ensureSeeded?.(center);
  return backend;
}

function englishAreaNames(ctx: MockContext): Set<string> {
  return new Set(Object.values(ctx.db.drivers).flatMap((d) => d.bases.map((b) => ctx.text(b.areaName, 'en'))));
}

describe('demo seed', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('uses the same demo user id as the bootstrap', () => {
    expect(DEMO_USER_ID).toBe(BOOTSTRAP_DEMO_USER_ID);
    expect(SEED_IDS.me).toBe(DEMO_USER_ID);
  });

  it('maps every seeded person to the ids in SEED_IDS', () => {
    for (const def of DRIVER_DEFS) expect(Object.values(SEED_IDS.drivers)).toContain(driverIdOf(def.key));
    for (const def of RIDER_DEFS) expect(Object.values(SEED_IDS.riders)).toContain(riderIdOf(def.key));
    expect(SEED_IDS.trips.ahmedTomorrowMorning).toBe(seedTripId('ahmed', 1, 'am'));
    expect(SEED_IDS.trips.mustafaTomorrowEvening).toBe(seedTripId('mustafa', 1, 'pm'));
    expect(SEED_IDS.trips.karwanTomorrowMorning).toBe(seedTripId('karwan', 1, 'am'));
  });

  it('creates the demo user with the demo phone', async () => {
    const { ctx } = await seeded();
    const me = ctx.db.users[DEMO_USER_ID];
    expect(me.displayName).toBe('Noor Hassan');
    expect(me.phone).toBe(DEMO_PHONE);
  });

  it('seeds 12 drivers with mixed Arabic, Kurdish and Latin names and other-script spellings', async () => {
    const { ctx } = await seeded();
    const drivers = Object.values(ctx.db.drivers);
    expect(drivers).toHaveLength(12);
    const names = drivers.map((d) => ctx.db.users[d.userId].displayName);
    expect(names.some((n) => ARABIC_SCRIPT.test(n))).toBe(true);
    expect(names.some((n) => LATIN.test(n))).toBe(true);
    // Kurdish-only letters (ە ێ ۆ ڕ ڵ) appear in some names.
    expect(names.some((n) => /[ەێۆڕڵ]/.test(n))).toBe(true);
    for (const d of drivers) expect(Object.keys(ctx.db.users[d.userId].altNames ?? {}).length).toBeGreaterThan(0);
  });

  it('names driver areas after real Baghdad neighbourhoods', async () => {
    const { ctx } = await seeded();
    const baghdad = CITIES.find((c) => c.key === 'baghdad');
    const known = new Set(baghdad?.areas.map((a) => a.name.en));
    const names = englishAreaNames(ctx);
    for (const name of names) expect(known.has(name)).toBe(true);
    // Most drivers live close to the centre.
    const near = Object.values(ctx.db.drivers).filter((d) =>
      d.bases.some((b) => b.kind === 'home' && distanceM(BAGHDAD, b.exact) <= 3000),
    );
    expect(near.length).toBeGreaterThanOrEqual(7);
  });

  it('uses Erbil neighbourhoods around Erbil and generic district labels in the desert', async () => {
    const erbil = await seeded(ERBIL);
    const erbilNames = new Set(CITIES.find((c) => c.key === 'erbil')?.areas.map((a) => a.name.en));
    for (const name of englishAreaNames(erbil.ctx)) expect(erbilNames.has(name)).toBe(true);
    expect(erbil.ctx.db.seed?.plateProvince).toBe('أربيل');

    const desert = await seeded(RUTBA);
    const generic = new Set([
      'City centre',
      'North district',
      'South district',
      'East district',
      'West district',
      'University area',
      'Market area',
      'Old town',
      'New district',
      'Industrial area',
    ]);
    for (const name of englishAreaNames(desert.ctx)) expect(generic.has(name)).toBe(true);
    // The same keys resolve in Arabic and Kurdish.
    const base = Object.values(desert.ctx.db.drivers)[0].bases[0];
    expect(desert.ctx.text(base.areaName, 'ar')).toMatch(ARABIC_SCRIPT);
    expect(desert.ctx.text(base.areaName, 'ckb')).toMatch(ARABIC_SCRIPT);
  });

  it('covers the next 7 Baghdad dates with trips, with at least 8 tomorrow', async () => {
    const { ctx } = await seeded();
    const today = todayInBaghdad(new Date(THURSDAY_NOON));
    const trips = Object.values(ctx.db.trips);
    for (let d = 1; d <= MAX_BOOKING_DAYS_AHEAD; d++) {
      expect(trips.some((t) => t.date === addDays(today, d))).toBe(true);
    }
    const tomorrow = addDays(today, 1);
    expect(weekdayOf(tomorrow)).toBe(5); // Friday: everyone still drives tomorrow in a fresh demo
    expect(trips.filter((t) => t.date === tomorrow).length).toBeGreaterThanOrEqual(8);
    // Saturday: only the drivers who work weekends.
    const saturday = trips.filter((t) => t.date === addDays(today, 2));
    expect(saturday.length).toBeGreaterThan(0);
    for (const t of saturday) {
      const def = DRIVER_DEFS.find((d) => driverIdOf(d.key) === t.driverId);
      expect(def?.weekends).toBe(true);
    }
    // Nothing in the past.
    expect(trips.every((t) => t.date >= today)).toBe(true);
  });

  it('seeds 10 active reports (one of them mine) and 3 traffic segments near the centre', async () => {
    const { ctx } = await seeded();
    const reports = Object.values(ctx.db.reports);
    expect(reports).toHaveLength(10);
    expect(reports.every((r) => isReportActive(r, Date.now()))).toBe(true);
    expect(reports.filter((r) => r.reporterId === DEMO_USER_ID).map((r) => r.id)).toEqual([SEED_IDS.myReport]);
    expect(reports.every((r) => distanceM(BAGHDAD, r.location) <= 5000)).toBe(true);
    const traffic = Object.values(ctx.db.traffic);
    expect(traffic).toHaveLength(3);
    expect(new Set(traffic.map((t) => t.severity))).toEqual(new Set(['moderate', 'heavy', 'standstill']));
    for (const t of traffic) expect(t.geometry.length).toBeGreaterThanOrEqual(2);
  });

  it('gives me one confirmed booking tomorrow with an agreed 3,000 IQD per seat, and one requested', async () => {
    const { ctx } = await seeded();
    const tomorrow = addDays(todayInBaghdad(new Date(THURSDAY_NOON)), 1);
    const mine = Object.values(ctx.db.bookings).filter((b) => b.riderId === DEMO_USER_ID);
    expect(mine).toHaveLength(2);
    const confirmed = ctx.db.bookings[SEED_IDS.bookings.confirmed];
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.agreedPrice).toMatchObject({ amount: 3000, currency: 'IQD', per: 'seat' });
    expect(ctx.db.trips[confirmed.tripId].date).toBe(tomorrow);
    const offer = Object.values(ctx.db.messages).find((m) => m.threadId === SEED_IDS.threads.ahmed && m.priceOffer);
    expect(offer?.priceOffer).toMatchObject({ amount: 3000, status: 'accepted', bookingId: confirmed.id });
    expect(ctx.db.bookings[SEED_IDS.bookings.requested].status).toBe('requested');
    // Karwan's trip stays free for booking flows.
    expect(Object.values(ctx.db.bookings).some((b) => b.tripId === SEED_IDS.trips.karwanTomorrowMorning)).toBe(false);
  });

  it('seeds three chats for me: Ahmed, Mustafa and the trip group', async () => {
    const { ctx } = await seeded();
    const threads = Object.values(ctx.db.threads).filter((t) => t.participantIds.includes(DEMO_USER_ID));
    expect(threads.map((t) => t.id).sort()).toEqual(
      [SEED_IDS.threads.ahmed, SEED_IDS.threads.mustafa, SEED_IDS.threads.tripGroup].sort(),
    );
    expect(ctx.db.trips[SEED_IDS.trips.ahmedTomorrowMorning].groupThreadId).toBe(SEED_IDS.threads.tripGroup);
    for (const t of threads) expect(Object.values(ctx.db.messages).some((m) => m.threadId === t.id)).toBe(true);
  });

  it('is deterministic for a seed and a centre', async () => {
    const a = await seeded(BAGHDAD, 7);
    const b = await seeded(BAGHDAD, 7);
    expect(Object.keys(a.ctx.db.trips).sort()).toEqual(Object.keys(b.ctx.db.trips).sort());
    expect(Object.values(a.ctx.db.drivers).map((d) => d.vehicle.plate)).toEqual(
      Object.values(b.ctx.db.drivers).map((d) => d.vehicle.plate),
    );
  });

  it('seeds lazily around Baghdad on the first call when nobody seeded', async () => {
    const backend = testBackend();
    expect(backend.ctx.db.seed).toBeNull();
    await backend.services.reports.listNear(BAGHDAD, 5000);
    expect(backend.ctx.db.seed?.cityKey).toBe('baghdad');
  });

  it('tops up a stored world on a later day: past trips finish, new days get trips', async () => {
    const backend = await seeded();
    const { ctx } = backend;
    const ahmedTrip = ctx.db.trips[SEED_IDS.trips.ahmedTomorrowMorning];
    jest.setSystemTime(new Date(THURSDAY_NOON.getTime() + 3 * 86_400_000));
    backend.ctx.onLoaded();
    expect(ahmedTrip.status).toBe('completed');
    expect(ctx.db.bookings[SEED_IDS.bookings.confirmed].status).toBe('completed');
    const today = todayInBaghdad(new Date());
    expect(Object.values(ctx.db.trips).some((t) => t.date === addDays(today, MAX_BOOKING_DAYS_AHEAD))).toBe(true);
    expect(Object.values(ctx.db.reports).filter((r) => isReportActive(r, Date.now())).length).toBeGreaterThanOrEqual(6);
  });
});

describe('demo seed on a working day', () => {
  it('skips weekend days for drivers who do not work weekends', async () => {
    jest.useFakeTimers({ now: SUNDAY_MORNING });
    try {
      const { ctx } = await seeded();
      const today = todayInBaghdad(new Date(SUNDAY_MORNING));
      const friday = addDays(today, 5);
      expect(weekdayOf(friday)).toBe(5);
      const fridayDrivers = new Set(Object.values(ctx.db.trips).filter((t) => t.date === friday).map((t) => t.driverId));
      for (const def of DRIVER_DEFS) expect(fridayDrivers.has(driverIdOf(def.key))).toBe(def.weekends);
    } finally {
      jest.useRealTimers();
    }
  });
});
