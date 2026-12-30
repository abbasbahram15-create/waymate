/**
 * Start-up (plan F2): seeds the demo world around the user, restores the session, applies the web
 * screenshot params, and always ends ready, even when a step fails or hangs.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { DEFAULT_CENTER } from '@/config/app';
import * as servicesModule from '@/services';
import { useLocationStore } from '@/stores/location-store';
import { nextOnboardingStep, useSessionStore } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';
import { distanceM } from '@/utils/geo';
import { setLogSink } from '@/utils/logger';

import {
  DEMO_USER_ID,
  RELOCATE_DISTANCE_M,
  RELOCATE_WINDOW_MS,
  STEP_TIMEOUT_MS,
  readDemoParams,
  runBootstrap,
  useAppBootstrap,
} from './bootstrap';
import { refreshLocationPermission } from './location';
import type { MockBackend } from './mock';
import { memoryTokenStore } from './mock/context';
import { DEMO_PHONE, SEED_IDS } from './mock/seed-ids';
import { BAGHDAD, ERBIL, memoryStorage, RUTBA, signIn, testBackend, THURSDAY_NOON } from './mock/test-helpers';
import { configureNotifications } from './notifications';
import { isBackendQuery } from './queries/query-keys';
import { queryClient } from './query-client';
import type { Session } from './types';

jest.mock('@/services', () => {
  const contracts = jest.requireActual<typeof import('@/services/contracts')>('@/services/contracts');
  const state = { backend: null as import('@/services/mock').MockBackend | null };
  const mod = { ...contracts, __esModule: true, mockState: state };
  // Each test starts from its own demo backend ("a new device"). A getter defined after the spread: the
  // spread would read it once, too early.
  Object.defineProperty(mod, 'services', { enumerable: true, get: () => state.backend?.services });
  return mod;
});
jest.mock('./notifications', () => ({ configureNotifications: jest.fn(async () => undefined) }));
jest.mock('./location', () => ({ refreshLocationPermission: jest.fn(async () => 'undetermined') }));

const mockState = (servicesModule as unknown as { mockState: { backend: MockBackend | null } }).mockState;

/** Al-Mansour, 8 km from Tahrir Square: the same part of Baghdad. */
const MANSOUR = { latitude: 33.3175, longitude: 44.3391 };

let warnings: string[];

function newDevice(opts?: Parameters<typeof testBackend>[0]): MockBackend {
  mockState.backend?.dispose();
  mockState.backend = testBackend(opts);
  return mockState.backend;
}

const session = () => useSessionStore.getState();
const settings = () => useSettingsStore.getState();
const onboardingStep = () => nextOnboardingStep(session(), settings().language);
const gpsFix = (coords: { latitude: number; longitude: number }) =>
  useLocationStore.getState().setGps({ coords, timestamp: Date.now(), accuracyM: 10 });

beforeEach(async () => {
  jest.useFakeTimers({ now: THURSDAY_NOON });
  jest.clearAllMocks();
  warnings = [];
  setLogSink((level, message) => {
    if (level === 'warn' || level === 'error') warnings.push(message);
  });
  await AsyncStorage.clear();
  settings().reset();
  useSessionStore.setState({
    status: 'unknown',
    userId: null,
    welcomeSeen: false,
    profileComplete: false,
    permissionsSeen: false,
    driverMode: false,
  });
  useLocationStore.setState({ permission: 'undetermined', gps: null, simulated: null, lastKnown: null });
  queryClient.clear();
});

afterEach(() => {
  mockState.backend?.dispose();
  mockState.backend = null;
  jest.restoreAllMocks();
  jest.useRealTimers();
  setLogSink(null);
});

describe('first launch', () => {
  it('builds the demo world around Baghdad and starts signed out, at the language screen', async () => {
    const backend = newDevice();
    await runBootstrap(null);

    expect(session().status).toBe('signedOut');
    expect(onboardingStep()).toBe('language');
    expect(backend.ctx.db.seed?.center).toEqual(DEFAULT_CENTER);
    expect(configureNotifications).toHaveBeenCalledTimes(1);
    expect(refreshLocationPermission).toHaveBeenCalledTimes(1);
    expect(warnings).toEqual([]);
  });

  it('builds it around the last known position when there is one', async () => {
    await AsyncStorage.setItem('axiaway.lastKnownLocation', JSON.stringify(ERBIL));
    const backend = newDevice();
    await runBootstrap(null);

    expect(backend.ctx.db.seed?.center).toEqual(ERBIL);
    const drivers = await backend.services.rides.listNearbyDrivers({ center: ERBIL, radiusM: 15_000 });
    expect(drivers.length).toBeGreaterThan(5);
  });
});

