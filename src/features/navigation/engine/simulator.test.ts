import { bearingDeg, distanceM } from '@/utils/geo';
import type { FixInput } from '@/stores/location-store';

import { createRouteSimulator } from './simulator';
import { fixtureRoute } from './test-route';

const route = fixtureRoute();

function drain(speedKmh: number): FixInput[] {
  const sim = createRouteSimulator(route, { speedKmh, startAt: 1000 });
  const out: FixInput[] = [];
  for (let fix = sim.next(); fix; fix = sim.next()) out.push(fix);
  return out;
}

describe('createRouteSimulator', () => {
  it('advances 10 m per tick at 36 km/h', () => {
    const fixes = drain(36);
    for (let i = 1; i < fixes.length - 1; i++) {
      expect(Math.abs(distanceM(fixes[i - 1].coords, fixes[i].coords) - 10)).toBeLessThan(0.5);
    }
  });
  it('heads along the segment bearing', () => {
    const fixes = drain(36);
    const expected = bearingDeg(route.geometry[0], route.geometry[1]);
    expect(Math.abs((fixes[3].heading ?? -1) - expected)).toBeLessThan(0.5);
  });
  it('ends exactly at the destination, then returns null', () => {
    const sim = createRouteSimulator(route, { speedKmh: 36 });
    let last: FixInput | null = null;
    for (let fix = sim.next(); fix; fix = sim.next()) last = fix;
    expect(last).not.toBeNull();
    expect(distanceM(last!.coords, route.geometry[route.geometry.length - 1])).toBeLessThan(0.5);
    expect(sim.next()).toBeNull();
  });
  it('stamps ticks tickMs apart', () => {
    const fixes = drain(36);
    expect(fixes[1].timestamp - fixes[0].timestamp).toBe(1000);
    expect(fixes[0].speedKmh).toBe(36);
  });
});
