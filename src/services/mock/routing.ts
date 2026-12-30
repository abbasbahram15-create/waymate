/**
 * Offline routing for the mock backend, tests and simulated drives: straight lines between the points
 * (`source: 'mock'`), at city speed. The real OSRM client lives in `src/services/osm/osrm-routing.ts`.
 * The simulation's drives use `MockOptions.routing` when given, else this.
 */
import { bearingDeg, densifyLine, destinationPoint, distanceM, interpolate, lineLengthM } from '@/utils/geo';
import { newId } from '@/utils/id';
import { parseInput, schemas } from '@/utils/validation';

import type { RoutingService } from '../contracts';
import type { LatLng, Route, RouteStep } from '../types';
import type { MockContext } from './context';

/** Average city speed for the estimate, km/h. */
const MOCK_SPEED_KMH = 32;
/** Alternatives bend away from the straight line by this share of its length. */
const ALTERNATIVE_BENDS = [0.12, -0.12] as const;

const toBearing = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;
const durationOf = (m: number) => Math.round(m / ((MOCK_SPEED_KMH * 1000) / 3600));

function bendLeg(a: LatLng, b: LatLng, share: number): LatLng[] {
  const length = distanceM(a, b);
  if (share === 0 || length < 300) return [a, b];
  const mid = interpolate(a, b, 0.5);
  const side = share > 0 ? 90 : -90;
  return [a, destinationPoint(mid, Math.abs(share) * length, bearingDeg(a, b) + side), b];
}

function buildRoute(points: LatLng[], share: number): Route {
  const steps: RouteStep[] = [];
  const geometry: LatLng[] = [];
  let distance = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const leg = densifyLine(bendLeg(points[i], points[i + 1], share), 250);
    const legLength = lineLengthM(leg);
    const startBearing = toBearing(bearingDeg(leg[0], leg[1] ?? leg[0]));
    const endBearing = toBearing(bearingDeg(leg[Math.max(0, leg.length - 2)], leg[leg.length - 1]));
    steps.push({
      id: newId('st'),
      maneuver: { type: 'depart', location: leg[0], bearingBefore: 0, bearingAfter: startBearing },
      name: '',
      distanceM: Math.round(legLength),
      durationS: durationOf(legLength),
      geometry: leg,
    });
    const end = leg[leg.length - 1];
    steps.push({
      id: newId('st'),
      maneuver: { type: 'arrive', location: end, bearingBefore: endBearing, bearingAfter: 0 },
      name: '',
      distanceM: 0,
      durationS: 0,
      geometry: [end, end],
    });
    geometry.push(...(i === 0 ? leg : leg.slice(1)));
    distance += legLength;
  }
  return {
    id: newId('rt'),
    geometry,
    distanceM: Math.round(distance),
    durationS: durationOf(distance),
    steps,
    summary: '',
    source: 'mock',
  };
}

export function createMockRouting(ctx: MockContext): RoutingService {
  return {
    route: (request) =>
      ctx.call('routing.route', () => {
        const r = parseInput(schemas.routeRequest, request);
        const points = [r.origin, ...(r.waypoints ?? []), r.destination];
        const routes = [buildRoute(points, 0)];
        if (r.alternatives && distanceM(r.origin, r.destination) > 1000) {
          for (const share of ALTERNATIVE_BENDS) routes.push(buildRoute(points, share));
        }
        return routes;
      }),
  };
}

/** Geometry for a simulated drive (no latency, never fails). */
export async function driveGeometry(ctx: MockContext, from: LatLng, to: LatLng): Promise<LatLng[]> {
  if (ctx.routing) {
    try {
      const [best] = await ctx.routing.route({ origin: from, destination: to });
      if (best && best.geometry.length >= 2) return best.geometry;
    } catch {
      // Fall through to a straight line.
    }
  }
  return densifyLine(bendLeg(from, to, 0.06), 60);
}
