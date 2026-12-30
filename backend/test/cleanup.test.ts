/**
 * The cleanup job (`POST /v1/cron/cleanup`, backend/src/core/cleanup.ts): it ends trips nobody ended, deletes
 * what is no longer needed, and one trip that fails never stops the others.
 */
import { randomUUID } from 'node:crypto';

import type { Booking, BookingWithContext } from '@/services/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { cleanup } from '../src/core/cleanup';
import { activeBookingBetween, LIVE_TRIP_MAX_MS } from '../src/ops';
import { insertBooking, insertDriver, insertThread, insertTrip, readEvents, today, tomorrow, withContext } from './fixtures';
import { createTestBackend, type TestBackend, type TestUser, THURSDAY_NOON } from './harness';

const HOUR = 3_600_000;
const MINUTE = 60_000;
const CRON_SECRET = 'test-cron-secret-0123456789';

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

/** One run of the job at the test clock's time (the cron route itself uses the server's clock). */
const runCleanup = () => cleanup(api.deps, api.clock.now());

const ago = (ms: number) => new Date(api.clock.now() - ms).toISOString();

const tripRow = async (id: string) => {
  const [row] = await api.db<{ status: string; cancel_reason: string | null }[]>`select status, cancel_reason from app.trips where id = ${id}::uuid`;
  return row;
};
const bookingRow = async (id: string) => {
  const [row] = await api.db<{ status: string; cancelled_by: string | null }[]>`select status, cancelled_by from app.bookings where id = ${id}::uuid`;
  return row;
};
const driverRow = async (id: string) => {
  const [row] = await api.db<{ completed_trips: number; reliability: number }[]>`
    select completed_trips, reliability from app.drivers where user_id = ${id}::uuid`;
  return row;
};
const systemKeys = async (threadId: string) =>
  (await api.db<{ system_key: string | null }[]>`select system_key from app.messages where thread_id = ${threadId}::uuid order by created_at, seq`).map(
    (m) => m.system_key,
  );

async function people(): Promise<{ driver: TestUser; sara: TestUser; noor: TestUser; hawre: TestUser }> {
  const driver = await api.signUp({ name: 'Ali Hassan' });
  const sara = await api.signUp({ name: 'Sara Ahmed' });
  const noor = await api.signUp({ name: 'Noor Haddad' });
  const hawre = await api.signUp({ name: 'Hawre Karim' });
  await insertDriver(api, driver.id);
  api.clock.set(THURSDAY_NOON);
  return { driver, sara, noor, hawre };
}

