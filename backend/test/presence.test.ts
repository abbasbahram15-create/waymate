import { PRIVACY_GRID_M } from '@/config/app';
import type { LatLng, NearbyUser } from '@/services/types';
import { distanceM } from '@/utils/geo';
import { snapToGrid } from '@/utils/privacy';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { insertBlock, insertBooking, insertDriver, insertTrip, offset } from './fixtures';
import { BAGHDAD, createTestBackend, expectServiceError, type TestBackend, THURSDAY_NOON, type TestUser } from './harness';

const GRID = PRIVACY_GRID_M.nearbyUser;
const MINUTE = 60_000;
const ERBIL: LatLng = { latitude: 36.1912, longitude: 44.0092 };
const EXACT: LatLng = { latitude: 33.31234, longitude: 44.42345 };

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

const share = (u: TestUser, at: LatLng = EXACT, heading?: number, speed?: number) =>
  u.client.call('presence.updateMyLocation', at, heading, speed);
const nearby = (u: TestUser, center: LatLng = BAGHDAD, radius = 5000) => u.client.call<NearbyUser[]>('presence.listNearby', center, radius);

/** Signs several people up (each sign-up takes a minute of the test clock, so share positions afterwards). */
async function signUps(...names: string[]): Promise<TestUser[]> {
  const out: TestUser[] = [];
  for (const name of names) out.push(await api.signUp({ name }));
  return out;
}

describe('presence.updateMyLocation', () => {
  it('keeps only the 300 m cell of my position, never the exact point', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    await share(sara, EXACT, 93, 40);
    const rows = await api.db<{ cell_lat: number; cell_lng: number; heading: number }[]>`select cell_lat, cell_lng, heading from app.presence`;
    expect(rows).toHaveLength(1);
    expect({ latitude: rows[0].cell_lat, longitude: rows[0].cell_lng }).toEqual(snapToGrid(EXACT, GRID));
    expect(rows[0].cell_lat).not.toBe(EXACT.latitude);
    expect(rows[0].heading % 15).toBe(0);
    expect(rows[0].heading).toBe(90);

    // Nothing in the whole database holds the exact point of a plain presence update.
    const dump = JSON.stringify(
      await api.db`
        select to_jsonb(p) as p from app.presence p
        union all select to_jsonb(s) from app.traffic_samples s
        union all select to_jsonb(l) from app.trip_live l`,
    );
    expect(dump).not.toContain(String(EXACT.latitude));
    expect(dump).not.toContain(String(EXACT.longitude));
    expect(dump).not.toContain(sara.phone);
  });

  it('is rate limited to one update per few seconds, and a retry later works', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    await share(sara);
    const e = await expectServiceError(share(sara), 'rate_limited');
    expect(e.retryAfterS).toBeGreaterThan(0);
    api.clock.advance(5000);
    await share(sara, { latitude: 33.32, longitude: 44.43 });
    expect(await api.db`select 1 from app.presence`).toHaveLength(1);
  });

  it('validates the input and needs a signed-in user', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    await expectServiceError(share(sara, { latitude: 33.3, longitude: 200 }), 'invalid_input');
    await expectServiceError(sara.client.call('presence.updateMyLocation', 'here'), 'invalid_input');
    // A heading of -1 means "unknown" (GPS), not an error.
    await expect(share(sara, EXACT, -1)).resolves.toBeNull();
    await expectServiceError(api.client().call('presence.updateMyLocation', EXACT), 'unauthorized');
    expect(await api.db<{ heading: number | null }[]>`select heading from app.presence`).toEqual([{ heading: null }]);
  });

  it('stores nothing in ghost mode, and removes what was there', async () => {
    const [sara, ali] = await signUps('Sara Ahmed', 'Ali Hassan');
    await share(ali);
    await share(sara, EXACT, 90, 5);
    expect(await nearby(ali)).toHaveLength(1);

    await api.db`update app.users set visibility = 'ghost' where id = ${sara.id}::uuid`;
    api.clock.advance(MINUTE);
    await share(sara, EXACT, 90, 5);
    expect(await api.db`select 1 from app.presence where user_id = ${sara.id}::uuid`).toHaveLength(0);
    expect(await api.db`select 1 from app.traffic_samples where sampled_at > ${new Date(api.clock.now() - 30_000).toISOString()}::timestamptz`).toHaveLength(0);
    expect(await nearby(ali)).toEqual([]);
    // A ghost still sees others (and is just not seen).
    await share(ali);
    expect(await nearby(sara)).toHaveLength(1);
  });

  it('rotates the public handle every 10-15 minutes and after a gap, and it is never the user id', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const handles: string[] = [];
    const sample = async () => {
      api.clock.advance(MINUTE);
      await share(sara);
      await share(ali, offset(EXACT, 0.02, 0));
      handles.push((await nearby(ali, EXACT, 1000))[0].id);
    };
    await sample();
    const first = handles[0];
    for (let i = 0; i < 8; i += 1) await sample(); // 9 minutes in: same handle
    expect(new Set(handles).size).toBe(1);
    for (let i = 0; i < 7; i += 1) await sample(); // 16 minutes in: rotated
    expect(handles.at(-1)).not.toBe(first);
    expect(handles).not.toContain(sara.id);
    expect(handles.every((h) => h !== ali.id)).toBe(true);

    // A gap longer than the 2 minutes a position counts also starts a new handle.
    const before = handles.at(-1);
    api.clock.advance(3 * MINUTE);
    await share(sara);
    expect((await nearby(ali, EXACT, 1000))[0].id).not.toBe(before);
  });

  it('records a speed sample only while moving, without a user id', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    await share(sara, EXACT, 90, 0.5);
    expect(await api.db`select 1 from app.traffic_samples`).toHaveLength(0);
    api.clock.advance(5000);
    await share(sara, EXACT, 90, 35);
    const rows = await api.db<{ speed_kmh: number; contributor: string }[]>`select speed_kmh, contributor from app.traffic_samples`;
    expect(rows).toHaveLength(1);
    expect(rows[0].speed_kmh).toBe(35);
    expect(rows[0].contributor).not.toContain(sara.id);
    expect(rows[0].contributor).toMatch(/^[0-9a-f]{32}$/);
  });

  it('stores the exact position on the trips I drive that are in progress (riders only)', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' }); // the driver
    const ali = await api.signUp({ name: 'Ali Hassan' }); // confirmed rider
    const noor = await api.signUp({ name: 'Noor Karim' }); // not on the trip
    await insertDriver(api, sara.id);
    const tripId = await insertTrip(api, sara.id, { status: 'in_progress', date: '2026-12-10' });
    await insertBooking(api, tripId, ali.id, { status: 'confirmed' });
    await share(sara, EXACT, 100);
    const [live] = await api.db<{ driver_lat: number; driver_lng: number }[]>`select driver_lat, driver_lng from app.trip_live where trip_id = ${tripId}::uuid`;
    expect(live).toEqual({ driver_lat: EXACT.latitude, driver_lng: EXACT.longitude });
    // The driver is still only a snapped cell in presence.
    const seen = await nearby(noor, EXACT, 2000);
    expect(seen).toHaveLength(1);
    expect(seen[0].location).toEqual(snapToGrid(EXACT, GRID));
    // Someone who drives nothing stores no live position.
    await share(noor, EXACT);
    expect(await api.db`select 1 from app.trip_live`).toHaveLength(1);
  });
});

