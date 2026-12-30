import { besideRoute, fixtureRoute, onRoute } from './test-route';
import { computeProgress } from './progress';
import { nearestOnLine, distanceM } from '@/utils/geo';

const route = fixtureRoute();
const fixAt = (coords: { latitude: number; longitude: number }) => ({ coords });

describe('computeProgress', () => {
  it('on the route at 300 m', () => {
    const p = computeProgress(route, fixAt(onRoute(300)), undefined, 0);
    expect(p.stepIndex).toBe(0);
    expect(p.distanceToManeuverM).toBeCloseTo(700, -1);
    expect(Math.abs(p.distanceToManeuverM - 700)).toBeLessThan(10);
    expect(Math.abs(p.distanceRemainingM - 1700)).toBeLessThan(10);
    expect(p.offRoute).toBe(false);
    expect(p.arrived).toBe(false);
  });

  it('20 m north is still on the route', () => {
    const p = computeProgress(route, fixAt(besideRoute(300, 20)), undefined, 0);
    expect(p.offRoute).toBe(false);
    expect(p.offRouteSince).toBeUndefined();
  });

  it('50 m north is off route only after more than 5 s', () => {
    const fix = fixAt(besideRoute(300, 50));
    const a = computeProgress(route, fix, undefined, 0);
    const b = computeProgress(route, fix, a, 3000);
    const c = computeProgress(route, fix, b, 6000);
    expect([a.offRoute, b.offRoute, c.offRoute]).toEqual([false, false, true]);
    expect(c.offRouteSince).toBe(0);
  });

  it('coming back to the route clears the timer', () => {
    const a = computeProgress(route, fixAt(besideRoute(300, 50)), undefined, 0);
    const b = computeProgress(route, fixAt(besideRoute(320, 10)), a, 4000);
    expect(b.offRouteSince).toBeUndefined();
    const c = computeProgress(route, fixAt(besideRoute(340, 50)), b, 9000);
    expect(c.offRoute).toBe(false);
  });

  it('after the turn point the step advances', () => {
    const p = computeProgress(route, fixAt(onRoute(1100)), undefined, 0);
    expect(p.stepIndex).toBe(1);
    expect(Math.abs(p.distanceToManeuverM - 900)).toBeLessThan(10);
  });

  it('20 m before the end the drive has arrived', () => {
    const p = computeProgress(route, fixAt(onRoute(1980)), undefined, 0);
    expect(p.arrived).toBe(true);
    expect(p.stepIndex).toBe(1);
  });

  it('snaps to the line within 1 m', () => {
    const p = computeProgress(route, fixAt(besideRoute(700, 20)), undefined, 0);
    expect(nearestOnLine(route.geometry, p.snapped).offsetM).toBeLessThan(1);
    expect(distanceM(p.snapped, onRoute(700))).toBeLessThan(2);
  });

  it('time left shrinks with the distance', () => {
    const p = computeProgress(route, fixAt(onRoute(1000)), undefined, 0);
    expect(Math.abs(p.durationRemainingS - 100)).toBeLessThan(2);
  });
});