describe('session', () => {
  it('restores the session saved on the device, with its onboarding flags', async () => {
    const storage = memoryStorage();
    const tokenStore = memoryTokenStore();
    const before = testBackend({ storage, tokenStore });
    await before.services.demo?.ensureSeeded?.(BAGHDAD);
    const { userId } = await signIn(before, DEMO_PHONE);
    await before.ctx.flush();
    before.dispose();
    useSessionStore.setState({ welcomeSeen: true, profileComplete: true, permissionsSeen: true });

    // The app starts again with the saved data.
    newDevice({ storage, tokenStore });
    await runBootstrap(null);
    expect(session()).toMatchObject({ status: 'signedIn', userId, profileComplete: true });
    expect(userId).toBe(DEMO_USER_ID);
  });

  it('signs out when the saved session is no longer valid', async () => {
    const tokenStore = memoryTokenStore();
    await tokenStore.set('token-of-a-deleted-account');
    useSessionStore.setState({ welcomeSeen: true, profileComplete: true, driverMode: true });
    newDevice({ tokenStore });
    await runBootstrap(null);

    expect(session()).toMatchObject({ status: 'signedOut', userId: null, profileComplete: false, driverMode: false });
    expect(onboardingStep()).toBe('language');
    expect(await tokenStore.get()).toBeNull();
  });

  it('keeps going when a step fails: the world is built later and the user signs in again', async () => {
    const backend = newDevice();
    jest.spyOn(backend.services.demo!, 'ensureSeeded').mockRejectedValue(new Error('storage full'));
    jest.spyOn(backend.services.auth, 'getSession').mockRejectedValue(new Error('keychain locked'));
    await runBootstrap(null);

    expect(session().status).toBe('signedOut');
    expect(warnings).toEqual(['start-up: demo seed failed', 'start-up: session restore failed']);
  });

  it('never waits forever: a step that hangs is skipped after STEP_TIMEOUT_MS', async () => {
    const backend = newDevice();
    jest.spyOn(backend.services.auth, 'getSession').mockReturnValue(new Promise<Session | null>(() => undefined));
    let done = false;
    void runBootstrap(null).then(() => {
      done = true;
    });

    await jest.advanceTimersByTimeAsync(STEP_TIMEOUT_MS - 1);
    expect(done).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(session().status).toBe('signedOut');
    expect(warnings).toEqual(['start-up: session restore timed out']);
  });
});

describe('saved state that cannot be read', () => {
  // The stores outlive a test: load them again from what is saved now.
  afterEach(async () => {
    await Promise.all([useSettingsStore.persist.rehydrate(), useSessionStore.persist.rehydrate()]);
  });

  /** The app starts with a settings file that was cut off mid-write. */
  async function settingsCutOff(): Promise<void> {
    useSettingsStore.setState({ hydrated: false });
    await AsyncStorage.setItem('axiaway.settings', '{"state":{"language":"ar","theme":"da');
    void useSettingsStore.persist.rehydrate();
  }

  it('starts at once with the default settings, and the next start reads them', async () => {
    newDevice();
    await settingsCutOff();
    let done = false;
    void runBootstrap(null).then(() => {
      done = true;
    });

    await jest.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(session().status).toBe('signedOut');
    expect(settings()).toMatchObject({ hydrated: true, language: null, theme: 'system' });
    expect(onboardingStep()).toBe('language');
    expect(warnings).toEqual(['start-up: saved settings could not be read']);
    const saved = JSON.parse((await AsyncStorage.getItem('axiaway.settings')) ?? 'null');
    expect(saved).toMatchObject({ state: { language: null, theme: 'system' } });
  });

  it('never waits forever for the saved state or the last known position', async () => {
    newDevice();
    // Storage that never answers: once for the session flags, once for the last known position.
    const never = new Promise<string | null>(() => undefined);
    useSessionStore.setState({ hydrated: false });
    jest.mocked(AsyncStorage.getItem).mockReturnValueOnce(never).mockReturnValueOnce(never);
    void useSessionStore.persist.rehydrate();
    let done = false;
    void runBootstrap(null).then(() => {
      done = true;
    });

    await jest.advanceTimersByTimeAsync(2 * STEP_TIMEOUT_MS - 1);
    expect(done).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(session().status).toBe('signedOut');
    expect(warnings).toEqual(['start-up: saved state timed out', 'start-up: last known position timed out']);
  });
});

