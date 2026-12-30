import { useQuery } from '@tanstack/react-query';

import { services } from '@/services';

import type { LatLng, RouteRequest } from '../types';
import { qk } from './query-keys';

const point = (p: LatLng): LatLng => ({ latitude: Number(p.latitude.toFixed(5)), longitude: Number(p.longitude.toFixed(5)) });

/** Rounds what the route depends on (~1 m, 10° heading), so the request is exactly what the key says. */
export function normalizeRouteRequest(r: RouteRequest): RouteRequest {
  return {
    origin: point(r.origin),
    destination: point(r.destination),
    ...(r.waypoints?.length ? { waypoints: r.waypoints.map(point) } : {}),
    ...(r.alternatives ? { alternatives: true } : {}),
    ...(typeof r.heading === 'number' ? { heading: (Math.round(r.heading / 10) * 10) % 360 } : {}),
  };
}

/**
 * Driving routes, best first (`null` = disabled). OSRM when reachable, otherwise a straight-line estimate
 * (`route.source === 'fallback'`). `not_found` means no road connects the points.
 */
export function useRoutes(request: RouteRequest | null) {
  const r = request ? normalizeRouteRequest(request) : null;
  return useQuery({
    queryKey: r ? qk.routes(r) : ['routes', 'off'],
    queryFn: () => services.routing.route(r as RouteRequest),
    enabled: !!r,
    staleTime: 5 * 60_000,
  });
}
