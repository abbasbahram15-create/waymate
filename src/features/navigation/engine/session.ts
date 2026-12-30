/**
 * The state of one drive, outside React: where the car is on the route, reroutes when it leaves it
 * and remembers the arrival. React reads it with `useSyncExternalStore` (see `use-navigation-session.ts`).
 */
import type { LatLng, Route, RouteRequest } from '@/services/types';
import type { Fix } from '@/stores/location-store';

import { computeProgress, type NavProgress } from './progress';
import { projectOnRoute } from './route-path';

export interface SessionSnapshot {
  route: Route;
  progress: NavProgress;
  rerouting: boolean;
  /** Set once, when the car arrives (ms since epoch). */
  arrivedAt: number | null;
}

export interface SessionDeps {
  getFix(): Fix;
  /** Calls back on every new position; returns the unsubscribe function. */
  subscribe(listener: (fix: Fix) => void): () => void;
  /** The best new route, or null when none could be found (offline and no estimate, no road). */
  fetchRoute(request: RouteRequest): Promise<Route | null>;
  now(): number;
  destination: LatLng;
  /** Stops the driver still has to make, in order. */
  waypoints?: readonly LatLng[];
}

/** Wait this long before asking for another route after a failed or finished reroute. */
export const REROUTE_COOLDOWN_MS = 8000;
/** A stop this close behind the car counts as passed. */
export const PASSED_WAYPOINT_M = 30;

export class NavigationSession {
  private snapshot: SessionSnapshot;
  private readonly listeners = new Set<() => void>();
  private unsubscribe: (() => void) | null = null;
  private lastRerouteAt = Number.NEGATIVE_INFINITY;
  private stopped = false;

  constructor(
    route: Route,
    private readonly deps: SessionDeps,
  ) {
    this.snapshot = { route, progress: computeProgress(route, deps.getFix(), undefined, deps.now()), rerouting: false, arrivedAt: null };
  }

  getSnapshot = (): SessionSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  start(): void {
    this.stopped = false;
    this.unsubscribe = this.deps.subscribe((fix) => this.onFix(fix));
    this.onFix(this.deps.getFix());
  }

  stop(): void {
    this.stopped = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private set(next: Partial<SessionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...next };
    for (const listener of this.listeners) listener();
  }

  private onFix(fix: Fix): void {
    const { route, progress: prev } = this.snapshot;
    const now = this.deps.now();
    const progress = computeProgress(route, fix, prev, now);
    const arrivedAt = this.snapshot.arrivedAt ?? (progress.arrived ? now : null);
    this.set({ progress, arrivedAt });
    if (progress.offRoute && !this.snapshot.rerouting && arrivedAt === null) this.reroute(fix, progress, now);
  }

  private reroute(fix: Fix, progress: NavProgress, now: number): void {
    if (now - this.lastRerouteAt < REROUTE_COOLDOWN_MS) return;
    this.lastRerouteAt = now;
    const { route } = this.snapshot;
    const remaining = (this.deps.waypoints ?? []).filter((w) => projectOnRoute(route, w).alongM > progress.alongM + PASSED_WAYPOINT_M);
    const request: RouteRequest = {
      origin: fix.coords,
      destination: this.deps.destination,
      ...(remaining.length ? { waypoints: remaining } : {}),
      ...(fix.heading !== undefined ? { heading: fix.heading } : {}),
    };
    this.set({ rerouting: true });
    this.deps
      .fetchRoute(request)
      .catch(() => null)
      .then((next) => {
        if (this.stopped) return;
        if (!next) {
          this.set({ rerouting: false });
          return;
        }
        // A fresh route starts at the car: forget the old progress.
        this.set({ route: next, progress: computeProgress(next, this.deps.getFix(), undefined, this.deps.now()), rerouting: false });
      });
  }
}
