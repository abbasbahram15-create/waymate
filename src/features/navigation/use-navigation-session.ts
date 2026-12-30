import { useEffect, useState, useSyncExternalStore } from 'react';

import { services } from '@/services';
import type { LatLng, Route } from '@/services/types';
import { selectEffectiveFix, useLocationStore } from '@/stores/location-store';

import { NavigationSession, type SessionSnapshot } from './engine/session';

export interface UseNavigationSessionOptions {
  destination: LatLng;
  /** Stops still to make, in order (a driver's pickups). */
  waypoints?: readonly LatLng[];
}

/** Follows the car along `initialRoute`: progress, rerouting and arrival (see engine/session.ts). */
export function useNavigationSession(initialRoute: Route, { destination, waypoints }: UseNavigationSessionOptions): SessionSnapshot {
  const [session] = useState(
    () =>
      new NavigationSession(initialRoute, {
        getFix: () => selectEffectiveFix(useLocationStore.getState()),
        subscribe: (listener) => {
          let last = selectEffectiveFix(useLocationStore.getState());
          return useLocationStore.subscribe((state) => {
            const fix = selectEffectiveFix(state);
            if (fix === last) return;
            last = fix;
            listener(fix);
          });
        },
        fetchRoute: async (request) => (await services.routing.route(request))[0] ?? null,
        now: () => Date.now(),
        destination,
        waypoints,
      }),
  );
  useEffect(() => {
    session.start();
    return () => session.stop();
  }, [session]);
  return useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
}
