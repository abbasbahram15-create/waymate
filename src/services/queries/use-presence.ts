import { useQuery } from '@tanstack/react-query';

import { AREA_REFRESH_MS } from '@/config/app';
import { services } from '@/services';

import type { LatLng } from '../types';
import { cellCenter, qk } from './query-keys';

/**
 * Other app users around `center` (approximate positions; null = disabled). Realtime-sync refreshes it with
 * the demo backend; the live backend has no presence events, so it is fetched again every 20 s.
 */
export function useNearbyUsers(center: LatLng | null, radiusM = 3000) {
  const at = center ? cellCenter(center) : null;
  return useQuery({
    queryKey: at ? qk.nearbyUsers(at, radiusM) : [...qk.presence(), 'near', 'off'],
    queryFn: () => services.presence.listNearby(at as LatLng, radiusM),
    enabled: !!at,
    refetchInterval: AREA_REFRESH_MS.presence,
  });
}
