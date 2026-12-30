import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { CODE_TTL_S, LOCKOUT_S, MAX_CODE_ATTEMPTS, RESEND_S } from './auth';
import { defaultTokenStore, memoryTokenStore } from './context';
import { DEMO_PHONE, DEMO_USER_ID } from './seed-ids';
import { BAGHDAD, expectServiceError, signIn, testBackend, THURSDAY_NOON } from './test-helpers';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

const PHONE = '+9647701234567';
const OTHER = '+9647509876543';

function wrong(code: string): string {
  return code === '000000' ? '111111' : '000000';
}

async function seeded() {
  const backend = testBackend();
  await backend.services.demo?.ensureSeeded?.(BAGHDAD);
  return backend;
}

describe('demo auth', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('sends a 6-digit demo code by WhatsApp first, with a 60 s resend wait and 300 s expiry', async () => {
    const { services } = await seeded();
    const res = await services.auth.requestCode(PHONE);
    expect(res.demoCode).toMatch(/^[0-9]{6}$/);
    expect(res.resendInS).toBe(60);
    expect(RESEND_S).toBe(60);
    expect(res.expiresInS).toBe(CODE_TTL_S);
    expect(CODE_TTL_S).toBe(300);
    expect(res.channel).toBe('whatsapp');
    expect(res.requestId).toBeTruthy();
  });

  it('accepts the number typed with Arabic-Indic digits, spaces, dashes or +964 and keeps it as E.164', async () => {
    const backend = await seeded();
    const { requestId, demoCode } = await backend.services.auth.requestCode('٠٧٧٠ ١٢٣-٤٥٦٧');
    // The code may be typed in Arabic-Indic digits too.
    const arabicCode = (demoCode ?? '').replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)));
    await backend.services.auth.verifyCode(requestId, arabicCode);
    expect((await backend.services.profile.getMe()).phone).toBe(PHONE);
  });

  it('refuses numbers that are not Iraqi mobiles', async () => {
    const { services } = await seeded();
    for (const bad of ['0612345678', '07701', '+1 202 555 0123', '']) {
      const e = await expectServiceError(services.auth.requestCode(bad), 'invalid_input');
      expect(e.details?.field).toBeUndefined();
    }
  });

  it('asks to wait 60 s between codes, but allows one switch to SMS right away', async () => {
    const { services } = await seeded();
    await services.auth.requestCode(PHONE);
    const tooSoon = await expectServiceError(services.auth.requestCode(PHONE), 'rate_limited');
    expect(tooSoon.retryAfterS).toBe(60);

    const sms = await services.auth.requestCode(PHONE, { channel: 'sms' });
    expect(sms.channel).toBe('sms');
    // The switch is a one-off.
    await expectServiceError(services.auth.requestCode(PHONE, { channel: 'whatsapp' }), 'rate_limited');

    jest.advanceTimersByTime(30_000);
    const later = await expectServiceError(services.auth.requestCode(PHONE), 'rate_limited');
    expect(later.retryAfterS).toBe(30);
    jest.advanceTimersByTime(30_000);
    await expect(services.auth.requestCode(PHONE)).resolves.toMatchObject({ resendInS: 60 });
    // Another number is not affected.
    await expect(services.auth.requestCode(OTHER)).resolves.toMatchObject({ channel: 'whatsapp' });
  });

  it('refuses the 6th code request for a number within an hour', async () => {
    const { services } = await seeded();
    for (let i = 0; i < 5; i++) {
      await services.auth.requestCode(PHONE);
      jest.advanceTimersByTime(61_000);
    }
    const sixth = await expectServiceError(services.auth.requestCode(PHONE), 'rate_limited');
    expect(sixth.retryAfterS).toBeGreaterThan(60);
    expect(sixth.retryAfterS).toBeLessThanOrEqual(3600);
    jest.advanceTimersByTime((sixth.retryAfterS ?? 0) * 1000);
    await expect(services.auth.requestCode(PHONE)).resolves.toBeDefined();
  });

  it('counts wrong codes and locks the number for 15 minutes after the 5th', async () => {
    const { services } = await seeded();
    const { requestId, demoCode = '' } = await services.auth.requestCode(PHONE);
    for (let left = MAX_CODE_ATTEMPTS - 1; left >= 1; left--) {
      const e = await expectServiceError(services.auth.verifyCode(requestId, wrong(demoCode)), 'code_invalid');
      expect(e.details?.attemptsLeft).toBe(left);
    }
    const locked = await expectServiceError(services.auth.verifyCode(requestId, wrong(demoCode)), 'too_many_attempts');
    expect(locked.retryAfterS).toBe(LOCKOUT_S);
    expect(LOCKOUT_S).toBe(15 * 60);

    // Even the right code is refused while locked, and so is a new code.
    await expectServiceError(services.auth.verifyCode(requestId, demoCode), 'too_many_attempts');
    jest.advanceTimersByTime(5 * 60_000);
    const stillLocked = await expectServiceError(services.auth.requestCode(PHONE), 'too_many_attempts');
    expect(stillLocked.retryAfterS).toBe(10 * 60);

    // After the lockout a new code works; the old one stays dead.
    jest.advanceTimersByTime(10 * 60_000);
    await expectServiceError(services.auth.verifyCode(requestId, demoCode), 'code_expired');
    const fresh = await services.auth.requestCode(PHONE);
    await expect(services.auth.verifyCode(fresh.requestId, fresh.demoCode ?? '')).resolves.toMatchObject({
      session: expect.objectContaining({ token: expect.any(String) }),
    });
  });

  it('refuses a code older than 300 s', async () => {
    const { services } = await seeded();
    const { requestId, demoCode = '' } = await services.auth.requestCode(PHONE);
    jest.advanceTimersByTime(CODE_TTL_S * 1000 + 1000);
    await expectServiceError(services.auth.verifyCode(requestId, demoCode), 'code_expired');
  });

  it('accepts a code just before it expires', async () => {
    const { services } = await seeded();
    const { requestId, demoCode = '' } = await services.auth.requestCode(PHONE);
    jest.advanceTimersByTime(CODE_TTL_S * 1000 - 1000);
    await expect(services.auth.verifyCode(requestId, demoCode)).resolves.toBeDefined();
  });

  it('only the newest code of a number works', async () => {
    const { services } = await seeded();
    const first = await services.auth.requestCode(PHONE);
    jest.advanceTimersByTime(61_000);
    const second = await services.auth.requestCode(PHONE);
    await expectServiceError(services.auth.verifyCode(first.requestId, first.demoCode ?? ''), 'code_expired');
    await expect(services.auth.verifyCode(second.requestId, second.demoCode ?? '')).resolves.toBeDefined();
    // A code works once.
    await expectServiceError(services.auth.verifyCode(second.requestId, second.demoCode ?? ''), 'code_expired');
  });

  it('refuses malformed codes without spending an attempt', async () => {
    const { services } = await seeded();
    const { requestId, demoCode = '' } = await services.auth.requestCode(PHONE);
    await expectServiceError(services.auth.verifyCode(requestId, '12345'), 'invalid_input');
    await expectServiceError(services.auth.verifyCode(requestId, 'abcdef'), 'invalid_input');
    await expect(services.auth.verifyCode(requestId, ` ${demoCode.slice(0, 3)} ${demoCode.slice(3)} `)).resolves.toBeDefined();
  });

  it('signs in: the first real number takes over the demo world as a new user, and keeps the token only on the device', async () => {
    const tokenStore = memoryTokenStore();
    const backend = testBackend({ tokenStore });
    await backend.services.demo?.ensureSeeded?.(BAGHDAD);
    const { requestId, demoCode = '' } = await backend.services.auth.requestCode(PHONE);
    const { session, isNewUser } = await backend.services.auth.verifyCode(requestId, demoCode);
    expect(isNewUser).toBe(true);
    // The demo bookings and chats are theirs.
    expect(session.userId).toBe(DEMO_USER_ID);
    expect(session.token).toMatch(/^wm_[0-9a-f]{64}$/);
    expect(Date.parse(session.expiresAt)).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect(await tokenStore.get()).toBe(session.token);
    expect(JSON.stringify(backend.ctx.db)).not.toContain(session.token);

    const me = await backend.services.profile.getMe();
    expect(me.phone).toBe(PHONE);
    expect(me.displayName).toBe('');
    expect((await backend.services.rides.listMyBookings()).length).toBe(2);
    await expect(backend.services.auth.getSession()).resolves.toEqual(session);
  });

  it('signs a second number up as its own account', async () => {
    const backend = await seeded();
    await signIn(backend, PHONE);
    await backend.services.profile.updateMe({ displayName: 'Ali Kareem' });
    await backend.services.auth.signOut();
    const other = await signIn(backend, OTHER);
    expect(other.isNewUser).toBe(true);
    expect(other.userId).not.toBe(DEMO_USER_ID);
    expect(await backend.services.rides.listMyBookings()).toEqual([]);
    // Signing in again with the first number is not a new user any more.
    await backend.services.auth.signOut();
    jest.advanceTimersByTime(61_000);
    await expect(signIn(backend, PHONE)).resolves.toEqual({ userId: DEMO_USER_ID, isNewUser: false });
  });

  it('signs the demo phone in as the seeded demo user', async () => {
    const backend = await seeded();
    const { userId, isNewUser } = await signIn(backend, DEMO_PHONE);
    expect(userId).toBe(DEMO_USER_ID);
    expect(isNewUser).toBe(false);
    expect((await backend.services.profile.getMe()).displayName).toBe('Noor Hassan');
  });

  it('signs out: the session is gone and private calls are refused', async () => {
    const tokenStore = memoryTokenStore();
    const backend = testBackend({ tokenStore });
    await backend.services.demo?.ensureSeeded?.(BAGHDAD);
    await signIn(backend, DEMO_PHONE);
    await backend.services.auth.signOut();
    expect(await tokenStore.get()).toBeNull();
    await expect(backend.services.auth.getSession()).resolves.toBeNull();
    await expectServiceError(backend.services.profile.getMe(), 'unauthorized');
    expect(Object.keys(backend.ctx.db.sessions)).toHaveLength(0);
  });

  it('forgets an expired session', async () => {
    const tokenStore = memoryTokenStore();
    const backend = testBackend({ tokenStore });
    await backend.services.demo?.ensureSeeded?.(BAGHDAD);
    await signIn(backend, DEMO_PHONE);
    jest.advanceTimersByTime(31 * 86_400_000);
    await expect(backend.services.auth.getSession()).resolves.toBeNull();
    expect(await tokenStore.get()).toBeNull();
  });

  it('deletes an account and every trace of it', async () => {
    const backend = await seeded();
    await signIn(backend, PHONE); // takes over the demo user
    await backend.services.auth.signOut();
    const { userId } = await signIn(backend, OTHER);
    await backend.services.profile.updateMe({ displayName: 'Rawand Omar' });
    await backend.services.reports.create({ type: 'hazard', subtype: 'hazard_pothole', location: BAGHDAD });
    const thread = await backend.services.chat.openDirectThread('drv-ahmed');
    await backend.services.chat.send(thread.id, { kind: 'text', text: 'Hello', clientId: 'c1' });

    await backend.services.auth.deleteAccount();
    const db = backend.ctx.db;
    expect(db.users[userId]).toBeUndefined();
    expect(Object.values(db.reports).some((r) => r.reporterId === userId)).toBe(false);
    expect(Object.values(db.threads).some((t) => t.participantIds.includes(userId))).toBe(false);
    expect(Object.values(db.messages).some((m) => m.senderId === userId)).toBe(false);
    expect(JSON.stringify(db)).not.toContain(OTHER);
    await expect(backend.services.auth.getSession()).resolves.toBeNull();
    // The number can sign up again from scratch.
    jest.advanceTimersByTime(61_000);
    const again = await signIn(backend, OTHER);
    expect(again.isNewUser).toBe(true);
    expect(again.userId).not.toBe(userId);
  });

  it('deleting the demo user starts a fresh demo world', async () => {
    const backend = await seeded();
    await signIn(backend, PHONE);
    await backend.services.profile.updateMe({ displayName: 'Ali Kareem' });
    await backend.services.auth.deleteAccount();
    await expect(backend.services.auth.getSession()).resolves.toBeNull();
    const me = backend.ctx.db.users[DEMO_USER_ID];
    expect(me.phone).toBe(DEMO_PHONE);
    expect(me.displayName).toBe('Noor Hassan');
    expect(JSON.stringify(backend.ctx.db)).not.toContain(PHONE);
  });
});

describe('session token storage', () => {
  const mocked = SecureStore as jest.Mocked<typeof SecureStore>;

  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  it('keeps the token in SecureStore on native', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const store = defaultTokenStore();
    await store.set('wm_secret');
    expect(mocked.setItemAsync).toHaveBeenCalledWith('axiaway.session-token', 'wm_secret');
    expect(await AsyncStorage.getItem('axiaway.session-token')).toBeNull();
    await store.clear();
    expect(mocked.deleteItemAsync).toHaveBeenCalledWith('axiaway.session-token');
  });

  it('keeps the token in AsyncStorage on web (demo only: there is no SecureStore on web)', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const store = defaultTokenStore();
    await store.set('wm_secret');
    expect(mocked.setItemAsync).not.toHaveBeenCalled();
    expect(await store.get()).toBe('wm_secret');
    await store.clear();
    expect(await store.get()).toBeNull();
  });
});
