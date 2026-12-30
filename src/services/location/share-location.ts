/**
 * Shares my approximate position (`services.presence.updateMyLocation`) while the app has a GPS fix and I am
 * signed in: others see me on the map (snapped to a 300 m cell by the server), and a driver's riders follow
 * the trip in progress. In ghost mode only that last part (the service checks the setting), never a simulated
 * demo drive or a guessed position, and foreground only (the GPS watch stops in the background).
 *
 * At most one position per 5 s while moving (≥ 25 m), and one a minute while standing still, so the server
 * keeps showing me (its presence entries expire after 2 minutes).
 */
import { useEffect } from 'react';

import { services } from '@/services';
import { useLocationStore, type Fix } from '@/stores/location-store';
import { useSessionStore } from '@/stores/session-store';
import { distanceM } from '@/utils/geo';
import { logger } from '@/utils/logger';

import { isServiceError } from '../contracts';

export const SHARE_MOVING_MS = 5000;
export const SHARE_MOVED_M = 25;
export const SHARE_IDLE_MS = 60_000;

export interface ShareState {
  at: number;
  fix: Fix;
}

/** Whether a new fix is worth sending, given the last one sent. */
export function shouldShare(last: ShareState | null, fix: Fix, now: number): boolean {
  if (!last) return true;
  const elapsed = now - last.at;
  if (elapsed >= SHARE_IDLE_MS) return true;
  return elapsed >= SHARE_MOVING_MS && distanceM(last.fix.coords, fix.coords) >= SHARE_MOVED_M;
}

/** Starts sharing; returns the stop function. */
export function startLocationSharing(now: () => number = Date.now): () => void {
  let last: ShareState | null = null;

  const share = (fix: Fix | null) => {
    if (!fix || useSessionStore.getState().status !== 'signedIn') return;
    const at = now();
    if (!shouldShare(last, fix, at)) return;
    last = { at, fix };
    services.presence.updateMyLocation(fix.coords, fix.heading, fix.speedKmh).catch((e: unknown) => {
      if (!isServiceError(e) || (e.code !== 'network' && e.code !== 'unauthorized')) logger.warn('could not share my position', e);
    });
  };

  const stopGps = useLocationStore.subscribe((state, previous) => {
    if (state.gps !== previous.gps) share(state.gps);
  });
  const stopSession = useSessionStore.subscribe((state, previous) => {
    if (state.status === previous.status && state.userId === previous.userId) return;
    last = null;
    share(useLocationStore.getState().gps);
  });
  share(useLocationStore.getState().gps);

  return () => {
    stopGps();
    stopSession();
  };
}

/** Mounted once, next to the realtime sync. */
export function useLocationSharing(): void {
  useEffect(() => startLocationSharing(), []);
}
