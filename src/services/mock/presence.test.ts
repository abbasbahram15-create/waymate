import { PRIVACY_GRID_M } from '@/config/app';
import { distanceM } from '@/utils/geo';
import { snapToGrid } from '@/utils/privacy';

import type { LatLng, NearbyUser, ServiceEvent } from '../types';
import { PRESENCE_COUNT, PRESENCE_DRIFT_MS } from './presence';
import { BAGHDAD, ERBIL, expectServiceError, signedInBackend, testBackend, THURSDAY_NOON } from './test-helpers';

const GRID = PRIVACY_GRID_M.nearbyUser;

function presenceEvents(events: ServiceEvent[]): NearbyUser[][] {
  return events.flatMap((e) => (e.type === 'presence.updated' ? [e.users] : []));
}

describe('demo presence (nearby users)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows 25 people around the map, snapped to the 300 m grid, with rounded headings and no real ids', async () => {
    const backend = testBackend();
    const users = await backend.services.presence.listNearby(BAGHDAD, 5000);
    expect(users).toHaveLength(PRESENCE_COUNT);
    expect(new Set(users.map((u) => u.id)).size).toBe(PRESENCE_COUNT);
    const realIds = Object.keys(backend.ctx.db.users);
    for (const u of users) {
      expect(Object.keys(u).sort()).toEqual(['avatarColor', 'heading', 'id', 'kind', 'lastSeenAt', 'location']);
      expect(u.location).toEqual(snapToGrid(u.location, GRID));
      const heading = u.heading ?? -1;
      expect(heading % 15).toBe(0);
      expect(heading).toBeGreaterThanOrEqual(0);
      expect(heading).toBeLessThan(360);
      expect(['driver', 'taxi']).toContain(u.kind);
      expect(realIds).not.toContain(u.id);
      expect(distanceM(BAGHDAD, u.location)).toBeLessThan(3000);
    }
    const near = await backend.services.presence.listNearby(BAGHDAD, 800);
    expect(near.length).toBeLessThan(PRESENCE_COUNT);
    for (const u of near) expect(distanceM(BAGHDAD, u.location)).toBeLessThanOrEqual(800);
    await expectServiceError(backend.services.presence.listNearby({ latitude: 91, longitude: 0 }, 1000), 'invalid_input');
  });

  it('moves the crowd when the map moves to another city', async () => {
    const backend = testBackend();
    await backend.services.presence.listNearby(BAGHDAD, 5000);
    const erbil = await backend.services.presence.listNearby(ERBIL, 5000);
    expect(erbil).toHaveLength(PRESENCE_COUNT);
    for (const u of erbil) expect(distanceM(ERBIL, u.location)).toBeLessThan(3000);
  });

  it('drifts every 3 s while someone listens, rotates ids within 15 minutes and stops when nobody listens', async () => {
    const backend = testBackend({ ambient: true });
    await backend.services.demo?.ensureSeeded?.(BAGHDAD);
    const events: ServiceEvent[] = [];
    const stop = backend.services.realtime.subscribe((e) => events.push(e));

    jest.advanceTimersByTime(PRESENCE_DRIFT_MS - 1);
    expect(presenceEvents(events)).toHaveLength(0);
    jest.advanceTimersByTime(1);
    jest.advanceTimersByTime(PRESENCE_DRIFT_MS * 9);
    const ticks = presenceEvents(events);
    expect(ticks).toHaveLength(10);
    const [first, last] = [ticks[0], ticks[9]];
    expect(first).toHaveLength(PRESENCE_COUNT);
    // Same people (ids last at least 10 minutes), most of them in another place after 30 s.
    expect(last.map((u) => u.id)).toEqual(first.map((u) => u.id));
    const moved = first.filter((u, i) => distanceM(u.location, last[i].location) > 0).length;
    expect(moved).toBeGreaterThan(PRESENCE_COUNT / 2);
    for (const tick of ticks) for (const u of tick) expect(u.location).toEqual(snapToGrid(u.location, GRID));

    jest.advanceTimersByTime(15 * 60_000);
    const later = presenceEvents(events).at(-1) ?? [];
    const firstIds = new Set(first.map((u) => u.id));
    expect(later.filter((u) => firstIds.has(u.id))).toEqual([]);

    stop();
    const count = presenceEvents(events).length;
    jest.advanceTimersByTime(PRESENCE_DRIFT_MS * 10);
    expect(presenceEvents(events)).toHaveLength(count);
    backend.dispose();
  });

  it('keeps only a grid cell of my position, and nothing at all in ghost mode', async () => {
    let ghost = false;
    const { backend } = await signedInBackend(BAGHDAD, { isGhost: () => ghost });
    const exact: LatLng = { latitude: 33.31234, longitude: 44.42345 };
    await backend.services.presence.updateMyLocation(exact, 93, 40);
    expect(backend.presence.myLastShared?.location).toEqual(snapToGrid(exact, GRID));
    expect(backend.presence.myLastShared?.location).not.toEqual(exact);
    // I am never one of the "nearby users".
    const others = await backend.services.presence.listNearby(exact, 5000);
    expect(others).toHaveLength(PRESENCE_COUNT);
    expect(JSON.stringify(others)).not.toContain(backend.ctx.userId ?? 'demo-me');

    ghost = true;
    await backend.services.presence.updateMyLocation(exact, 93, 40);
    expect(backend.presence.myLastShared).toBeNull();
    await backend.services.presence.updateMyLocation({ latitude: 33.4, longitude: 44.5 });
    expect(backend.presence.myLastShared).toBeNull();

    ghost = false;
    await expectServiceError(backend.services.presence.updateMyLocation({ latitude: 33.3, longitude: 200 }), 'invalid_input');
    await backend.services.auth.signOut();
    await expectServiceError(backend.services.presence.updateMyLocation(exact), 'unauthorized');
  });
});
