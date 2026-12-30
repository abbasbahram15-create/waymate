import { isServiceError, type GeocodingService, type RoutingService, type ServiceError } from '../contracts';
import type { Session } from '../types';
import { AVATAR_MAX_BYTES, AVATAR_MAX_CHARS, createLiveBackend, type LiveOptions } from './services';
import { memorySessionStorage } from './session';
import { createFakeServer } from './test-fakes';

const SESSION: Session = { userId: 'u1', token: 'tok_aaaaaaaaaaaaaaaaaaaa', expiresAt: '2027-02-01T00:00:00.000Z' };

const routing: RoutingService = { route: async () => [] };
const geocoding: GeocodingService = { search: async () => [], reverse: async () => null };

async function errorOf(promise: Promise<unknown>): Promise<ServiceError> {
  try {
    await promise;
  } catch (e) {
    if (isServiceError(e)) return e;
    throw e;
  }
  throw new Error('expected a ServiceError');
}

function setup(opts: { session?: Session | null } & Partial<LiveOptions> = {}) {
  const server = createFakeServer();
  const storage = memorySessionStorage(opts.session === undefined ? SESSION : opts.session);
  const onSessionEnded = jest.fn();
  let key = 0;
  const backend = createLiveBackend({
    baseUrl: 'https://api.test',
    language: () => 'ar',
    sessionStorage: storage,
    routing,
    geocoding,
    fetch: server.fetch,
    appState: null,
    retryDelayMs: () => 0,
    onSessionEnded,
    newKey: () => `key-${++key}-abcdef`,
    ...opts,
  });
  return { server, storage, backend, services: backend.services, onSessionEnded };
}

describe('live auth', () => {
  it('has no session and asks nothing when none is saved', async () => {
    const { server, services } = setup({ session: null });
    await expect(services.auth.getSession()).resolves.toBeNull();
    expect(server.sent).toHaveLength(0);
  });

  it('checks a saved session with the server and keeps the slid expiry', async () => {
    const { server, services, storage } = setup();
    const fresh = { ...SESSION, expiresAt: '2027-03-01T00:00:00.000Z' };
    server.on('auth.getSession', () => ({ data: fresh }));
    await expect(services.auth.getSession()).resolves.toEqual(fresh);
    expect(server.sent[0]?.headers.authorization).toBe(`Bearer ${SESSION.token}`);
    await expect(storage.load()).resolves.toEqual(fresh);
  });

  it('forgets a session the server no longer knows', async () => {
    const { server, services, storage } = setup();
    server.on('auth.getSession', () => ({ data: null }));
    await expect(services.auth.getSession()).resolves.toBeNull();
    await expect(storage.load()).resolves.toBeNull();
  });

  it('keeps the saved session when the server cannot be reached (offline start-up)', async () => {
    const { server, services, storage } = setup();
    server.on('auth.getSession', () => ({ fail: true }));
    await expect(services.auth.getSession()).resolves.toEqual(SESSION);
    await expect(storage.load()).resolves.toEqual(SESSION);
  });

  it('saves the session of a verified code and uses it on the next calls', async () => {
    const { server, services, storage } = setup({ session: null });
    server.on('auth.verifyCode', () => ({ data: { session: SESSION, isNewUser: true } }));
    server.on('profile.getMe', () => ({ data: { id: 'u1' } }));
    await expect(services.auth.verifyCode('req-1', '123456')).resolves.toEqual({ session: SESSION, isNewUser: true });
    await expect(storage.load()).resolves.toEqual(SESSION);
    await services.profile.getMe();
    expect(server.calls('profile.getMe')[0]?.headers.authorization).toBe(`Bearer ${SESSION.token}`);
  });

  it('refuses user calls without a session, without a request', async () => {
    const { server, services } = setup({ session: null });
    expect((await errorOf(services.rides.listMyBookings())).code).toBe('unauthorized');
    expect(server.sent).toHaveLength(0);
  });

  it('signs out on this device when the server refuses the session, and says so once', async () => {
    const { server, services, storage, onSessionEnded } = setup();
    server.on('chat.listThreads', () => ({ error: { code: 'unauthorized', message: 'Sign in first' }, status: 401 }));
    await errorOf(services.chat.listThreads());
    await errorOf(services.chat.listThreads());
    await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(storage.load()).resolves.toBeNull();
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
  });

  it('signs out on this device even when the server cannot be reached', async () => {
    const { server, services, storage } = setup();
    server.on('auth.signOut', () => ({ fail: true }));
    await expect(services.auth.signOut()).resolves.toBeUndefined();
    await expect(storage.load()).resolves.toBeNull();
  });

  it('forgets the session after deleting the account, not before', async () => {
    const { server, services, storage } = setup();
    server.on('auth.deleteAccount', () => ({ fail: true }));
    expect((await errorOf(services.auth.deleteAccount())).code).toBe('network');
    await expect(storage.load()).resolves.toEqual(SESSION);
    server.on('auth.deleteAccount', () => ({ data: null }));
    await services.auth.deleteAccount();
    await expect(storage.load()).resolves.toBeNull();
  });
});

