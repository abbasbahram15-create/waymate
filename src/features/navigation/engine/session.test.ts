import type { Route, RouteRequest } from '@/services/types';
import type { Fix } from '@/stores/location-store';

import { NavigationSession, REROUTE_COOLDOWN_MS, type SessionDeps } from './session';
import { besideRoute, fixtureRoute, onRoute } from './test-route';

const fixAt = (coords: Fix['coords']): Fix => ({ coords, timestamp: 0, source: 'gps' });

function setup(overrides: Partial<SessionDeps> = {}) {
  let fix = fixAt(onRoute(100));
  let clock = 1_000;
  let listener: ((fix: Fix) => void) | null = null;
  const fetchRoute = jest.fn<Promise<Route | null>, [RouteRequest]>(async () => fixtureRoute());
  const deps: SessionDeps = {
    getFix: () => fix,
    subscribe: (cb) => {
      listener = cb;
      return () => {
        listener = null;
      };
    },
    fetchRoute,
    now: () => clock,
    destination: onRoute(2000),
    ...overrides,
  };
  const session = new NavigationSession(fixtureRoute(), deps);
  session.start();
  return {
    session,
    fetchRoute,
    move(coords: Fix['coords'], atMs: number) {
      fix = fixAt(coords);
      clock = atMs;
      listener?.(fix);
    },
  };
}

describe('NavigationSession', () => {
  it('follows the car along the route', () => {
    const { session, move } = setup();
    move(onRoute(1100), 2000);
    expect(session.getSnapshot().progress.stepIndex).toBe(1);
  });

  it('reroutes once after the car has been off the route for more than 5 s', async () => {
    const { session, move, fetchRoute } = setup();
    move(besideRoute(300, 60), 2000);
    move(besideRoute(310, 60), 5000);
    expect(fetchRoute).not.toHaveBeenCalled();
    move(besideRoute(320, 60), 8000);
    expect(fetchRoute).toHaveBeenCalledTimes(1);
    expect(fetchRoute.mock.calls[0][0].origin.latitude).toBeCloseTo(besideRoute(320, 60).latitude, 6);
    expect(session.getSnapshot().rerouting).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(session.getSnapshot().rerouting).toBe(false);
    move(besideRoute(330, 60), 9000);
    expect(fetchRoute).toHaveBeenCalledTimes(1);
  });

  it('keeps going and tries again after the cooldown when no route comes back', async () => {
    const fetchRoute = jest.fn<Promise<Route | null>, [RouteRequest]>(async () => null);
    const { move } = setup({ fetchRoute });
    move(besideRoute(300, 60), 2000);
    move(besideRoute(300, 60), 8000);
    await Promise.resolve();
    await Promise.resolve();
    move(besideRoute(300, 60), 9000);
    expect(fetchRoute).toHaveBeenCalledTimes(1);
    move(besideRoute(300, 60), 8000 + REROUTE_COOLDOWN_MS + 100);
    expect(fetchRoute).toHaveBeenCalledTimes(2);
  });

  it('replaces the route and resets the progress when a new route arrives', async () => {
    const replacement = { ...fixtureRoute(), id: 'new' };
    const { session, move } = setup({ fetchRoute: async () => replacement });
    move(besideRoute(300, 60), 2000);
    move(besideRoute(300, 60), 8000);
    await Promise.resolve();
    await Promise.resolve();
    expect(session.getSnapshot().route.id).toBe('new');
    expect(session.getSnapshot().progress.offRoute).toBe(false);
  });

  it('latches the arrival and stops asking for routes', () => {
    const { session, move, fetchRoute } = setup();
    move(onRoute(1990), 5000);
    const at = session.getSnapshot().arrivedAt;
    expect(at).toBe(5000);
    move(besideRoute(1990, 80), 20_000);
    expect(session.getSnapshot().arrivedAt).toBe(5000);
    expect(fetchRoute).not.toHaveBeenCalled();
  });

  it('ignores a route that arrives after stop()', async () => {
    const { session, move } = setup({ fetchRoute: async () => ({ ...fixtureRoute(), id: 'late' }) });
    move(besideRoute(300, 60), 2000);
    move(besideRoute(300, 60), 8000);
    session.stop();
    await Promise.resolve();
    await Promise.resolve();
    expect(session.getSnapshot().route.id).toBe('fixture');
  });
});
