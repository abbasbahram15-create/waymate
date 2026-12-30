/**
 * The life of a trip around its day: when it can be started (the shared start window, so a 23:50 trip can be
 * started after midnight), what the driver's list shows around midnight, and how long a started trip shows the
 * driver's exact position (a started trip is live for 12 hours, a position counts for 15 minutes; a position
 * that arrives while the trip is being completed is never kept).
 */
import type { LiveTripState, Trip } from '@/services/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { insertBooking, insertDriver, insertTrip, today } from './fixtures';
import { BAGHDAD, createTestBackend, expectServiceError, KARRADA, type TestBackend, type TestUser, THURSDAY_NOON } from './harness';
import { LIVE_POSITION_MAX_AGE_MS, LIVE_TRIP_MAX_MS } from '../src/ops';

const HOUR = 3_600_000;
const MINUTE = 60_000;
/** Thursday 10 December 2026 in Baghdad is UTC+3: these are the clock times used below. */
const THURSDAY_23_45 = '2026-12-10T20:45:00.000Z';
const FRIDAY_00_05 = '2026-12-10T21:05:00.000Z';
const FRIDAY_00_30 = '2026-12-10T21:30:00.000Z';
const FRIDAY_NOON = '2026-12-11T09:00:00.000Z';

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

async function driverWorld(): Promise<{ driver: TestUser; rider: TestUser }> {
  const driver = await api.signUp({ name: 'Ali Hassan' });
  const rider = await api.signUp({ name: 'Sara Ahmed' });
  await insertDriver(api, driver.id);
  return { driver, rider };
}

describe('starting a trip (the shared start window)', () => {
  it('starts a 23:50 trip with 30 minutes of flexibility at 00:05 the next day', async () => {
    const { driver } = await driverWorld();
    const trip = await insertTrip(api, driver.id, { date: '2026-12-10', departureTime: '23:50', flexMinutes: 30 });
    api.clock.set(FRIDAY_00_05);
    expect(today(api)).toBe('2026-12-11');
    await expect(driver.client.call<Trip>('rides.startTrip', trip)).resolves.toMatchObject({ id: trip, status: 'in_progress' });
  });

  it('starts a 00:30 trip at 23:45 the evening before', async () => {
    const { driver } = await driverWorld();
    const trip = await insertTrip(api, driver.id, { date: '2026-12-11', departureTime: '00:30', flexMinutes: 10 });
    api.clock.set(THURSDAY_23_45);
    expect(today(api)).toBe('2026-12-10');
    await expect(driver.client.call<Trip>('rides.startTrip', trip)).resolves.toMatchObject({ status: 'in_progress' });
  });

  it('says too_early for a trip tomorrow at noon, and the trip stays scheduled', async () => {
    const { driver } = await driverWorld();
    const trip = await insertTrip(api, driver.id, { date: '2026-12-11', departureTime: '12:00' });
    const e = await expectServiceError(driver.client.call('rides.startTrip', trip), 'conflict');
    expect(e.details).toEqual({ reason: 'too_early' });
    const [row] = await api.db<{ status: string }[]>`select status from app.trips where id = ${trip}::uuid`;
    expect(row.status).toBe('scheduled');
  });

  it('says too_late for a trip whose window closed, even on the same day', async () => {
    const { driver } = await driverWorld();
    // Window of a 07:30 trip (10 minutes of flexibility): its day, so it closes at midnight.
    const yesterday = await insertTrip(api, driver.id, { date: '2026-12-09', departureTime: '07:30' });
    const e = await expectServiceError(driver.client.call('rides.startTrip', yesterday), 'conflict');
    expect(e.details).toEqual({ reason: 'too_late' });
    // A late trip is open until 3 hours after its latest leaving time (23:50 + 30 min + 3 h = 03:20), not longer.
    const late = await insertTrip(api, driver.id, { date: '2026-12-10', departureTime: '23:50', flexMinutes: 30 });
    api.clock.set('2026-12-11T00:21:00.000Z'); // 03:21 in Baghdad
    expect((await expectServiceError(driver.client.call('rides.startTrip', late), 'conflict')).details).toEqual({ reason: 'too_late' });
    api.clock.set('2026-12-11T00:19:00.000Z'); // 03:19
    await expect(driver.client.call('rides.startTrip', late)).resolves.toMatchObject({ status: 'in_progress' });
  });

  it('answers a trip that is already in progress as before, whatever the time', async () => {
    const { driver } = await driverWorld();
    const trip = await insertTrip(api, driver.id, { date: '2026-12-10', departureTime: '08:00' });
    await driver.client.call('rides.startTrip', trip);
    api.clock.set(FRIDAY_NOON);
    await expect(driver.client.call('rides.startTrip', trip)).resolves.toMatchObject({ status: 'in_progress' });
  });
});

