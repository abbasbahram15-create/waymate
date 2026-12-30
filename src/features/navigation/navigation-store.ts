/**
 * What the Drive tab, the route preview and /navigate share while a destination is chosen. Not persisted.
 * `/navigate` without params uses the selected route stored here.
 */
import { create } from 'zustand';

import type { LatLng, Place, Route } from '@/services/types';
import { selectEffectiveFix, useLocationStore } from '@/stores/location-store';

export interface NavigationState {
  destination: Place | null;
  /** Where the preview routes start (the position when the destination was chosen). */
  origin: LatLng | null;
  routes: Route[];
  selectedRouteId: string | null;
  /** The Demo drive button: /navigate feeds simulated positions along the route. */
  demo: boolean;
  setDestination(place: Place | null, origin?: LatLng | null): void;
  setRoutes(routes: Route[]): void;
  selectRoute(id: string): void;
  setDemo(demo: boolean): void;
  clear(): void;
}

const EMPTY: Pick<NavigationState, 'destination' | 'origin' | 'routes' | 'selectedRouteId' | 'demo'> = {
  destination: null,
  origin: null,
  routes: [],
  selectedRouteId: null,
  demo: false,
};

export const useNavigationStore = create<NavigationState>()((set, get) => ({
  ...EMPTY,
  setDestination: (destination, origin = null) =>
    // A new destination invalidates the routes of the old one.
    set({ destination, origin: destination ? (origin ?? selectEffectiveFix(useLocationStore.getState()).coords) : null, routes: [], selectedRouteId: null, demo: false }),
  setRoutes: (routes) => {
    const keep = routes.some((r) => r.id === get().selectedRouteId);
    set({ routes, selectedRouteId: keep ? get().selectedRouteId : (routes[0]?.id ?? null) });
  },
  selectRoute: (id) => {
    if (get().routes.some((r) => r.id === id)) set({ selectedRouteId: id });
  },
  setDemo: (demo) => set({ demo }),
  clear: () => set({ ...EMPTY }),
}));

export function selectSelectedRoute(s: NavigationState): Route | null {
  return s.routes.find((r) => r.id === s.selectedRouteId) ?? s.routes[0] ?? null;
}
