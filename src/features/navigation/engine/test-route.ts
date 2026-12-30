/** Test fixture: a 2 km route east along latitude 33.3 with a left turn at 1 km and an arrive step. */
import type { LatLng, Route, RouteStep } from '@/services/types';
import { destinationPoint } from '@/utils/geo';

export const FIXTURE_START: LatLng = { latitude: 33.3, longitude: 44.4 };

/** A point `m` metres along the fixture route (due east). */
export const onRoute = (m: number): LatLng => destinationPoint(FIXTURE_START, m, 90);
/** A point `m` metres along the route and `offsetM` metres north of it. */
export const besideRoute = (m: number, offsetM: number): LatLng => destinationPoint(onRoute(m), offsetM, 0);

function step(id: string, type: RouteStep['maneuver']['type'], modifier: RouteStep['maneuver']['modifier'], at: number, len: number, name: string): RouteStep {
  const geometry: LatLng[] = [onRoute(at), onRoute(at + len)];
  return {
    id,
    maneuver: { type, ...(modifier ? { modifier } : {}), location: onRoute(at), bearingBefore: 90, bearingAfter: 90 },
    name,
    distanceM: len,
    durationS: len / 10,
    geometry,
  };
}

export function fixtureRoute(): Route {
  const geometry: LatLng[] = [];
  for (let m = 0; m <= 2000; m += 100) geometry.push(onRoute(m));
  return {
    id: 'fixture',
    geometry,
    distanceM: 2000,
    durationS: 200,
    summary: 'Test St',
    source: 'mock',
    steps: [
      step('s0', 'depart', undefined, 0, 1000, 'Test St'),
      step('s1', 'turn', 'left', 1000, 1000, 'Palestine St'),
      step('s2', 'arrive', undefined, 2000, 0, 'Palestine St'),
    ],
  };
}