describe('cleanup: started trips nobody ended', () => {
  it('completes a trip started 13 hours ago, gives unpicked riders the benefit of the doubt and lets them rate', async () => {
    const { driver, sara, noor, hawre } = await people();
    const groupId = await insertThread(api, 'trip_group', [driver.id, sara.id, noor.id]);
    const tripId = await insertTrip(api, driver.id, {
      status: 'in_progress',
      date: '2026-12-09',
      groupThreadId: groupId,
      createdAt: ago(LIVE_TRIP_MAX_MS + HOUR),
    });
    const pickedUp = await insertBooking(api, tripId, sara.id, { status: 'confirmed', pickedUpAt: ago(12 * HOUR) });
    const notPickedUp = await insertBooking(api, tripId, noor.id, { status: 'confirmed' });
    const open = await insertBooking(api, tripId, hawre.id, { status: 'requested' });
    await api.db`
      insert into app.trip_live (trip_id, driver_lat, driver_lng, updated_at) values (${tripId}::uuid, 33.3, 44.4, ${ago(HOUR)}::timestamptz)`;

    const counts = await runCleanup();
    expect(counts.tripsAutoCompleted).toBe(1);
    expect(counts.tripsExpired).toBe(0);

    expect((await tripRow(tripId)).status).toBe('completed');
    expect(await bookingRow(pickedUp)).toMatchObject({ status: 'completed' });
    // The driver may only have forgotten to tap: not a no-show.
    expect(await bookingRow(notPickedUp)).toMatchObject({ status: 'completed' });
    // Nobody had accepted the open request: closed as a driver's decline, with no effect on reliability.
    expect(await bookingRow(open)).toMatchObject({ status: 'cancelled', cancelled_by: 'driver' });
    expect(await driverRow(driver.id)).toEqual({ completed_trips: 1, reliability: 1 });
    expect(await api.db`select 1 from app.trip_live`).toHaveLength(0);
    expect((await systemKeys(groupId)).at(-1)).toBe('system.tripCompleted');

    // The riders hear about it and both sides can rate.
    const events = (await readEvents(api, noor.id)).map((e) => e.ref);
    expect(events).toContainEqual({ type: 'booking.upserted', bookingId: notPickedUp });
    expect(events).toContainEqual({ type: 'trip.upserted', tripId });
    await expect(noor.client.call('rides.rateBooking', notPickedUp, 5, 'Fine')).resolves.toBeNull();
    await expect(driver.client.call('rides.rateBooking', notPickedUp, 4)).resolves.toBeNull();
    const seen = await noor.client.call<BookingWithContext>('rides.getBooking', notPickedUp);
    expect(seen.booking.status).toBe('completed');
    expect(seen.booking.ratingByRider).toBe(5);

    // Nothing is left to do the next time.
    expect(await runCleanup()).toMatchObject({ tripsAutoCompleted: 0, tripsExpired: 0, tripLive: 0 });
  });

  it('leaves a trip started less than 12 hours ago alone', async () => {
    const { driver, sara } = await people();
    const tripId = await insertTrip(api, driver.id, { status: 'in_progress', date: today(api), createdAt: ago(LIVE_TRIP_MAX_MS - 10 * MINUTE) });
    const booking = await insertBooking(api, tripId, sara.id, { status: 'confirmed' });
    expect((await runCleanup()).tripsAutoCompleted).toBe(0);
    expect((await tripRow(tripId)).status).toBe('in_progress');
    expect((await bookingRow(booking)).status).toBe('confirmed');
    // A minute later it is old enough.
    api.clock.advance(11 * MINUTE);
    expect((await runCleanup()).tripsAutoCompleted).toBe(1);
    expect((await tripRow(tripId)).status).toBe('completed');
  });
});