describe('web screenshot params', () => {
  it('are read on web in demo mode only', () => {
    expect(readDemoParams('?wm_demo=1')).toBeNull();
    jest.replaceProperty(Platform, 'OS', 'web');
    expect(readDemoParams('?wm_demo=1&driver=1&lang=ar&theme=dark')).toEqual({
      demo: true,
      fresh: false,
      driver: true,
      lang: 'ar',
      theme: 'dark',
    });
    expect(readDemoParams('?wm_fresh=1')).toMatchObject({ fresh: true, demo: false });
    expect(readDemoParams('?lang=fr&theme=blue&driver=1')).toBeNull();
    expect(readDemoParams('')).toBeNull();
  });

  it('?wm_demo=1&driver=1&lang=ar&theme=dark: the demo user, onboarded, as a verified driver with trips and requests', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const backend = newDevice();
    await runBootstrap(readDemoParams('?wm_demo=1&driver=1&lang=ar&theme=dark'));

    expect(session()).toMatchObject({ status: 'signedIn', userId: DEMO_USER_ID, driverMode: true });
    expect(settings()).toMatchObject({ language: 'ar', theme: 'dark' });
    expect(onboardingStep()).toBeNull();

    const driver = await backend.services.rides.getMyDriverProfile();
    expect(driver?.profile.verification).toBe('verified');
    const trips = await backend.services.rides.listMyTrips();
    expect(trips.map((t) => t.id)).toEqual(
      expect.arrayContaining([SEED_IDS.myDriver.tomorrowMorning, SEED_IDS.myDriver.tomorrowEvening]),
    );
    const requests = await backend.services.rides.listTripBookings(SEED_IDS.myDriver.tomorrowMorning);
    expect(requests.map((b) => b.booking.status)).toContain('requested');
    expect(warnings).toEqual([]);
  });

  it('?wm_demo=1: the demo user as a rider, in English unless a language was chosen', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    newDevice();
    await runBootstrap(readDemoParams('?wm_demo=1'));

    expect(session()).toMatchObject({ status: 'signedIn', userId: DEMO_USER_ID, profileComplete: true, driverMode: false });
    expect(settings().language).toBe('en');
    expect(onboardingStep()).toBeNull();
  });

  it('?wm_fresh=1: wipes the local state and the demo data (first launch)', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const backend = newDevice();
    await runBootstrap(readDemoParams('?wm_demo=1&lang=ckb&theme=dark'));
    await backend.services.rides.cancelBooking(SEED_IDS.bookings.confirmed);
    expect(backend.ctx.db.seed?.touched).toBe(true);

    useSessionStore.setState({ status: 'unknown' });
    await runBootstrap(readDemoParams('?wm_fresh=1'));
    expect(session()).toMatchObject({ status: 'signedOut', welcomeSeen: false, permissionsSeen: false });
    expect(settings()).toMatchObject({ language: null, theme: 'system' });
    expect(onboardingStep()).toBe('language');
    expect(await backend.services.auth.getSession()).toBeNull();
    // A new, unused world.
    expect(backend.ctx.db.seed?.touched).toBe(false);
  });
});

