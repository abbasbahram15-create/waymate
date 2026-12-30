/** Demo drive: moves the position along the route once a second, and hands control back on exit. */
import { useEffect } from 'react';

import type { Route } from '@/services/types';
import { useLocationStore } from '@/stores/location-store';

import { createRouteSimulator } from './engine/simulator';

export const DEMO_SPEED_KMH = 120;
const TICK_MS = 1000;

export function useDemoDrive(route: Route | null, enabled: boolean): void {
  useEffect(() => {
    if (!enabled || !route) return;
    const { setSimulated } = useLocationStore.getState();
    const sim = createRouteSimulator(route, { speedKmh: DEMO_SPEED_KMH, tickMs: TICK_MS });
    const tick = () => {
      const fix = sim.next();
      if (!fix) {
        clearInterval(timer);
        return;
      }
      setSimulated(fix);
    };
    const timer = setInterval(tick, TICK_MS);
    tick();
    return () => {
      clearInterval(timer);
      setSimulated(null);
    };
  }, [route, enabled]);
}
