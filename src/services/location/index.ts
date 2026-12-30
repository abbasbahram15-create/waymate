/**
 * Device location (F2). Screens call `useLocationTracking({ mode })` where they need the live position
 * and read it with `useCurrentPosition()`: simulated (demo drive) > GPS > last known > Baghdad.
 * Permission is asked just in time with `requestLocationPermission()`.
 */
export { useEffectiveFix as useCurrentPosition, DEFAULT_FIX, selectEffectiveFix } from '@/stores/location-store';
export type { Fix, FixSource, LocationPermission } from '@/stores/location-store';

export {
  locationPermissionDetails,
  refreshLocationPermission,
  requestLocationPermission,
  WEB_PROMPT_TIMEOUT_MS,
  type LocationPermissionDetails,
} from './permissions';
export {
  currentTrackingMode,
  toFixInput,
  useLocationTracking,
  WATCH_OPTIONS,
  type LocationTrackingOptions,
  type TrackingMode,
} from './use-location-tracking';