describe('the demo world follows the user to their first GPS fix', () => {
  it('moves once to a far-away first fix, keeping the account made during onboarding', async () => {
    const backend = newDevice();
    await runBootstrap(null);
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    // Onboarding: signing up and setting a name do not use the world.
    const { userId } = await signIn(backend, '+9647501234567');
    await backend.services.profile.updateMe({ displayName: 'Shilan Aziz' });
    expect(backend.ctx.db.seed?.used).toBeFalsy();

    gpsFix(ERBIL);
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ predicate: isBackendQuery }));
    expect(backend.ctx.db.seed?.center).toEqual(ERBIL);
    expect((await backend.services.auth.getSession())?.userId).toBe(userId);
    expect((await backend.services.profile.getMe()).displayName).toBe('Shilan Aziz');
    const drivers = await backend.services.rides.listNearbyDrivers({ center: ERBIL, radiusM: 15_000 });
    expect(drivers.length).toBeGreaterThan(5);

    // Only the first fix counts.
    gpsFix(RUTBA);
    await jest.advanceTimersByTimeAsync(1000);
    expect(backend.ctx.db.seed?.center).toEqual(ERBIL);
  });

  it('stays when the user has already used the world (a report, booking or chat)', async () => {
    const backend = newDevice();
    await runBootstrap(null);
    await signIn(backend, '+9647501234567');
    await backend.services.reports.create({ type: 'police', location: DEFAULT_CENTER });
    expect(backend.ctx.db.seed?.used).toBe(true);
    gpsFix(ERBIL);
    await jest.advanceTimersByTimeAsync(1000);
    expect(backend.ctx.db.seed?.center).toEqual(DEFAULT_CENTER);
    expect((await backend.services.reports.listNear(DEFAULT_CENTER, 2000)).some((r) => r.mine)).toBe(true);
  });

  it('stays when the first fix is nearby', async () => {
    const backend = newDevice();
    await runBootstrap(null);
    gpsFix(MANSOUR);
    expect(distanceM(MANSOUR, DEFAULT_CENTER)).toBeLessThan(RELOCATE_DISTANCE_M);
    gpsFix(ERBIL);
    await jest.advanceTimersByTimeAsync(1000);
    expect(backend.ctx.db.seed?.center).toEqual(DEFAULT_CENTER);
  });

  it('stays when the first fix comes too late (the user may have used the world meanwhile)', async () => {
    const backend = newDevice();
    await runBootstrap(null);
    jest.setSystemTime(Date.now() + RELOCATE_WINDOW_MS + 1);
    gpsFix(ERBIL);
    await jest.advanceTimersByTimeAsync(1000);
    expect(backend.ctx.db.seed?.center).toEqual(DEFAULT_CENTER);
  });

  it('stays when the world was not built at this start-up', async () => {
    const backend = newDevice();
    await runBootstrap(null);
    // Next start: the world exists already.
    useSessionStore.setState({ status: 'unknown' });
    await runBootstrap(null);
    gpsFix(ERBIL);
    await jest.advanceTimersByTimeAsync(1000);
    expect(backend.ctx.db.seed?.center).toEqual(DEFAULT_CENTER);
  });

  it('keeps the demo driver a driver after the move (?wm_demo=1&driver=1)', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const backend = newDevice();
    await runBootstrap(readDemoParams('?wm_demo=1&driver=1'));
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');

    gpsFix(ERBIL);
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(backend.ctx.db.seed?.center).toEqual(ERBIL);
    expect(session()).toMatchObject({ status: 'signedIn', userId: DEMO_USER_ID, driverMode: true });
    const driver = await backend.services.rides.getMyDriverProfile();
    expect(driver?.profile.verification).toBe('verified');
    const trips = await backend.services.rides.listMyTrips();
    expect(trips.map((t) => t.id)).toContain(SEED_IDS.myDriver.tomorrowMorning);
    for (const trip of trips) expect(distanceM(trip.from.location, ERBIL)).toBeLessThan(RELOCATE_DISTANCE_M);
  });
});

describe('useAppBootstrap', () => {
  it('is ready once the start-up is done, and starts it once however often the root mounts', async () => {
    const backend = newDevice();
    let restore!: (session: Session | null) => void;
    const getSession = jest
      .spyOn(backend.services.auth, 'getSession')
      .mockReturnValue(new Promise<Session | null>((resolve) => (restore = resolve)));

    const first = await renderHook(() => useAppBootstrap());
    const second = await renderHook(() => useAppBootstrap());
    await waitFor(() => expect(getSession).toHaveBeenCalled());
    expect(first.result.current.ready).toBe(false);

    await act(async () => restore(null));
    await waitFor(() => expect(first.result.current.ready).toBe(true));
    await waitFor(() => expect(second.result.current.ready).toBe(true));
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(session().status).toBe('signedOut');
    await first.unmount();
    await second.unmount();
  });
});
