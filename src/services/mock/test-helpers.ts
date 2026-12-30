/**
 * Helpers for the demo backend's tests: an in-memory backend without latency, persistence or
 * ambient timers, with a fixed seed and English texts. Not used by the app.
 */
import { isServiceError, type ServiceError } from '../contracts';
import type { ID, LatLng, ServiceErrorCode, ServiceEvent } from '../types';
import { memoryTokenStore, type MockOptions } from './context';
import type { KeyValueStorage } from './db';
import { createMockBackend, type MockBackend } from './index';
import { DEMO_PHONE } from './seed-ids';

/** Tahrir Square (the app's default centre). */
export const BAGHDAD: LatLng = { latitude: 33.3287, longitude: 44.4209 };
export const ERBIL: LatLng = { latitude: 36.1912, longitude: 44.0092 };
/** Rutba, in the western desert: far from the nine cities of `areas.ts`. */
export const RUTBA: LatLng = { latitude: 33.0383, longitude: 40.2844 };

/** Thursday 2026-12-10, 12:00 in Baghdad: tomorrow is a Friday (weekend). */
export const THURSDAY_NOON = new Date('2026-12-10T09:00:00.000Z');
/** Sunday 2026-12-06, 10:00 in Baghdad. */
export const SUNDAY_MORNING = new Date('2026-12-06T07:00:00.000Z');

export function testBackend(opts: MockOptions = {}): MockBackend {
  return createMockBackend({
    storage: null,
    tokenStore: memoryTokenStore(),
    latencyMs: 0,
    seed: 42,
    ambient: false,
    appState: null,
    language: () => 'en',
    isGhost: () => false,
    ...opts,
  });
}

/** Signs in with a phone number through the code flow (the first real number takes over the demo user). */
export async function signIn(backend: MockBackend, phone: string): Promise<{ userId: ID; isNewUser: boolean }> {
  const { requestId, demoCode } = await backend.services.auth.requestCode(phone);
  const { session, isNewUser } = await backend.services.auth.verifyCode(requestId, demoCode ?? '');
  return { userId: session.userId, isNewUser };
}

/** Seeds around `center` and signs in the demo user through the phone-code flow. */
export async function signedInBackend(
  center: LatLng = BAGHDAD,
  opts: MockOptions = {},
): Promise<{ backend: MockBackend; me: ID }> {
  const backend = testBackend(opts);
  await backend.services.demo?.ensureSeeded?.(center);
  const { userId } = await signIn(backend, DEMO_PHONE);
  return { backend, me: userId };
}

/** Seeds around Baghdad and signs in the demo user as a verified driver (web `?driver=1`). */
export async function driverBackend(opts: MockOptions = {}): Promise<{ backend: MockBackend; me: ID }> {
  const backend = testBackend(opts);
  await backend.services.demo?.ensureSeeded?.(BAGHDAD);
  const session = await backend.services.demo?.signInDemoUser?.({ driver: true });
  if (!session) throw new Error('signInDemoUser is missing');
  return { backend, me: session.userId };
}

/** Awaits a rejection and checks that it is a `ServiceError` with `code`; returns it for more checks. */
export async function expectServiceError(promise: Promise<unknown>, code: ServiceErrorCode): Promise<ServiceError> {
  let caught: unknown;
  try {
    await promise;
  } catch (e) {
    caught = e;
  }
  if (!isServiceError(caught)) throw new Error(`Expected ServiceError(${code}), got ${caught === undefined ? 'success' : String(caught)}`);
  if (caught.code !== code) throw new Error(`Expected ServiceError(${code}), got ServiceError(${caught.code}): ${caught.message}`);
  return caught;
}

/** Records realtime events (`backend.services.realtime`). */
export function recordEvents(backend: MockBackend): { events: ServiceEvent[]; stop: () => void } {
  const events: ServiceEvent[] = [];
  const stop = backend.services.realtime.subscribe((e) => events.push(e));
  return { events, stop };
}

/** In-memory `KeyValueStorage` that counts writes (persistence tests). */
export function memoryStorage(): KeyValueStorage & { data: Map<string, string>; writes: number } {
  const data = new Map<string, string>();
  const storage = {
    data,
    writes: 0,
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      storage.writes += 1;
      data.set(key, value);
    },
    removeItem: async (key: string) => {
      data.delete(key);
    },
  };
  return storage;
}

/** Every key path in a JSON-like value (for privacy tests: "does `exact` appear anywhere?"). */
export function keyPaths(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => keyPaths(v, `${prefix}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => [`${prefix}.${k}`, ...keyPaths(v, `${prefix}.${k}`)]);
  }
  return [];
}

/** Key paths whose last key is one of `keys` (e.g. `['exact', 'plate', 'phone']`). */
export function pathsEndingWith(value: unknown, keys: readonly string[]): string[] {
  return keyPaths(value).filter((path) => keys.some((k) => path.endsWith(`.${k}`)));
}
