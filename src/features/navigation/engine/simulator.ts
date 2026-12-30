/** Demo drive: feeds positions along a route at a constant speed. */
import type { Route } from '@/services/types';
import type { FixInput } from '@/stores/location-store';
import { bearingDeg, interpolate } from '@/utils/geo';

import { pathOf } from './route-path';

export interface SimulatorOptions {
  speedKmh?: number;
  tickMs?: number;
  /** Timestamp of the first tick (default: now). */
  startAt?: number;
}

export interface RouteSimulator {
  /** The next position, or `null` once the destination has been reported. */
  next(): FixInput | null;
}

export function createRouteSimulator(route: Route, opts: SimulatorOptions = {}): RouteSimulator {
  const { speedKmh = 40, tickMs = 1000, startAt = Date.now() } = opts;
  const path = pathOf(route);
  const stepM = ((speedKmh * 1000) / 3600) * (tickMs / 1000);
  let tick = 0;
  let done = false;

  return {
    next() {
      if (done || path.coords.length === 0) return null;
      const along = Math.min(tick * stepM, path.totalM);
      let seg = 0;
      while (seg < path.coords.length - 2 && path.cum[seg + 1] < along) seg++;
      const a = path.coords[seg];
      const b = path.coords[Math.min(seg + 1, path.coords.length - 1)];
      const len = path.cum[seg + 1] - path.cum[seg];
      const coords = path.coords.length === 1 ? a : interpolate(a, b, len > 0 ? Math.min(1, (along - path.cum[seg]) / len) : 0);
      const fix: FixInput = {
        coords,
        heading: a === b ? undefined : bearingDeg(a, b),
        speedKmh,
        accuracyM: 5,
        timestamp: startAt + tick * tickMs,
      };
      tick += 1;
      if (along >= path.totalM) done = true;
      return fix;
    },
  };
}
