/**
 * Named places of the demo world: the seeded areas plus every known Iraqi neighbourhood and road.
 * Used to label approximate locations ("Karrada") and to name the road a report is on.
 */
import { distanceM, nearestOnLine } from '@/utils/geo';

import type { LatLng } from '../types';
import { CITIES } from './areas';
import type { LocalString, SeedArea, SeedRoad } from './db';
import type { MockContext } from './context';

const KNOWN_AREAS: readonly SeedArea[] = CITIES.flatMap((city) =>
  city.areas.map((a) => ({ key: `${city.key}:${a.key}`, name: { l: a.name }, location: a.location })),
);

const KNOWN_ROADS: readonly SeedRoad[] = CITIES.flatMap((city) =>
  (city.roads ?? []).map((r) => ({ key: `${city.key}:${r.key}`, name: { l: r.name }, line: r.line })),
);

/** Within this distance a real neighbourhood beats the generic seeded labels. */
const KNOWN_AREA_RADIUS_M = 6000;

/** The real neighbourhood nearest to `p`, when one is within a few kilometres. */
export function knownAreaNameAt(p: LatLng): LocalString | undefined {
  let best: SeedArea | undefined;
  let bestD = Infinity;
  for (const a of KNOWN_AREAS) {
    const d = distanceM(p, a.location);
    if (d < bestD) {
      best = a;
      bestD = d;
    }
  }
  return best && bestD <= KNOWN_AREA_RADIUS_M ? best.name : undefined;
}

/** Name of the neighbourhood around `p`, never more precise than an area. */
export function areaNameAt(ctx: MockContext, p: LatLng): LocalString {
  const known = knownAreaNameAt(p);
  if (known) return known;
  let best: SeedArea | undefined;
  let bestD = Infinity;
  for (const a of ctx.db.seed?.areas ?? []) {
    const d = distanceM(p, a.location);
    if (d < bestD || !best) {
      best = a;
      bestD = d;
    }
  }
  return best?.name ?? { k: 'demo.area.center' };
}

/** Name of the road within `maxM` of `p`, if we know one. */
export function roadNameAt(ctx: MockContext, p: LatLng, maxM = 150): LocalString | undefined {
  let best: SeedRoad | undefined;
  let bestD = maxM;
  for (const road of [...KNOWN_ROADS, ...(ctx.db.seed?.roads ?? [])]) {
    if (road.line.length < 2) continue;
    const d = nearestOnLine(road.line, p).offsetM;
    if (d <= bestD) {
      best = road;
      bestD = d;
    }
  }
  return best?.name;
}