describe('presence.listNearby', () => {
  it('shows others on the 300 m grid with rounded headings, never myself, and no real ids', async () => {
    const [sara, ali, noor] = await signUps('Sara Ahmed', 'Ali Hassan', 'Noor Karim');
    await share(sara, EXACT, 93);
    await share(ali, offset(EXACT, 0.004, 0.003), 47);
    await share(noor, offset(EXACT, -0.004, 0.002), 181);
    const seen = await nearby(sara);
    expect(seen).toHaveLength(2);
    for (const u of seen) {
      expect(Object.keys(u).sort()).toEqual(['avatarColor', 'heading', 'id', 'kind', 'lastSeenAt', 'location']);
      expect(u.location).toEqual(snapToGrid(u.location, GRID));
      expect((u.heading ?? -1) % 15).toBe(0);
      expect(u.kind).toBe('driver');
      for (const p of [sara, ali, noor]) expect(u.id).not.toBe(p.id);
    }
    expect(new Set(seen.map((u) => u.id)).size).toBe(2);
    const text = JSON.stringify(seen);
    for (const p of [sara, ali, noor]) {
      expect(text).not.toContain(p.id);
      expect(text).not.toContain(p.phone);
    }
    expect(text).not.toContain(String(EXACT.latitude));
    // Nearest first, and the radius is honoured.
    const distances = seen.map((u) => distanceM(EXACT, u.location));
    expect([...distances].sort((a, b) => a - b)).toEqual(distances);
    expect(await nearby(sara, EXACT, 300)).toEqual([]);
    for (const u of await nearby(sara, EXACT, 800)) expect(distanceM(EXACT, u.location)).toBeLessThanOrEqual(800);
    expect(await nearby(sara, ERBIL, 5000)).toEqual([]);
  });

  it('shows a position for 2 minutes only', async () => {
    const [sara, ali] = await signUps('Sara Ahmed', 'Ali Hassan');
    await share(ali);
    expect(await nearby(sara)).toHaveLength(1);
    api.clock.advance(MINUTE);
    expect(await nearby(sara)).toHaveLength(1);
    api.clock.advance(61_000);
    expect(await nearby(sara)).toEqual([]);
  });

  it('hides people on either side of a block, suspended and deleted accounts', async () => {
    const [sara, ali, noor, omar] = await signUps('Sara Ahmed', 'Ali Hassan', 'Noor Karim', 'Omar Jaber');
    for (const u of [ali, noor, omar]) await share(u);
    expect(await nearby(sara)).toHaveLength(3);
    await insertBlock(api, sara.id, ali.id); // I blocked Ali
    await insertBlock(api, noor.id, sara.id); // Noor blocked me
    expect(await nearby(sara)).toHaveLength(1);
    // They cannot see me either: I am hidden from Ali (whom I blocked) but not from Omar.
    await share(sara);
    expect(await nearby(ali)).toHaveLength(2); // Noor and Omar, not Sara
    expect(await nearby(omar)).toHaveLength(3); // Ali, Noor and Sara
    await api.db`update app.users set suspended_at = ${api.clock.iso()}::timestamptz where id = ${omar.id}::uuid`;
    expect(await nearby(sara)).toEqual([]);
    await api.db`update app.users set deleted_at = ${api.clock.iso()}::timestamptz where id = ${omar.id}::uuid`;
    expect(await nearby(ali)).toHaveLength(1);
  });

  it('shows "taxi" only for verified drivers who share their area', async () => {
    const [sara, verified, pending, hidden, plain] = await signUps('Sara Ahmed', 'Ali Hassan', 'Noor Karim', 'Omar Jaber', 'Lina Saad');
    await insertDriver(api, verified.id, { verification: 'verified' });
    await insertDriver(api, pending.id, { verification: 'pending' });
    await insertDriver(api, hidden.id, { verification: 'verified' });
    await api.db`update app.users set share_driver_area = false where id = ${hidden.id}::uuid`;
    await share(verified, offset(EXACT, 0.001, 0));
    await share(pending, offset(EXACT, 0.004, 0));
    await share(hidden, offset(EXACT, 0.008, 0));
    await share(plain, offset(EXACT, 0.012, 0));
    const seen = await nearby(sara, EXACT, 3000);
    expect(seen).toHaveLength(4);
    // Nearest first: the verified driver is first and the only taxi.
    expect(seen.map((u) => u.kind)).toEqual(['taxi', 'driver', 'driver', 'driver']);
    // The kind is checked again when read: a revoked verification stops showing as taxi at once.
    await api.db`update app.drivers set verification = 'rejected' where user_id = ${verified.id}::uuid`;
    expect((await nearby(sara, EXACT, 3000)).filter((u) => u.kind === 'taxi')).toEqual([]);
  });

  it('shows anonymous people with a neutral colour and never as taxi', async () => {
    const [sara, ali] = await signUps('Sara Ahmed', 'Ali Hassan');
    await api.db`update app.users set visibility = 'anonymous', avatar_color = '#C8323C' where id = ${ali.id}::uuid`;
    await insertDriver(api, ali.id, { verification: 'verified' });
    await share(ali);
    const [seen] = await nearby(sara);
    expect(seen.kind).toBe('driver');
    expect(seen.avatarColor).not.toBe('#C8323C');
  });

  it('caps the radius at 25 km and validates the input', async () => {
    const [sara, ali, noor] = await signUps('Sara Ahmed', 'Ali Hassan', 'Noor Karim');
    await share(ali, offset(BAGHDAD, 0.27, 0)); // about 30 km north
    expect(await nearby(sara, BAGHDAD, 100_000)).toEqual([]);
    await share(noor, offset(BAGHDAD, 0.18, 0)); // about 20 km north
    expect(await nearby(sara, BAGHDAD, 100_000)).toHaveLength(1);
    await expectServiceError(sara.client.call('presence.listNearby', { latitude: 91, longitude: 0 }, 1000), 'invalid_input');
    await expectServiceError(sara.client.call('presence.listNearby', BAGHDAD, -5), 'invalid_input');
    await expectServiceError(api.client().call('presence.listNearby', BAGHDAD, 1000), 'unauthorized');
  });
});
