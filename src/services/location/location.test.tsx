/**
 * Location (plan F2, Review Focus 3 "no location"): without permission or GPS the app uses the last known
 * point or Baghdad and nothing waits; with permission one shared watch feeds the store.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import { DEFAULT_CENTER } from '@/config/app';
import { useLocationStore } from '@/stores/location-store';
import { setLogSink } from '@/utils/logger';

import {
  currentTrackingMode,
  DEFAULT_FIX,
  requestLocationPermission,
  useCurrentPosition,
  useLocationTracking,
  WEB_PROMPT_TIMEOUT_MS,
  type LocationTrackingOptions,
} from './index';

jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3, BestForNavigation: 6 },
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
}));

const location = jest.mocked(Location);

type Answer = 'granted' | 'denied' | 'undetermined';

function permission(status: Answer, canAskAgain = true): Location.LocationPermissionResponse {
  return {
    status: status as Location.PermissionStatus,
    granted: status === 'granted',
    canAskAgain,
    expires: 'never',
  };
}

function reading(latitude: number, longitude: number, extra: Partial<Location.LocationObjectCoords> = {}): Location.LocationObject {
  return {
    coords: { latitude, longitude, altitude: null, accuracy: 8, altitudeAccuracy: null, heading: null, speed: null, ...extra },
    timestamp: 1_765_000_000_000,
  };
}

interface Watcher {
  options: Location.LocationOptions;
  callback: Location.LocationCallback;
  removed: boolean;
}

const ERBIL = { latitude: 36.1912, longitude: 44.0092 };
let watchers: Watcher[];
let appState: ((state: AppStateStatus) => void)[];
let warnings: string[];

const live = () => watchers.filter((w) => !w.removed);

beforeEach(async () => {
  watchers = [];
  appState = [];
  warnings = [];
  setLogSink((level, message) => {
    if (level === 'warn') warnings.push(message);
  });
  await AsyncStorage.clear();
  useLocationStore.setState({ permission: 'undetermined', gps: null, simulated: null, lastKnown: null });
  location.getLastKnownPositionAsync.mockResolvedValue(null);
  location.watchPositionAsync.mockImplementation(async (options, callback) => {
    const watcher: Watcher = { options, callback, removed: false };
    watchers.push(watcher);
    return {
      remove: () => {
        watcher.removed = true;
      },
    };
  });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appState.push(listener);
    return { remove: () => void appState.splice(appState.indexOf(listener), 1) };
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  // Only the expo-location doubles: resetting every mock would also wipe the AsyncStorage mock.
  for (const fn of Object.values(location)) if (jest.isMockFunction(fn)) fn.mockReset();
  setLogSink(null);
});

function track(opts?: LocationTrackingOptions) {
  return renderHook(
    ({ options }: { options?: LocationTrackingOptions }) => {
      useLocationTracking(options);
      return useCurrentPosition();
    },
    { initialProps: { options: opts } },
  );
}

describe('without location', () => {
  it('permission denied: no watch, no prompt, and the position is the default (Tahrir Square)', async () => {
    location.getForegroundPermissionsAsync.mockResolvedValue(permission('denied', false));
    const hook = await track();

    await waitFor(() => expect(useLocationStore.getState().permission).toBe('denied'));
    expect(hook.result.current).toEqual(DEFAULT_FIX);
    expect(hook.result.current.coords).toEqual(DEFAULT_CENTER);
    expect(DEFAULT_CENTER).toEqual({ latitude: 33.3287, longitude: 44.4209 });
    expect(location.watchPositionAsync).not.toHaveBeenCalled();
    expect(location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    await hook.unmount();
  });

  it('uses the last known point when there is one', async () => {
    await AsyncStorage.setItem('axiaway.lastKnownLocation', JSON.stringify(ERBIL));
    await useLocationStore.getState().loadLastKnown();
    location.getForegroundPermissionsAsync.mockResolvedValue(permission('undetermined'));
    const hook = await track();

    await waitFor(() => expect(location.getForegroundPermissionsAsync).toHaveBeenCalled());
    expect(hook.result.current).toMatchObject({ coords: ERBIL, source: 'last-known' });
    await hook.unmount();
  });

  it('keeps the default when location services are off (the watch cannot start)', async () => {
    location.getForegroundPermissionsAsync.mockResolvedValue(permission('granted'));
    location.watchPositionAsync.mockRejectedValue(new Error('Location services are disabled'));
    const hook = await track();

    await waitFor(() => expect(warnings).toContain('location: could not start watching'));
    expect(hook.result.current).toEqual(DEFAULT_FIX);
    await hook.unmount();
  });
});

describe('with location', () => {
  it('watches with Balanced accuracy and stores each fix', async () => {
    location.getForegroundPermissionsAsync.mockResolvedValue(permission('granted'));
    const hook = await track();
    await waitFor(() => expect(live()).toHaveLength(1));
    expect(live()[0].options).toMatchObject({ accuracy: Location.Accuracy.Balanced });

    await act(async () => live()[0].callback(reading(33.3, 44.4, { speed: 10, heading: 90, accuracy: 5 })));
    expect(hook.result.current).toMatchObject({
      coords: { latitude: 33.3, longitude: 44.4 },
      source: 'gps',
      heading: 90,
      speedKmh: 36,
      accuracyM: 5,
    });

    // Standing still: the GPS course is noise, so no heading.
    await act(async () => live()[0].callback(reading(33.3001, 44.4, { speed: 0.4, heading: 45 })));
    expect(hook.result.current.heading).toBeUndefined();
    await hook.unmount();
    expect(live()).toHaveLength(0);
  });

  it('puts a recent position the device already has in at once', async () => {
    location.getForegroundPermissionsAsync.mockResolvedValue(permission('granted'));
    location.getLastKnownPositionAsync.mockResolvedValue(reading(36.19, 44.01));
    const hook = await track();
    await waitFor(() => expect(hook.result.current.source).toBe('gps'));
    expect(hook.result.current.coords).toEqual({ latitude: 36.19, longitude: 44.01 });
    await hook.unmount();
  });

  it('runs one watch for the app, in navigation mode while any screen navigates', async () => {
    location.getForegroundPermissionsAsync.mockResolvedValue(permission('granted'));
    const map = await track({ mode: 'normal' });
    await waitFor(() => expect(currentTrackingMode()).toBe('normal'));

    const drive = await track({ mode: 'navigation' });
    await waitFor(() => expect(currentTrackingMode()).toBe('navigation'));
    await waitFor(() => expect(live()).toHaveLength(1));
    expect(live()[0].options).toMatchObject({ accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000 });

    await drive.unmount();
    await waitFor(() => expect(currentTrackingMode()).toBe('normal'));
    await waitFor(() => expect(live()).toHaveLength(1));
    expect(live()[0].options).toMatchObject({ accuracy: Location.Accuracy.Balanced });

    await map.unmount();
    expect(currentTrackingMode()).toBeNull();
    expect(live()).toHaveLength(0);
  });

  it('stops in the background and reads the permission again on return', async () => {
    location.getForegroundPermissionsAsync.mockResolvedValue(permission('granted'));
    const hook = await track();
    await waitFor(() => expect(live()).toHaveLength(1));

    await act(async () => appState.forEach((listener) => listener('background')));
    expect(live()).toHaveLength(0);

    // Location was switched off in the system settings meanwhile.
    location.getForegroundPermissionsAsync.mockResolvedValue(permission('denied', false));
    await act(async () => appState.forEach((listener) => listener('active')));
    await waitFor(() => expect(useLocationStore.getState().permission).toBe('denied'));
    expect(live()).toHaveLength(0);
    await hook.unmount();
  });

  it('starts tracking as soon as the user allows location', async () => {
    location.getForegroundPermissionsAsync.mockResolvedValue(permission('undetermined'));
    location.requestForegroundPermissionsAsync.mockResolvedValue(permission('granted'));
    const hook = await track();
    await waitFor(() => expect(location.getForegroundPermissionsAsync).toHaveBeenCalled());
    expect(live()).toHaveLength(0);

    await act(async () => {
      await expect(requestLocationPermission()).resolves.toBe('granted');
    });
    await waitFor(() => expect(live()).toHaveLength(1));
    await hook.unmount();
  });
});

describe('requestLocationPermission', () => {
  it('asks only while the answer is open, and stores it', async () => {
    location.getForegroundPermissionsAsync.mockResolvedValue(permission('granted'));
    await expect(requestLocationPermission()).resolves.toBe('granted');
    expect(location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();

    location.getForegroundPermissionsAsync.mockResolvedValue(permission('denied', false));
    await expect(requestLocationPermission()).resolves.toBe('denied');
    expect(location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(useLocationStore.getState().permission).toBe('denied');

    location.getForegroundPermissionsAsync.mockResolvedValue(permission('undetermined'));
    location.requestForegroundPermissionsAsync.mockResolvedValue(permission('denied'));
    await expect(requestLocationPermission()).resolves.toBe('denied');
    expect(location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('never throws: a failing request keeps the stored answer', async () => {
    useLocationStore.setState({ permission: 'undetermined' });
    location.getForegroundPermissionsAsync.mockResolvedValue(permission('undetermined'));
    location.requestForegroundPermissionsAsync.mockRejectedValue(new Error('no activity'));
    await expect(requestLocationPermission()).resolves.toBe('denied');
    expect(useLocationStore.getState().permission).toBe('undetermined');
  });

  it('on web, gives up on a browser prompt nobody answers (it stays askable)', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    jest.useFakeTimers();
    location.getForegroundPermissionsAsync.mockResolvedValue(permission('undetermined'));
    location.requestForegroundPermissionsAsync.mockReturnValue(new Promise(() => undefined));

    const answer = requestLocationPermission();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(WEB_PROMPT_TIMEOUT_MS - 1);
    });
    expect(useLocationStore.getState().permission).toBe('undetermined');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    await expect(answer).resolves.toBe('denied');
    expect(useLocationStore.getState().permission).toBe('undetermined');
  });

  it('on web without the Permissions API, asking for a position shows the prompt', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    location.getForegroundPermissionsAsync.mockRejectedValue(new Error('navigator.permissions API is not available'));
    location.getCurrentPositionAsync.mockResolvedValue(reading(33.3, 44.4));
    await expect(requestLocationPermission()).resolves.toBe('granted');

    location.getCurrentPositionAsync.mockRejectedValue({ code: 1, message: 'User denied Geolocation' });
    await expect(requestLocationPermission()).resolves.toBe('denied');
    expect(useLocationStore.getState().permission).toBe('denied');
  });
});
