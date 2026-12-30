import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import type { AppStateLike } from './context';
import { memoryTokenStore } from './context';
import { DB_STORAGE_KEY, DB_VERSION, loadDb, MAX_DB_CHARS, serializeDb } from './db';
import { createMockBackend } from './index';
import { DEMO_PHONE, SEED_IDS } from './seed-ids';
import { simulatedDecision } from './simulation';
import { BAGHDAD, memoryStorage, signIn, testBackend, THURSDAY_NOON } from './test-helpers';

const PICKUP = { label: 'By the bakery', location: { latitude: 33.3121, longitude: 44.4302 } };

/** A controllable stand-in for React Native's AppState. */
function fakeAppState(): AppStateLike & { set(state: string): void; listeners: number } {
  const listeners = new Set<(state: string) => void>();
  return {
    addEventListener: (_type, listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
    set: (state) => {
      for (const l of listeners) l(state);
    },
    get listeners() {
      return listeners.size;
    },
  };
}

describe('demo persistence and background behaviour', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('saves the demo world 1 s after changes, in one write, and restores it with my session', async () => {
    const storage = memoryStorage();
    const tokenStore = memoryTokenStore();
    const first = testBackend({ storage, tokenStore });
    await first.services.demo?.ensureSeeded?.(BAGHDAD);
    const { userId } = await signIn(first, DEMO_PHONE);
    const report = await first.services.reports.create({ type: 'hazard', subtype: 'hazard_pothole', location: BAGHDAD });
    await first.services.profile.updateMe({ displayName: 'Noor Ali' });
    expect(storage.writes).toBe(0);
    jest.advanceTimersByTime(999);
    expect(storage.writes).toBe(0);
    jest.advanceTimersByTime(1);
    expect(storage.writes).toBe(1);
    jest.advanceTimersByTime(10_000);
    expect(storage.writes).toBe(1);

    const raw = storage.data.get(DB_STORAGE_KEY) ?? '';
    expect(raw.length).toBeGreaterThan(0);
    expect(raw.length).toBeLessThan(MAX_DB_CHARS);
    expect(JSON.parse(raw)).toMatchObject({ version: DB_VERSION });
    // The session token itself is only on the device (secure storage), never in the saved world.
    expect(raw).not.toContain((await tokenStore.get()) ?? 'no-token');
    first.dispose();

    const second = testBackend({ storage, tokenStore });
    expect((await second.services.auth.getSession())?.userId).toBe(userId);
    expect((await second.services.profile.getMe()).displayName).toBe('Noor Ali');
    const reports = await second.services.reports.listNear(BAGHDAD, 1000);
    expect(reports.map((r) => r.id)).toContain(report.id);
    const bookings = await second.services.rides.listMyBookings();
    expect(bookings.map((b) => b.booking.id).sort()).toEqual([SEED_IDS.bookings.confirmed, SEED_IDS.bookings.requested].sort());
    second.dispose();
  });

  it('runs on web with its defaults: the world and the session in AsyncStorage', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    await AsyncStorage.clear();
    const backend = createMockBackend({ latencyMs: 0, seed: 42, ambient: false, appState: null, language: () => 'en', isGhost: () => false });
    const drivers = await backend.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 15_000 });
    expect(drivers.length).toBeGreaterThan(0);
    await signIn(backend, DEMO_PHONE);
    jest.advanceTimersByTime(1000);
    expect(JSON.parse((await AsyncStorage.getItem(DB_STORAGE_KEY)) ?? '{}')).toMatchObject({ version: DB_VERSION });
    expect(await AsyncStorage.getItem('axiaway.session-token')).toMatch(/^wm_[0-9a-f]{64}$/);
    backend.dispose();
    await AsyncStorage.clear();
    os.restore();
  });

  it('starts a fresh world when the saved data is broken or from another version', async () => {
    const storage = memoryStorage();
    storage.data.set(DB_STORAGE_KEY, '{"version":');
    expect(await loadDb(storage)).toBeNull();
    storage.data.set(DB_STORAGE_KEY, JSON.stringify({ version: DB_VERSION + 1, users: {} }));
    expect(await loadDb(storage)).toBeNull();
    storage.data.delete(DB_STORAGE_KEY);
    expect(await loadDb(storage)).toBeNull();

    storage.data.set(DB_STORAGE_KEY, '{"version":');
    const backend = testBackend({ storage });
    const drivers = await backend.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 15_000 });
    expect(drivers.length).toBeGreaterThan(0);
    backend.dispose();
  });

  it('keeps the saved data under 1 MB by dropping the oldest chat messages and big pictures first', async () => {
    const backend = testBackend();
    await backend.services.demo?.ensureSeeded?.(BAGHDAD);
    const { db } = backend.ctx;
    const now = Date.now();
    for (let i = 0; i < 4000; i++) {
      db.messages[`m-${i}`] = {
        id: `m-${i}`,
        threadId: SEED_IDS.threads.ahmed,
        senderId: SEED_IDS.me,
        kind: 'text',
        text: `${i} ${'x'.repeat(300)}`,
        createdAt: new Date(now + i * 1000).toISOString(),
      };
    }
    for (const id of Object.keys(db.users).slice(0, 4)) db.users[id].avatarUrl = `data:image/jpeg;base64,${'A'.repeat(250_000)}`;
    expect(JSON.stringify(db).length).toBeGreaterThan(MAX_DB_CHARS);

    const json = serializeDb(db, now);
    expect(json.length).toBeLessThanOrEqual(MAX_DB_CHARS);
    const saved = JSON.parse(json) as typeof db;
    const kept = Object.values(saved.messages).filter((m) => m.threadId === SEED_IDS.threads.ahmed);
    expect(kept.length).toBeLessThan(200);
    // The newest message is always kept.
    expect(saved.messages['m-3999']).toBeDefined();
    expect(saved.messages['m-0']).toBeUndefined();
    expect(Object.values(saved.users).some((u) => u.avatarUrl?.startsWith('data:'))).toBe(false);
    // The world itself survives.
    expect(Object.keys(saved.trips).length).toBe(Object.keys(db.trips).length);
    backend.dispose();
  });

  it('pauses simulated drivers while the app is in the background, saving at once, and resumes after', async () => {
    const storage = memoryStorage();
    const appState = fakeAppState();
    const backend = testBackend({ storage, appState });
    await backend.services.demo?.ensureSeeded?.(BAGHDAD);
    const { userId } = await signIn(backend, DEMO_PHONE);
    expect(appState.listeners).toBe(1);
    const tripId = SEED_IDS.trips.karwanTomorrowMorning;
    const booking = await backend.services.rides.requestBooking({ tripId, seats: 1, pickup: PICKUP });
    const { delayMs } = simulatedDecision(42, tripId, userId, 0);

    jest.advanceTimersByTime(1000);
    const writes = storage.writes;
    appState.set('background');
    expect(backend.ctx.scheduler.isPaused).toBe(true);
    expect(storage.writes).toBe(writes + 1);
    jest.advanceTimersByTime(10 * 60_000);
    expect((await backend.services.rides.getBooking(booking.id)).booking.status).toBe('requested');

    appState.set('active');
    expect(backend.ctx.scheduler.isPaused).toBe(false);
    jest.advanceTimersByTime(delayMs - 1000 - 1);
    expect((await backend.services.rides.getBooking(booking.id)).booking.status).toBe('requested');
    jest.advanceTimersByTime(1);
    expect((await backend.services.rides.getBooking(booking.id)).booking.status).not.toBe('requested');

    backend.dispose();
    expect(appState.listeners).toBe(0);
  });

  it('answers a request that was waiting when the app was closed', async () => {
    const storage = memoryStorage();
    const tokenStore = memoryTokenStore();
    const first = testBackend({ storage, tokenStore });
    await first.services.demo?.ensureSeeded?.(BAGHDAD);
    const { userId } = await signIn(first, DEMO_PHONE);
    const tripId = SEED_IDS.trips.karwanTomorrowMorning;
    const booking = await first.services.rides.requestBooking({ tripId, seats: 1, pickup: PICKUP });
    const { delayMs } = simulatedDecision(42, tripId, userId, 0);
    await first.ctx.flush();
    first.dispose(); // the app is closed after 0 s…

    const second = testBackend({ storage, tokenStore });
    expect((await second.services.rides.getBooking(booking.id)).booking.status).toBe('requested');
    jest.advanceTimersByTime(delayMs);
    expect((await second.services.rides.getBooking(booking.id)).booking.status).not.toBe('requested');
    second.dispose();
  });
});
