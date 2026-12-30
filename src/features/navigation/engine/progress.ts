/**
 * Where the driver is on the route: current step, distance to the next maneuver, distance and time
 * left, off-route detection (> 40 m for more than 5 s) and arrival (< 30 m from the end).
 */
import type { Fix } from '@/stores/location-store';
import type { LatLng, Route } from '@/services/types';
import { distanceM } from '@/utils/geo';

import { pathOf, projectOnRoute, stepStarts } from './route-path';

export interface NavProgress {
  /** The step being driven; the next maneuver is `route.steps[stepIndex + 1]`. */
  stepIndex: number;
  /** The fix snapped onto the route line. */
  snapped: LatLng;
  alongM: number;
  distanceToManeuverM: number;
  distanceRemainingM: number;
  durationRemainingS: number;
  offRoute: boolean;
  /** When the fix first went further than `OFF_ROUTE_DISTANCE_M` from the route (ms). */
  offRouteSince?: number;
  arrived: boolean;
  /** Segment of `route.geometry` that holds `snapped` (the line left to draw starts after it). */
  segmentIndex: number;
}

export const OFF_ROUTE_DISTANCE_M = 40;
export const OFF_ROUTE_AFTER_MS = 5000;
export const ARRIVAL_DISTANCE_M = 30;

export function computeProgress(route: Route, fix: Pick<Fix, 'coords'>, prev?: NavProgress, now: number = Date.now()): NavProgress {
  const path = pathOf(route);
  const hit = projectOnRoute(route, fix.coords, prev?.segmentIndex);
  const starts = stepStarts(route);

  let stepIndex = 0;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i] <= hit.alongM) stepIndex = i;
  }
  const next = starts[stepIndex + 1];
  const distanceToManeuverM = next === undefined ? 0 : Math.max(0, next - hit.alongM);

  const distanceRemainingM = Math.max(0, path.totalM - hit.alongM);
  const share = path.totalM > 0 ? distanceRemainingM / path.totalM : 0;

  const far = hit.offsetM > OFF_ROUTE_DISTANCE_M;
  const offRouteSince = far ? (prev?.offRouteSince ?? now) : undefined;
  const offRoute = offRouteSince !== undefined && now - offRouteSince > OFF_ROUTE_AFTER_MS;

  const end = path.coords[path.coords.length - 1];
  const arrived = !!end && !far && distanceM(fix.coords, end) < ARRIVAL_DISTANCE_M;

  return {
    stepIndex,
    snapped: hit.point,
    alongM: hit.alongM,
    distanceToManeuverM,
    distanceRemainingM,
    durationRemainingS: route.durationS * share,
    offRoute,
    ...(offRouteSince !== undefined ? { offRouteSince } : {}),
    arrived,
    segmentIndex: hit.segmentIndex,
  };
}
