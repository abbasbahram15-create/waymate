/**
 * Location permission, "while using the app" only (SPEC §8.7). Screens ask just in time (onboarding's
 * "Allow location", a "Locate me" button) with `requestLocationPermission`; tracking never asks.
 *
 * The answer is mirrored in `useLocationStore().permission`. Nothing here throws, and nothing waits
 * forever: on web a browser prompt nobody answers gives up after WEB_PROMPT_TIMEOUT_MS.
 */
import * as Location from 'expo-location';
import { Platform } from 'react-native';

import { useLocationStore, type LocationPermission } from '@/stores/location-store';
import { logger } from '@/utils/logger';

/** Web only: how long "Allow location" waits for an answer to the browser's prompt. */
export const WEB_PROMPT_TIMEOUT_MS = 30_000;

export interface LocationPermissionDetails {
  permission: LocationPermission;
  /** False when only the system settings can change the answer (show "Open settings" instead of asking). */
  canAskAgain: boolean;
}

function toPermission(r: Location.LocationPermissionResponse): LocationPermission {
  // expo-location on web reports an allowed prompt whose first position failed as status granted, granted false.
  if (r.granted || r.status === Location.PermissionStatus.GRANTED) return 'granted';
  return r.status === Location.PermissionStatus.DENIED ? 'denied' : 'undetermined';
}

/** Resolves `fallback` if `promise` takes longer than `ms` (web prompts can stay unanswered). */
function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** The current answer without asking, or null when it cannot be read (old browsers without the Permissions API). */
export async function locationPermissionDetails(): Promise<LocationPermissionDetails | null> {
  try {
    const r = await Location.getForegroundPermissionsAsync();
    return { permission: toPermission(r), canAskAgain: r.canAskAgain };
  } catch (e) {
    logger.debug('location: permission state unavailable', e);
    return null;
  }
}

let refreshing: Promise<LocationPermission> | null = null;

/**
 * Reads the answer again (start-up, back from the system settings) and stores it, without asking.
 * When it cannot be read, the stored answer is kept.
 */
export function refreshLocationPermission(): Promise<LocationPermission> {
  refreshing ??= locationPermissionDetails()
    .then((details) => {
      if (details) useLocationStore.getState().setPermission(details.permission);
      return useLocationStore.getState().permission;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** Web without the Permissions API: asking for one position is what shows the browser's prompt. */
async function askByLocating(): Promise<LocationPermission> {
  try {
    const located = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).then(() => true),
      WEB_PROMPT_TIMEOUT_MS,
      false,
    );
    return located ? 'granted' : 'undetermined';
  } catch (e) {
    // GeolocationPositionError: 1 = PERMISSION_DENIED; position unavailable or a timeout still means allowed.
    return (e as { code?: unknown } | null)?.code === 1 ? 'denied' : 'granted';
  }
}

async function ask(): Promise<LocationPermission> {
  const details = await locationPermissionDetails();
  if (!details) return Platform.OS === 'web' ? askByLocating() : 'undetermined';
  if (details.permission === 'granted' || !details.canAskAgain) return details.permission;
  const request = Location.requestForegroundPermissionsAsync().then(toPermission);
  return Platform.OS === 'web' ? withTimeout(request, WEB_PROMPT_TIMEOUT_MS, 'undetermined') : request;
}

/**
 * Asks for location while using the app, if not decided yet (shows the system prompt), and stores the
 * answer. Resolves 'granted' or 'denied'; a dismissed or unanswered prompt counts as 'denied' here but
 * stays askable. Never throws.
 */
export async function requestLocationPermission(): Promise<'granted' | 'denied'> {
  let permission: LocationPermission;
  try {
    permission = await ask();
  } catch (e) {
    logger.warn('location: permission request failed', e);
    permission = useLocationStore.getState().permission;
  }
  useLocationStore.getState().setPermission(permission);
  return permission === 'granted' ? 'granted' : 'denied';
}
