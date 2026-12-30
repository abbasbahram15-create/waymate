/**
 * Feeds `useLocationStore` with the device position while a screen needs it (map, navigation, rides).
 *
 * - Never asks for permission (screens ask just in time with `requestLocationPermission`). Without it the
 *   effective position stays the last known point or Baghdad, and nothing waits for a fix.
 * - One watch for the whole app, at the most demanding mode any mounted screen asks for: Balanced
 *   normally, BestForNavigation (about 1 fix a second) while navigating.
 * - Foreground only ("while using the app"): the watch stops in the background, and the permission is
 *   read again when the app comes back (the user may have changed it in the system settings).
 */
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { useLocationStore, type FixInput } from '@/stores/location-store';
import { logger } from '@/utils/logger';

import { refreshLocationPermission } from './permissions';

export type TrackingMode = 'normal' | 'navigation';

export interface LocationTrackingOptions {
  /** `navigation` while guiding a drive. Default `normal`. */
  mode?: TrackingMode;
  /** Pause tracking from this screen (e.g. a hidden tab). Default true. */
  enabled?: boolean;
}

export const WATCH_OPTIONS: Record<TrackingMode, Location.LocationOptions> = {
  normal: { accuracy: Location.Accuracy.Balanced, timeInterval: 5000, distanceInterval: 10, mayShowUserSettingsDialog: false },
  navigation: { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
};

/** GPS course is noise when standing still: below this speed (m/s, ~5 km/h) the heading is left out. */
const MIN_HEADING_SPEED_MS = 1.5;
/** A position the device already has puts the map on the user at once, if it is this recent… */
const LAST_KNOWN_MAX_AGE_MS = 10 * 60_000;
/** …and this precise. */
const LAST_KNOWN_MAX_ACCURACY_M = 2000;

const finite = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

/** An expo-location reading as a store fix (null when it carries no usable position). */
export function toFixInput(location: Location.LocationObject): FixInput | null {
  const { latitude, longitude, accuracy, heading, speed } = location.coords;
  if (!finite(latitude) || !finite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const fix: FixInput = { coords: { latitude, longitude }, timestamp: location.timestamp };
  if (finite(speed) && speed >= 0) fix.speedKmh = speed * 3.6;
  if (finite(heading) && heading >= 0 && finite(speed) && speed >= MIN_HEADING_SPEED_MS) fix.heading = heading % 360;
  if (finite(accuracy) && accuracy >= 0) fix.accuracyM = accuracy;
  return fix;
}

function onLocation(location: Location.LocationObject): void {
  const fix = toFixInput(location);
  if (fix) useLocationStore.getState().setGps(fix);
}

/** Starts a position watch; returns its stop function. Failures (location services off) are logged only. */
function startWatch(mode: TrackingMode): () => void {
  let stopped = false;
  let subscription: Location.LocationSubscription | null = null;

  Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS, requiredAccuracy: LAST_KNOWN_MAX_ACCURACY_M })
    .then((last) => {
      if (last && !stopped && !useLocationStore.getState().gps) onLocation(last);
    })
    .catch(() => undefined);

  Location.watchPositionAsync(
    WATCH_OPTIONS[mode],
    (location) => {
      if (!stopped) onLocation(location);
    },
    (reason) => logger.warn('location: watch error', reason),
  )
    .then((sub) => {
      if (stopped) sub.remove();
      else subscription = sub;
    })
    .catch((e: unknown) => logger.warn('location: could not start watching', e));

  return () => {
    stopped = true;
    subscription?.remove();
    subscription = null;
  };
}

// --- one shared watch ----------------------------------------------------------------------------

const wanted = new Map<number, TrackingMode>();
let nextRequestId = 1;
let running: { mode: TrackingMode; stop: () => void } | null = null;

function reconcile(): void {
  const modes = [...wanted.values()];
  const mode: TrackingMode | null = modes.length === 0 ? null : modes.includes('navigation') ? 'navigation' : 'normal';
  if (running?.mode === mode) return;
  running?.stop();
  running = mode ? { mode, stop: startWatch(mode) } : null;
}

/** Keeps the watch running in `mode` until the returned release function is called. */
function requestTracking(mode: TrackingMode): () => void {
  const id = nextRequestId++;
  wanted.set(id, mode);
  reconcile();
  return () => {
    wanted.delete(id);
    reconcile();
  };
}

/** The mode the shared watch runs in now, or null (tests and diagnostics). */
export function currentTrackingMode(): TrackingMode | null {
  return running?.mode ?? null;
}

function useForeground(): boolean {
  const [foreground, setForeground] = useState(() => AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setForeground(state !== 'background'));
    return () => subscription.remove();
  }, []);
  return foreground;
}

/**
 * Tracks the device position while the calling screen is mounted (and the app is in the foreground).
 * Read the result with `useCurrentPosition()` or `useLocationStore(selectEffectiveFix)`.
 */
export function useLocationTracking({ mode = 'normal', enabled = true }: LocationTrackingOptions = {}): void {
  const permission = useLocationStore((s) => s.permission);
  const foreground = useForeground();
  const active = enabled && foreground;

  // The permission can change outside the app: read it again whenever tracking (re)starts.
  useEffect(() => {
    if (active) void refreshLocationPermission();
  }, [active]);

  useEffect(() => {
    if (!active || permission !== 'granted') return;
    return requestTracking(mode);
  }, [active, permission, mode]);
}