describe('cleanup: the look-up of started trips', () => {
  it('has a partial index on the trips in progress, and the clean-up query can use it', async () => {
    const [index] = await api.db<{ def: string }[]>`select indexdef as def from pg_indexes where schemaname = 'app' and indexname = 'trips_in_progress_idx'`;
    expect(index?.def).toMatch(/\(started_at\) WHERE \(status = 'in_progress'/);
    // Same shape as `autoCompleteTrips`; with sequential scans switched off the planner must pick the index.
    const plan = await api.db.begin(async (tx) => {
      await tx`set local enable_seqscan = off`;
      const rows = await tx<{ 'QUERY PLAN': string }[]>`
        explain select id from app.trips
        where status = 'in_progress' and started_at < ${new Date(THURSDAY_NOON).toISOString()}::timestamptz
        order by started_at, id limit 100`;
      return rows.map((r) => r['QUERY PLAN']).join('\n');
    });
    expect(plan).toContain('trips_in_progress_idx');
  });
});

describe('cleanup: scheduled trips whose start window closed', () => {
  it('cancels them as the driver, frees the riders, counts accepted ones against reliability and says no reason', async () => {
    const { driver, sara, noor } = await people();
    const groupId = await insertThread(api, 'trip_group', [driver.id, sara.id]);
    const tripId = await insertTrip(api, driver.id, { date: '2026-12-09', departureTime: '09:00', groupThreadId: groupId });
    const confirmed = await insertBooking(api, tripId, sara.id, { status: 'confirmed' });
    const requested = await insertBooking(api, tripId, noor.id, { status: 'requested' });
    await withContext(api, {}, async (ctx) => {
      expect((await activeBookingBetween(ctx, sara.id, driver.id))?.id).toBe(confirmed);
    });

    const counts = await runCleanup();
    expect(counts.tripsExpired).toBe(1);
    expect(counts.tripsAutoCompleted).toBe(0);

    expect(await tripRow(tripId)).toEqual({ status: 'cancelled', cancel_reason: null });
    expect(await bookingRow(confirmed)).toEqual({ status: 'cancelled', cancelled_by: 'driver' });
    expect(await bookingRow(requested)).toEqual({ status: 'cancelled', cancelled_by: 'driver' });
    // The one accepted booking was cancelled by the driver: reliability is the share they did not cancel.
    expect((await driverRow(driver.id)).reliability).toBe(0);
    expect((await systemKeys(groupId)).at(-1)).toBe('system.tripCancelled');
    const [message] = await api.db<{ system_params: unknown }[]>`
      select system_params from app.messages where thread_id = ${groupId}::uuid and system_key = 'system.tripCancelled'`;
    expect(message.system_params).toBeNull();
    const events = (await readEvents(api, sara.id)).map((e) => e.ref);
    expect(events).toContainEqual({ type: 'booking.upserted', bookingId: confirmed });

    // Free again: nothing active between them, and the rider can ask the driver for another trip.
    await withContext(api, {}, async (ctx) => {
      expect(await activeBookingBetween(ctx, sara.id, driver.id)).toBeNull();
    });
    const next = await insertTrip(api, driver.id, { date: tomorrow(api), departureTime: '10:00' });
    const again = await sara.client.call<Booking>('rides.requestBooking', {
      tripId: next,
      seats: 1,
      pickup: { label: 'Near the pharmacy', location: { latitude: 33.3121, longitude: 44.4302 } },
    });
    expect(again.status).toBe('requested');
  });

  it('leaves trips alone whose window is still open (today, or a late trip just after midnight)', async () => {
    const { driver } = await people();
    // Thursday 06:00 has passed at noon, but a trip can be started all day.
    const earlyToday = await insertTrip(api, driver.id, { date: today(api), departureTime: '06:00' });
    const tomorrowMorning = await insertTrip(api, driver.id, { date: tomorrow(api), departureTime: '06:00' });
    const late = await insertTrip(api, driver.id, { date: today(api), departureTime: '23:50', flexMinutes: 30 });
    expect((await runCleanup()).tripsExpired).toBe(0);

    api.clock.set('2026-12-10T21:30:00.000Z'); // Friday 00:30 in Baghdad: the late trip's window runs until 03:20
    expect((await runCleanup()).tripsExpired).toBe(1);
    expect((await tripRow(earlyToday)).status).toBe('cancelled');
    expect((await tripRow(late)).status).toBe('scheduled');

    api.clock.set('2026-12-11T00:30:00.000Z'); // 03:30
    expect((await runCleanup()).tripsExpired).toBe(1);
    expect((await tripRow(late)).status).toBe('cancelled');
    // Friday's own trip is open until the end of Friday.
    expect((await tripRow(tomorrowMorning)).status).toBe('scheduled');
  });

  it('never touches completed or cancelled trips', async () => {
    const { driver } = await people();
    const done = await insertTrip(api, driver.id, { date: '2026-12-01', status: 'completed' });
    const cancelled = await insertTrip(api, driver.id, { date: '2026-12-02', status: 'cancelled' });
    expect(await runCleanup()).toMatchObject({ tripsExpired: 0, tripsAutoCompleted: 0 });
    expect((await tripRow(done)).status).toBe('completed');
    expect((await tripRow(cancelled)).status).toBe('cancelled');
  });
});

describe('cleanup: one failing trip does not stop the others', () => {
  it('goes on with the next trips and tries the failed one again next time', async () => {
    const { driver, sara } = await people();
    const first = await insertTrip(api, driver.id, { date: '2026-12-07', departureTime: '08:00' });
    const bad = await insertTrip(api, driver.id, { date: '2026-12-08', departureTime: '08:00' });
    const last = await insertTrip(api, driver.id, { date: '2026-12-09', departureTime: '08:00' });
    await insertBooking(api, bad, sara.id, { status: 'confirmed' });
    // A trigger makes this one trip fail every time it is changed.
    await api.db.unsafe(`
      create function app.test_fail_trip() returns trigger language plpgsql as $$
      begin
        if new.id = '${bad}'::uuid then raise exception 'test failure'; end if;
        return new;
      end $$`);
    await api.db.unsafe('create trigger test_fail_trip before update on app.trips for each row execute function app.test_fail_trip()');
    try {
      expect((await runCleanup()).tripsExpired).toBe(2);
      expect((await tripRow(first)).status).toBe('cancelled');
      expect((await tripRow(last)).status).toBe('cancelled');
      expect((await tripRow(bad)).status).toBe('scheduled');
      // Its writes were rolled back whole: the rider's booking is untouched.
      expect(await api.db`select 1 from app.bookings where trip_id = ${bad}::uuid and status = 'confirmed'`).toHaveLength(1);
    } finally {
      await api.db.unsafe('drop trigger test_fail_trip on app.trips');
      await api.db.unsafe('drop function app.test_fail_trip()');
    }
    expect((await runCleanup()).tripsExpired).toBe(1);
    expect((await tripRow(bad)).status).toBe('cancelled');
  });
});

describe('cleanup: leftovers', () => {
  it('deletes live positions of trips that are not in progress and keeps the others', async () => {
    const { driver } = await people();
    const running = await insertTrip(api, driver.id, { status: 'in_progress', date: today(api), departureTime: '08:00', createdAt: ago(HOUR) });
    const others = [
      await insertTrip(api, driver.id, { status: 'completed', date: '2026-12-09', departureTime: '08:00' }),
      await insertTrip(api, driver.id, { status: 'cancelled', date: '2026-12-09', departureTime: '10:00' }),
      await insertTrip(api, driver.id, { status: 'scheduled', date: tomorrow(api), departureTime: '08:00' }),
    ];
    for (const id of [running, ...others]) {
      await api.db`
        insert into app.trip_live (trip_id, driver_lat, driver_lng, updated_at) values (${id}::uuid, 33.3, 44.4, ${api.clock.iso()}::timestamptz)`;
    }
    expect((await runCleanup()).tripLive).toBe(3);
    expect(await api.db<{ trip_id: string }[]>`select trip_id from app.trip_live`).toEqual([{ trip_id: running }]);
  });

  it('deletes traffic samples older than 24 hours', async () => {
    const at = (ms: number) => ago(ms);
    for (const age of [25 * HOUR, 24 * HOUR + MINUTE, 23 * HOUR, MINUTE]) {
      await api.db`
        insert into app.traffic_samples (cell, cell_lat, cell_lng, speed_kmh, contributor, sampled_at)
        values ('c', 33.3, 44.4, 30, 'x', ${at(age)}::timestamptz)`;
    }
    expect((await runCleanup()).trafficSamples).toBe(2);
    expect(await api.db`select 1 from app.traffic_samples`).toHaveLength(2);
  });

  it('deletes profile photos nobody uses after an hour, and keeps those in use', async () => {
    const { sara } = await people();
    const used = randomUUID();
    const orphan = randomUUID();
    const fresh = randomUUID();
    const insertAvatar = (id: string, userId: string, age: number) => api.db`
      insert into app.avatars (id, user_id, mime, bytes, created_at)
      values (${id}::uuid, ${userId}::uuid, 'image/png', ${Buffer.from([1, 2, 3])}, ${ago(age)}::timestamptz)`;
    await insertAvatar(used, sara.id, 5 * HOUR);
    await insertAvatar(orphan, sara.id, 2 * HOUR);
    await insertAvatar(fresh, sara.id, 30 * MINUTE);
    await api.db`update app.users set avatar_url = ${`avatar:${used}`} where id = ${sara.id}::uuid`;
    expect((await runCleanup()).avatars).toBe(1);
    const left = await api.db<{ id: string }[]>`select id from app.avatars order by id`;
    expect(left.map((r) => r.id).sort()).toEqual([used, fresh].sort());
  });

  it('removes files queued by account deletions that could not be deleted at the time', async () => {
    const path = 'verification/u1/doc1';
    await api.deps.documents.put(path, { bytes: new Uint8Array([1, 2, 3]), contentType: 'image/png' });
    await api.db`insert into app.document_deletions (storage_path, queued_at) values (${path}, ${ago(HOUR)}::timestamptz)`;
    expect((await runCleanup()).documents).toBe(1);
    expect(await api.deps.documents.get(path)).toBeNull();
    expect(await api.db`select 1 from app.document_deletions`).toHaveLength(0);
  });

  it('is served to the scheduler only, and answers with the counts', async () => {
    const denied = await api.fetch('/v1/cron/cleanup', { method: 'POST' });
    expect(denied.status).toBe(403);
    const response = await api.fetch('/v1/cron/cleanup', { method: 'POST', headers: { 'x-cron-secret': CRON_SECRET } });
    expect(response.status).toBe(200);
    const { data } = (await response.json()) as { data: Record<string, number> };
    expect(Object.keys(data)).toEqual(
      expect.arrayContaining(['tripsAutoCompleted', 'tripsExpired', 'tripLive', 'trafficSamples', 'avatars', 'documents']),
    );
  });
});
