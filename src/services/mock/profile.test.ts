import { LIMITS } from '@/utils/validation';

import type { Place } from '../types';
import { DEMO_PHONE, SEED_IDS } from './seed-ids';
import { BAGHDAD, expectServiceError, pathsEndingWith, recordEvents, signedInBackend, testBackend, THURSDAY_NOON } from './test-helpers';

const { ahmed: AHMED, karwan: KARWAN } = SEED_IDS.drivers;

const HOME: Place = {
  id: 'pin-home',
  name: '  My   home ',
  location: { latitude: 33.3001, longitude: 44.4102 },
  kind: 'pin',
};

describe('demo profile, blocking and user reports', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows my phone number only to me', async () => {
    const { backend, me } = await signedInBackend();
    const mine = await backend.services.profile.getMe();
    expect(mine).toMatchObject({ id: me, phone: DEMO_PHONE, hasDriverProfile: false });
    const publicMe = await backend.services.profile.getPublicProfile(me);
    expect(pathsEndingWith(publicMe, ['phone'])).toEqual([]);
    const ahmed = await backend.services.profile.getPublicProfile(AHMED);
    expect(ahmed).toMatchObject({ id: AHMED, isDriver: true, driverVerified: true });
    expect(JSON.stringify(ahmed)).not.toContain('+964');
    await expectServiceError(backend.services.profile.getPublicProfile('usr-nobody'), 'not_found');

    await backend.services.auth.signOut();
    await expectServiceError(backend.services.profile.getMe(), 'unauthorized');
  });

  it('updates my profile with sanitised, capped values', async () => {
    const { backend } = await signedInBackend();
    const { events } = recordEvents(backend);
    // The same name keeps its spellings in other scripts; a new name drops them.
    let me = await backend.services.profile.updateMe({ displayName: '  Noor \u202E  Hassan\u0007 ' });
    expect(me.displayName).toBe('Noor Hassan');
    expect(me.altNames).toEqual({ ar: '\u0646\u0648\u0631 \u062D\u0633\u0646', ckb: '\u0646\u0648\u0648\u0631 \u062D\u06D5\u0633\u06D5\u0646' });
    me = await backend.services.profile.updateMe({ displayName: 'Noor Ali' });
    expect(me.altNames).toBeUndefined();
    expect(events.filter((e) => e.type === 'me.updated')).toHaveLength(2);

    me = await backend.services.profile.updateMe({ displayName: 'x'.repeat(60), languages: ['ar', 'ar', 'ckb'] });
    expect(me.displayName).toHaveLength(LIMITS.nameMax);
    expect(me.languages).toEqual(['ar', 'ckb']);

    me = await backend.services.profile.updateMe({ homePlace: HOME, altNames: { ar: 'نور', ckb: 'نوور' } });
    expect(me.homePlace).toMatchObject({ name: 'My home', kind: 'home', location: HOME.location });
    expect(me.altNames).toEqual({ ar: 'نور', ckb: 'نوور' });
    me = await backend.services.profile.updateMe({ homePlace: null });
    expect(me.homePlace).toBeUndefined();

    const short = await expectServiceError(backend.services.profile.updateMe({ displayName: ' N ' }), 'invalid_input');
    expect(short.details).toMatchObject({ field: 'displayName' });
    await expectServiceError(backend.services.profile.updateMe({ languages: [] }), 'invalid_input');
    await expectServiceError(backend.services.profile.updateMe({ avatarUrl: 'javascript:alert(1)' }), 'invalid_input');
    await expectServiceError(
      backend.services.profile.updateMe({ workPlace: { ...HOME, location: { latitude: 33.3, longitude: 181 } } }),
      'invalid_input',
    );
  });

  it('blocks and unblocks people, never myself', async () => {
    const { backend, me } = await signedInBackend();
    await backend.services.profile.block(AHMED);
    await backend.services.profile.block(AHMED);
    expect((await backend.services.profile.listBlocked()).map((p) => p.id)).toEqual([AHMED]);
    // Their trips are hidden from me.
    const drivers = await backend.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 20_000 });
    expect(drivers.map((d) => d.driver.userId)).not.toContain(AHMED);

    const self = await expectServiceError(backend.services.profile.block(me), 'invalid_input');
    expect(self.details).toMatchObject({ field: 'userId' });
    await expectServiceError(backend.services.profile.block('usr-nobody'), 'not_found');

    await backend.services.profile.unblock(AHMED);
    await backend.services.profile.unblock(KARWAN);
    expect(await backend.services.profile.listBlocked()).toEqual([]);
    const again = await backend.services.rides.listNearbyDrivers({ center: BAGHDAD, radiusM: 20_000 });
    expect(again.map((d) => d.driver.userId)).toContain(AHMED);
  });

  it('takes up to 10 user reports an hour, with a reason and sanitised details', async () => {
    const { backend, me } = await signedInBackend();
    await backend.services.profile.reportUser(AHMED, 'unsafe_driving', `  Drove   fast\u202E${'!'.repeat(600)}`);
    const [first] = backend.ctx.db.userReports;
    expect(first).toMatchObject({ reporterId: me, userId: AHMED, reason: 'unsafe_driving' });
    expect(first.details?.startsWith('Drove fast!')).toBe(true);
    expect(first.details).toHaveLength(LIMITS.reportDetails);

    const reason = await expectServiceError(
      backend.services.profile.reportUser(AHMED, 'rude' as 'other'),
      'invalid_input',
    );
    expect(reason.details).toMatchObject({ field: 'reason' });
    await expectServiceError(backend.services.profile.reportUser(me, 'other'), 'invalid_input');
    await expectServiceError(backend.services.profile.reportUser('usr-nobody', 'other'), 'not_found');

    for (let i = 1; i < 10; i++) await backend.services.profile.reportUser(KARWAN, 'other');
    const limited = await expectServiceError(backend.services.profile.reportUser(KARWAN, 'scam'), 'rate_limited');
    expect(limited.retryAfterS).toBe(3600);
    expect(backend.ctx.db.userReports).toHaveLength(10);
    jest.advanceTimersByTime(3_600_000);
    await backend.services.profile.reportUser(KARWAN, 'scam');
    expect(backend.ctx.db.userReports).toHaveLength(11);
  });

  it('needs a signed-in user to block or report', async () => {
    const backend = testBackend();
    await expectServiceError(backend.services.profile.block(AHMED), 'unauthorized');
    await expectServiceError(backend.services.profile.listBlocked(), 'unauthorized');
    await expectServiceError(backend.services.profile.reportUser(AHMED, 'other'), 'unauthorized');
    await expectServiceError(backend.services.profile.updateMe({ displayName: 'Noor' }), 'unauthorized');
  });
});