describe('live writes', () => {
  it('sends one idempotency key per action, reused by its retries', async () => {
    const { server, services } = setup();
    let n = 0;
    server.on('reports.create', () => (++n === 1 ? { fail: true } : { data: { id: 'r1' } }));
    server.on('rides.postTrip', () => ({ data: { id: 't1' } }));
    await services.reports.create({ type: 'police', location: { latitude: 33.3, longitude: 44.4 } });
    await services.rides.postTrip({} as never);
    const keys = server.sent.map((r) => r.headers['idempotency-key']);
    expect(keys).toEqual(['key-1-abcdef', 'key-1-abcdef', 'key-2-abcdef']);
  });

  it('repeats a chat message after a dropped connection (the server keeps one per clientId)', async () => {
    const { server, services } = setup();
    let n = 0;
    server.on('chat.send', () => (++n === 1 ? { fail: true } : { data: { id: 'm1' } }));
    await services.chat.send('th1', { kind: 'text', text: 'hi', clientId: 'msg_1' });
    expect(server.calls('chat.send').map((r) => server.argsOf(r))).toEqual([
      ['th1', { kind: 'text', text: 'hi', clientId: 'msg_1' }],
      ['th1', { kind: 'text', text: 'hi', clientId: 'msg_1' }],
    ]);
  });

  it('never repeats a write the server cannot de-duplicate', async () => {
    const { server, services } = setup();
    server.on('rides.respondToBooking', () => ({ fail: true }));
    expect((await errorOf(services.rides.respondToBooking('b1', true))).code).toBe('network');
    expect(server.calls('rides.respondToBooking')).toHaveLength(1);
  });

  it('shares no position in ghost mode and at most one per 4 seconds', async () => {
    let ghost = true;
    const { server, services } = setup({ isGhost: () => ghost });
    server.on('presence.updateMyLocation', () => ({ data: null }));
    server.on('rides.listMyTrips', () => ({ data: [] }));
    const here = { latitude: 33.31, longitude: 44.42 };
    await services.presence.updateMyLocation(here);
    await services.presence.updateMyLocation(here);
    expect(server.calls('presence.updateMyLocation')).toHaveLength(0);
    // Whether I am driving a started trip is asked once, not with every position.
    expect(server.calls('rides.listMyTrips')).toHaveLength(1);
    ghost = false;
    await services.presence.updateMyLocation(here, 90, 30);
    await services.presence.updateMyLocation(here, 90, 30);
    expect(server.calls('presence.updateMyLocation')).toHaveLength(1);
    expect(server.argsOf(server.calls('presence.updateMyLocation')[0]!)).toEqual([here, 90, 30]);
  });

  it('keeps sending my position in ghost mode while I drive a started trip, for its riders', async () => {
    jest.useFakeTimers({ now: Date.parse('2026-12-10T09:00:00.000Z'), doNotFake: ['setTimeout', 'setImmediate', 'nextTick'] });
    try {
      const { server, services } = setup({ isGhost: () => true });
      const trip = { id: 't1', status: 'in_progress' };
      let myTrips: { id: string; status: string }[] = [trip];
      server.on('rides.listMyTrips', () => ({ data: myTrips }));
      server.on('presence.updateMyLocation', () => ({ data: null }));
      server.on('rides.completeTrip', () => ({ data: { ...trip, status: 'completed' } }));
      server.on('rides.startTrip', () => ({ data: trip }));
      const here = { latitude: 33.31, longitude: 44.42 };

      // An app (re)started during the trip finds it by asking the server.
      await services.presence.updateMyLocation(here);
      expect(server.calls('presence.updateMyLocation')).toHaveLength(1);

      // Completing the trip stops the sharing at once.
      await services.rides.completeTrip('t1');
      jest.setSystemTime(Date.now() + 5000);
      await services.presence.updateMyLocation(here);
      expect(server.calls('presence.updateMyLocation')).toHaveLength(1);

      // Starting one starts it again, without waiting for the next check.
      await services.rides.startTrip('t1');
      jest.setSystemTime(Date.now() + 5000);
      await services.presence.updateMyLocation(here);
      expect(server.calls('presence.updateMyLocation')).toHaveLength(2);

      // A trip the server ended by itself is noticed at the next check.
      myTrips = [];
      jest.setSystemTime(Date.now() + 5 * 60_000);
      await services.presence.updateMyLocation(here);
      expect(server.calls('presence.updateMyLocation')).toHaveLength(2);
      expect(server.calls('rides.listMyTrips')).toHaveLength(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('sends "typing" at most every few seconds and "stopped" once', async () => {
    const { server, services } = setup();
    server.on('chat.setTyping', () => ({ data: null }));
    services.chat.setTyping('th1', true);
    services.chat.setTyping('th1', true);
    services.chat.setTyping('th1', false);
    services.chat.setTyping('th1', false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(server.calls('chat.setTyping').map((r) => server.argsOf(r))).toEqual([
      ['th1', true],
      ['th1', false],
    ]);
  });

  it('uploads picked documents first and sends their upload ids', async () => {
    const files: Record<string, Blob> = {
      'file:///a.jpg': new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1])], { type: 'image/jpeg' }),
      'file:///b.jpg': new Blob([new Uint8Array([0xff, 0xd8, 0xff, 2])], { type: 'image/jpeg' }),
    };
    const { server, services } = setup({ readFile: async (uri) => files[uri]! });
    let n = 0;
    server.on('upload', () => ({ data: { uri: `upload:u${++n}` } }));
    server.on('rides.submitVerification', () => ({ data: 'pending' }));
    await services.rides.submitVerification([
      { kind: 'driving_license', uri: 'file:///a.jpg' },
      { kind: 'taxi_permit', uri: 'file:///b.jpg' },
    ]);
    expect(server.argsOf(server.calls('rides.submitVerification')[0]!)).toEqual([
      [
        { kind: 'driving_license', uri: 'upload:u1' },
        { kind: 'taxi_permit', uri: 'upload:u2' },
      ],
    ]);
  });

  it('sends a small picked profile photo as a data URI and refuses a large one', async () => {
    const small = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'image/png' });
    const large = new Blob([new Uint8Array(AVATAR_MAX_BYTES + 1)], { type: 'image/jpeg' });
    const { server, services } = setup({ readFile: async (uri) => (uri.endsWith('small.png') ? small : large) });
    server.on('profile.updateMe', () => ({ data: { id: 'u1' } }));
    await services.profile.updateMe({ displayName: 'Sara', avatarUrl: 'file:///small.png' });
    expect(server.argsOf(server.calls('profile.updateMe')[0]!)).toEqual([{ displayName: 'Sara', avatarUrl: 'data:image/png;base64,AQIDBAU=' }]);

    const error = await errorOf(services.profile.updateMe({ avatarUrl: 'file:///large.jpg' }));
    expect(error.code).toBe('invalid_input');
    expect(error.details).toMatchObject({ field: 'avatarUrl' });
    // Removing the photo and https photos pass through untouched.
    await services.profile.updateMe({ avatarUrl: null });
    expect(server.argsOf(server.calls('profile.updateMe')[1]!)).toEqual([{ avatarUrl: null }]);
  });

  it('sends what the device resizer made, and answers clearly when it fails', async () => {
    const prepareImage = jest.fn(async (uri: string) => {
      if (uri.endsWith('broken.heic')) throw new Error('decoder failed');
      if (uri.endsWith('huge.jpg')) return `data:image/jpeg;base64,${'A'.repeat(AVATAR_MAX_CHARS)}`;
      return 'data:image/jpeg;base64,/9j/AA==';
    });
    const { server, services } = setup({ prepareImage });
    server.on('profile.updateMe', () => ({ data: { id: 'u1' } }));
    await services.profile.updateMe({ avatarUrl: 'file:///photo.jpg' });
    expect(server.argsOf(server.calls('profile.updateMe')[0]!)).toEqual([{ avatarUrl: 'data:image/jpeg;base64,/9j/AA==' }]);

    const unreadable = await errorOf(services.profile.updateMe({ avatarUrl: 'file:///broken.heic' }));
    expect(unreadable.code).toBe('invalid_input');
    expect(unreadable.details).toEqual({ field: 'avatarUrl', issues: ['unreadable'] });
    const tooBig = await errorOf(services.profile.updateMe({ avatarUrl: 'file:///huge.jpg' }));
    expect(tooBig.details).toEqual({ field: 'avatarUrl', issues: ['too_big'] });
    expect(server.calls('profile.updateMe')).toHaveLength(1);
  });
});
