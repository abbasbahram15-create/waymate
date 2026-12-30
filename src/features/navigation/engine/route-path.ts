/**
 * A route's geometry with cumulative distances, cached per route object. Pure helpers shared by the
 * progress, alerts and simulator code.
 */
import type { LatLng, Route } from '@/services/types';
import { distanceM, nearestOnLine, type NearestOnLine } from '@/utils/geo';

export interface RoutePath {
  coords: readonly LatLng[];
  /** `cum[i]` = metres from the start to `coords[i]`. */
  cum: readonly number[];
  totalM: number;
}

const cache = new WeakMap<Route, RoutePath>();

export function buildPath(coords: readonly LatLng[]): RoutePath {
  const cum: number[] = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + distanceM(coords[i - 1], coords[i]));
  return { coords, cum, totalM: cum[cum.length - 1] ?? 0 };
}

export function pathOf(route: Route): RoutePath {
  let path = cache.get(route);
  if (!path) {
    path = buildPath(route.geometry);
    cache.set(route, path);
  }
  return path;
}

/** Where a point falls on the route: the closest point, its distance along, and how far off it is. */
export function projectOnRoute(route: Route, point: LatLng, hintSegment?: number): NearestOnLine {
  const path = pathOf(route);
  if (path.coords.length < 2) return nearestOnLine(path.coords, point);
  if (hintSegment !== undefined) {
    // Stay near where we were: a route that doubles back must not pull us to the other pass.
    const from = Math.max(0, Math.min(hintSegment - 3, path.coords.length - 2));
    const near = nearestOnLine(path.coords.slice(from), point);
    if (near.offsetM <= 60) {
      return { ...near, alongM: near.alongM + path.cum[from], segmentIndex: near.segmentIndex + from };
    }
  }
  return nearestOnLine(path.coords, point);
}

/** Metres from the route start to the start of each step (the step's maneuver point). */
export function stepStarts(route: Route): number[] {
  const path = pathOf(route);
  const sum = route.steps.reduce((acc, s) => acc + s.distanceM, 0);
  // Step lengths come from the router and the geometry from the same data, but they can differ a little.
  const scale = sum > 0 ? path.totalM / sum : 1;
  const starts: number[] = [];
  let walked = 0;
  for (const step of route.steps) {
    starts.push(walked * scale);
    walked += step.distanceM;
  }
  return starts;
}