describe('the driver’s trip list around midnight', () => {
  it('keeps yesterday’s scheduled trip while its start window is open, and drops it afterwards', async () => {
    const { driver } = await driverWorld();
    const late = await insertTrip(api, driver.id, { date: '2026-12-10', departureTime: '23:50', flexMinutes: 30 });
    await insertTrip(api, driver.id, { date: '2026-12-10', departureTime: '18:00' });
    await insertTrip(api, driver.id, { date: '2026-12-10', departureTime: '09:00', status: 'completed' });
    await insertTrip(api, driver.id, { date: '2026-12-10', departureTime: '10:00', status: 'cancelled' });
    const todays = await insertTrip(api, driver.id, { date: '2026-12-11', departureTime: '09:00' });
    api.clock.set(FRIDAY_00_30);
    const ids = async () => (await driver.client.call<Trip[]>('rides.listMyTrips')).map((t) => t.id);
    // The 18:00 trip's window closed at midnight; finished or cancelled trips of yesterday are history.
    expect(await ids()).toEqual([late, todays]);
    api.clock.set('2026-12-11T00:30:00.000Z'); // 03:30: the late trip's window closed too
    expect(await ids()).toEqual([todays]);
  });

  it('keeps a started trip in the list on any later day', async () => {
    const { driver } = await driverWorld();
    const started = await insertTrip(api, driver.id, { date: '2026-12-08', status: 'in_progress' });
    await insertTrip(api, driver.id, { date: '2026-12-07', departureTime: '09:00' });
    expect((await driver.client.call<Trip[]>('rides.listMyTrips')).map((t) => t.id)).toEqual([started]);
  });
});

describe('the driver’s live position', () => {
  const share = (u: TestUser, at = BAGHDAD) => u.client.call('presence.updateMyLocation', at);

  async function started(startedMsAgo: number) {
    const { driver, rider } = await driverWorld();
    const trip = await insertTrip(api, driver.id, {
      date: today(api),
      departureTime: '11:30',
      status: 'in_progress',
      createdAt: new Date(api.clock.now() - startedMsAgo).toISOString(),
    });
    await insertBooking(api, trip, rider.id, { status: 'confirmed' });
    return { driver, rider, trip };
  }

  const liveRows = () => api.db<{ trip_id: string }[]>`select trip_id from app.trip_live`;

  it('stores a position for a trip started less than 12 hours ago, not for an older one', async () => {
    const fresh = await started(LIVE_TRIP_MAX_MS - 5 * MINUTE);
    await share(fresh.driver);
    expect(await liveRows()).toEqual([{ trip_id: fresh.trip }]);
    await api.reset();
    const stale = await started(LIVE_TRIP_MAX_MS + MINUTE);
    await share(stale.driver);
    expect(await liveRows()).toEqual([]);
  });

  it('shows the position to the rider while it is fresh and says nothing about it once it is 15 minutes old', async () => {
    const { driver, rider, trip } = await started(HOUR);
    await share(driver, KARRADA);
    const seen = await rider.client.call<LiveTripState>('rides.getLiveTrip', trip);
    expect(seen).toMatchObject({ phase: 'driver_en_route', driverLocation: KARRADA });
    expect(seen.etaToPickupS).toBeGreaterThan(0);

    api.clock.advance(LIVE_POSITION_MAX_AGE_MS);
    expect((await rider.client.call<LiveTripState>('rides.getLiveTrip', trip)).driverLocation).toBeDefined();
    api.clock.advance(1);
    for (const who of [rider, driver]) {
      const state = await who.client.call<LiveTripState>('rides.getLiveTrip', trip);
      expect(state.phase).toBe('driver_en_route');
      expect(state.driverLocation).toBeUndefined();
      expect(state.driverHeading).toBeUndefined();
      expect(state.etaToPickupS).toBeUndefined();
    }
    // A new position shows again.
    await share(driver, KARRADA);
    expect((await rider.client.call<LiveTripState>('rides.getLiveTrip', trip)).driverLocation).toEqual(KARRADA);
  });

  it('shows no position on a trip started more than 12 hours ago, however fresh the row is', async () => {
    const { rider, trip } = await started(LIVE_TRIP_MAX_MS + HOUR);
    await api.db`
      insert into app.trip_live (trip_id, driver_lat, driver_lng, driver_heading, updated_at)
      values (${trip}::uuid, ${KARRADA.latitude}::float8, ${KARRADA.longitude}::float8, 90, ${api.clock.iso()}::timestamptz)`;
    const state = await rider.client.call<LiveTripState>('rides.getLiveTrip', trip);
    expect(state.driverLocation).toBeUndefined();
    expect(state.driverHeading).toBeUndefined();
    expect(state.etaToPickupS).toBeUndefined();
  });

  /** Polls until `count` database sessions are waiting for a lock (the test would hang forever otherwise). */
  async function waitForLockWaiters(count: number): Promise<void> {
    for (let i = 0; i < 200; i += 1) {
      const [row] = await api.db<{ n: number }[]>`
        select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (row.n >= count) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`fewer than ${count} requests are waiting for a lock`);
  }

  it('keeps no row when a position arrives while the trip is being completed', async () => {
    const { driver, trip } = await started(HOUR);
    await share(driver);
    expect(await liveRows()).toHaveLength(1);
    api.clock.advance(5_000);

    // The completion holds the trip row and has deleted the position, but has not committed yet.
    const held = await api.db.reserve();
    let update: Promise<unknown> | undefined;
    try {
      await held`begin`;
      await held`update app.trips set status = 'completed', completed_at = ${api.clock.iso()}::timestamptz where id = ${trip}::uuid`;
      await held`delete from app.trip_live where trip_id = ${trip}::uuid`;
      update = share(driver, KARRADA);
      update.catch(() => undefined);
      // The update must wait for the completion (without the lock it would not wait and write a row).
      await waitForLockWaiters(1);
    } finally {
      await held`commit`;
      held.release();
    }
    await update;
    expect(await liveRows()).toEqual([]);
  });
});
