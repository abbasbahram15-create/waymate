import type { Session } from '@/services/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { hmacHex } from '../src/core/crypto';
import { createTestBackend, expectServiceError, type TestBackend, THURSDAY_NOON } from './harness';

type CodeAnswer = { requestId: string; expiresInS: number; resendInS: number; channel?: string; demoCode?: string };
type VerifyAnswer = { session: Session; isNewUser: boolean };

let api: TestBackend;

beforeAll(async () => {
  api = await createTestBackend({ env: { REVIEWER_LOGINS: '+9647712345678:246810' } });
});
afterAll(async () => {
  await api.close();
});
beforeEach(async () => {
  await api.reset();
  api.clock.set(THURSDAY_NOON);
});

const anon = () => api.client();

describe('auth.requestCode', () => {
  it('sends a 6-digit code by WhatsApp and never returns it', async () => {
    const phone = api.nextPhone();
    const answer = await anon().call<CodeAnswer>('auth.requestCode', phone);
    expect(answer).toEqual({ requestId: expect.any(String), expiresInS: 300, resendInS: 60, channel: 'whatsapp' });
    expect(answer.demoCode).toBeUndefined();
    expect(api.otp.lastCode(phone)).toMatch(/^[0-9]{6}$/);
  });

  it('accepts local spellings of the number and Arabic-Indic digits', async () => {
    await anon().call('auth.requestCode', '٠٧٧٠ ١٢٣ ٤٥٦٧');
    expect(api.otp.lastCode('+9647701234567')).toMatch(/^[0-9]{6}$/);
  });

  it('rejects numbers that are not Iraqi mobiles', async () => {
    await expectServiceError(anon().call('auth.requestCode', '+12025550123'), 'invalid_input');
    await expectServiceError(anon().call('auth.requestCode', 12345), 'invalid_input');
    await expectServiceError(anon().call('auth.requestCode', '+9647701234567', 'sms'), 'invalid_input');
  });

  it('allows one code per minute, plus one switch of channel', async () => {
    const phone = api.nextPhone();
    await anon().call('auth.requestCode', phone);
    const e = await expectServiceError(anon().call('auth.requestCode', phone), 'rate_limited');
    expect(e.retryAfterS).toBe(60);
    const sms = await anon().call<CodeAnswer>('auth.requestCode', phone, { channel: 'sms' });
    expect(sms.channel).toBe('sms');
    await expectServiceError(anon().call('auth.requestCode', phone, { channel: 'whatsapp' }), 'rate_limited');
    api.clock.advance(60_000);
    await anon().call('auth.requestCode', phone);
  });

  it('allows 5 codes per hour per number', async () => {
    const phone = api.nextPhone();
    for (let i = 0; i < 5; i += 1) {
      await anon().call('auth.requestCode', phone);
      api.clock.advance(61_000);
    }
    const e = await expectServiceError(anon().call('auth.requestCode', phone), 'rate_limited');
    expect(e.retryAfterS).toBeGreaterThan(60);
  });

  it('limits codes per IP address across numbers', async () => {
    for (let i = 0; i < 30; i += 1) await anon().call('auth.requestCode', api.nextPhone());
    await expectServiceError(anon().call('auth.requestCode', api.nextPhone()), 'rate_limited');
  });

  it('withdraws a code that could not be delivered, so it is useless and the person can ask again at once', async () => {
    const phone = api.nextPhone();
    api.otp.failing = true;
    let requestId: string;
    try {
      // The answer does not wait for the provider, so it is the normal one; the failure shows up afterwards.
      ({ requestId } = await anon().call<CodeAnswer>('auth.requestCode', phone));
      await api.deps.background.idle();
    } finally {
      api.otp.failing = false;
    }
    expect(api.otp.lastCode(phone)).toBeNull();
    // Whatever was typed, the stored code can no longer be used.
    await expectServiceError(anon().call('auth.verifyCode', requestId, '123456'), 'code_expired');
    const [row] = await api.db<{ replaced_at: string | null }[]>`select replaced_at from app.otp_requests where id = ${requestId}::uuid`;
    expect(row.replaced_at).not.toBeNull();
    // No resend wait was left behind: the same instant, a new request works and delivers a code.
    await anon().call('auth.requestCode', phone);
    await api.deps.background.idle();
    expect(api.otp.lastCode(phone)).toMatch(/^[0-9]{6}$/);
    // The hourly count still includes the failed one (a failing provider is no way round the limit).
    expect(await api.db`select 1 from app.rate_hits where key like 'otp:hour:%'`).toHaveLength(2);
  });

  it('answers at once, without waiting for the provider, and keeps the stored channel up to date', async () => {
    const phone = api.nextPhone();
    const real = api.otp.send.bind(api.otp);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    api.otp.send = async (message) => {
      await gate;
      await real(message);
      return { channel: 'sms' };
    };
    try {
      const answer = await anon().call<CodeAnswer>('auth.requestCode', phone);
      expect(answer.channel).toBe('whatsapp');
      // The provider is still busy: nothing was delivered yet, and no database transaction is held open for it.
      expect(api.otp.lastCode(phone)).toBeNull();
      expect(await api.db`select 1 from pg_stat_activity where datname = current_database() and state = 'idle in transaction'`).toHaveLength(0);
      release();
      await api.deps.background.idle();
    } finally {
      release();
      api.otp.send = real;
    }
    expect(api.otp.lastCode(phone)).toMatch(/^[0-9]{6}$/);
    expect(await api.db`select 1 from app.otp_requests where phone_e164 = ${phone} and channel = 'sms'`).toHaveLength(1);
  });

  it('pauses sign-ups of new numbers with the kill switch, without telling them from members', async () => {
    const member = await api.signUp({ name: 'Member' });
    await api.db`update app.app_config set value = 'false'::jsonb where key = 'signups_enabled'`;
    try {
      const sent = api.otp.sent.length;
      // A number without an account gets the normal answer, but nothing is sent.
      const unknown = api.nextPhone();
      const answer = await anon().call<CodeAnswer>('auth.requestCode', unknown);
      expect(Object.keys(answer).sort()).toEqual(['channel', 'expiresInS', 'requestId', 'resendInS']);
      expect(answer).toMatchObject({ expiresInS: 300, resendInS: 60, channel: 'whatsapp' });
      await api.deps.background.idle();
      expect(api.otp.sent.length).toBe(sent);
      expect(api.otp.lastCode(unknown)).toBeNull();
      // The same rate limits apply as for members: the resend wait and the hourly count are kept.
      const limited = await expectServiceError(anon().call('auth.requestCode', unknown), 'rate_limited');
      expect(limited.retryAfterS).toBe(60);
      for (let i = 0; i < 4; i += 1) {
        api.clock.advance(61_000);
        await anon().call('auth.requestCode', unknown);
      }
      api.clock.advance(61_000);
      await expectServiceError(anon().call('auth.requestCode', unknown), 'rate_limited');

      // A member is answered the same way, and gets their code.
      api.clock.advance(3_600_000);
      const asMember = await anon().call<CodeAnswer>('auth.requestCode', member.phone);
      expect(Object.keys(asMember).sort()).toEqual(Object.keys(answer).sort());
      // Same shape, same values (only the request id differs): the answer says nothing about membership.
      expect({ ...asMember, requestId: '' }).toEqual({ ...answer, requestId: '' });
      await api.deps.background.idle();
      expect(api.otp.sent.length).toBe(sent + 1);
      expect(api.otp.lastCode(member.phone)).toMatch(/^[0-9]{6}$/);

      // Even with the right code a new number cannot sign up while sign-ups are paused.
      api.clock.advance(3_600_000);
      const { requestId } = await anon().call<CodeAnswer>('auth.requestCode', unknown);
      const known = '123456';
      await api.db`
        update app.otp_requests set code_hash = ${await hmacHex(api.config.pepper, `otp:${requestId}:${known}`)}
        where id = ${requestId}`;
      const refused = await expectServiceError(anon().call('auth.verifyCode', requestId, known), 'forbidden');
      expect(refused.details).toMatchObject({ paused: 'signups_enabled' });
      expect(await api.db`select 1 from app.users where phone_e164 = ${unknown}`).toHaveLength(0);
    } finally {
      await api.db`update app.app_config set value = 'true'::jsonb where key = 'signups_enabled'`;
    }
  });
});

describe('auth.requestCode during a sign-up pause', () => {
  it('answers members and non-members alike without waiting for the provider (no timing difference to measure)', async () => {
    const member = await api.signUp({ name: 'Member' });
    await api.db`update app.app_config set value = 'false'::jsonb where key = 'signups_enabled'`;
    const real = api.otp.send.bind(api.otp);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // A provider that never answers until we say so: a request that waited for it would hang here.
    api.otp.send = async (message) => {
      await gate;
      return real(message);
    };
    try {
      const sent = api.otp.sent.length;
      const stranger = await anon().call<CodeAnswer>('auth.requestCode', api.nextPhone());
      const asMember = await anon().call<CodeAnswer>('auth.requestCode', member.phone);
      expect({ ...asMember, requestId: '' }).toEqual({ ...stranger, requestId: '' });
      // Only the member's code is on its way; the stranger's request stores a code that verifyCode will refuse.
      expect(api.otp.sent.length).toBe(sent);
      release();
      await api.deps.background.idle();
      expect(api.otp.sent.length).toBe(sent + 1);
      expect(api.otp.sent[sent].phone).toBe(member.phone);
    } finally {
      release();
      api.otp.send = real;
      await api.db`update app.app_config set value = 'true'::jsonb where key = 'signups_enabled'`;
    }
  });
});

describe('auth.verifyCode', () => {
  async function codeFor(phone: string) {
    const { requestId } = await anon().call<CodeAnswer>('auth.requestCode', phone);
    return { requestId, code: api.otp.lastCode(phone) as string };
  }

  it('signs a new number up and starts a session', async () => {
    const phone = api.nextPhone();
    const { requestId, code } = await codeFor(phone);
    const { session, isNewUser } = await anon().call<VerifyAnswer>('auth.verifyCode', requestId, code);
    expect(isNewUser).toBe(true);
    expect(session.token.length).toBeGreaterThanOrEqual(40);
    expect(Date.parse(session.expiresAt) - api.clock.now()).toBe(60 * 86_400_000);
    const again = await api.client(session.token).call<Session>('auth.getSession');
    expect(again).toEqual(session);
    // Stored hashed: neither the token nor the code is in the database.
    const [row] = await api.db<{ token_hash: string }[]>`select token_hash from app.sessions`;
    expect(row.token_hash).not.toContain(session.token);
    const codes = await api.db<{ code_hash: string }[]>`select code_hash from app.otp_requests`;
    expect(codes.every((c) => !c.code_hash.includes(code))).toBe(true);
  });

  it('finds the same account on the next sign-in', async () => {
    const phone = api.nextPhone();
    const first = await codeFor(phone);
    const a = await anon().call<VerifyAnswer>('auth.verifyCode', first.requestId, first.code);
    api.clock.advance(61_000);
    const second = await codeFor(phone);
    const b = await anon().call<VerifyAnswer>('auth.verifyCode', second.requestId, second.code);
    expect(b.session.userId).toBe(a.session.userId);
    expect(b.session.token).not.toBe(a.session.token);
  });

  it('counts wrong codes and locks the number for 15 minutes after 5', async () => {
    const phone = api.nextPhone();
    const { requestId, code } = await codeFor(phone);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let left = 4; left >= 1; left -= 1) {
      const e = await expectServiceError(anon().call('auth.verifyCode', requestId, wrong), 'code_invalid');
      expect(e.details?.attemptsLeft).toBe(left);
    }
    const locked = await expectServiceError(anon().call('auth.verifyCode', requestId, wrong), 'too_many_attempts');
    expect(locked.retryAfterS).toBe(900);
    // During the lockout even the right code, and new codes, say how long to wait.
    api.clock.advance(60_000);
    const stillLocked = await expectServiceError(anon().call('auth.verifyCode', requestId, code), 'too_many_attempts');
    expect(stillLocked.retryAfterS).toBe(840);
    await expectServiceError(anon().call('auth.requestCode', phone), 'too_many_attempts');
    api.clock.advance(15 * 60_000);
    const next = await codeFor(phone);
    await anon().call<VerifyAnswer>('auth.verifyCode', next.requestId, next.code);
  });

  it('counts wrong codes per number too: asking for a new code does not give a fresh set of guesses', async () => {
    const phone = api.nextPhone();
    const first = await codeFor(phone);
    const wrong = first.code === '000000' ? '111111' : '000000';
    for (let left = 4; left >= 1; left -= 1) {
      const e = await expectServiceError(anon().call('auth.verifyCode', first.requestId, wrong), 'code_invalid');
      expect(e.details?.attemptsLeft).toBe(left);
    }
    // 4 wrong guesses, then a new code (its own count starts at 0): the 5th wrong guess of the number locks it.
    api.clock.advance(61_000);
    const second = await codeFor(phone);
    const wrongAgain = second.code === wrong ? '222222' : wrong;
    const locked = await expectServiceError(anon().call('auth.verifyCode', second.requestId, wrongAgain), 'too_many_attempts');
    expect(locked.retryAfterS).toBe(900);
    const [lock] = await api.db<{ locked_until: string }[]>`select locked_until from app.otp_lockouts`;
    expect(Date.parse(lock.locked_until)).toBe(api.clock.now() + 900_000);
    // The wrong guesses were kept although the calls failed; the right code and new codes wait for the lockout.
    expect(await api.db`select 1 from app.rate_hits where key like 'otp:wrong:%'`).toHaveLength(5);
    api.clock.advance(60_000);
    const refused = await expectServiceError(anon().call('auth.verifyCode', second.requestId, second.code), 'too_many_attempts');
    expect(refused.retryAfterS).toBe(840);
    await expectServiceError(anon().call('auth.requestCode', phone), 'too_many_attempts');
    api.clock.advance(15 * 60_000);
    const third = await codeFor(phone);
    await anon().call<VerifyAnswer>('auth.verifyCode', third.requestId, third.code);
  });

  it('forgets old wrong guesses after 15 minutes', async () => {
    const phone = api.nextPhone();
    const first = await codeFor(phone);
    const wrong = first.code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i += 1) await expectServiceError(anon().call('auth.verifyCode', first.requestId, wrong), 'code_invalid');
    api.clock.advance(16 * 60_000);
    const second = await codeFor(phone);
    // The 4 old guesses left the window: this is the 1st of a new count, not the 5th.
    const wrongAgain = second.code === wrong ? '222222' : wrong;
    await expectServiceError(anon().call('auth.verifyCode', second.requestId, wrongAgain), 'code_invalid');
    await anon().call<VerifyAnswer>('auth.verifyCode', second.requestId, second.code);
  });

  it('accepts only the newest code, within 5 minutes, once', async () => {
    const phone = api.nextPhone();
    const old = await codeFor(phone);
    api.clock.advance(61_000);
    const fresh = await codeFor(phone);
    await expectServiceError(anon().call('auth.verifyCode', old.requestId, old.code), 'code_expired');
    api.clock.advance(301_000);
    await expectServiceError(anon().call('auth.verifyCode', fresh.requestId, fresh.code), 'code_expired');

    api.clock.advance(61_000);
    const third = await codeFor(phone);
    await anon().call('auth.verifyCode', third.requestId, third.code);
    await expectServiceError(anon().call('auth.verifyCode', third.requestId, third.code), 'code_expired');
  });

  it('answers unknown requests as expired and malformed input as invalid', async () => {
    await expectServiceError(anon().call('auth.verifyCode', 'not-a-request', '123456'), 'code_expired');
    await expectServiceError(
      anon().call('auth.verifyCode', '6f1d1c1e-8a7b-4c2d-9e0f-123456789abc', '123456'),
      'code_expired',
    );
    await expectServiceError(anon().call('auth.verifyCode', 'x', '12'), 'invalid_input');
  });

  it('lets only one of two simultaneous verifications through', async () => {
    const { requestId, code } = await codeFor(api.nextPhone());
    const results = await Promise.allSettled([
      anon().call('auth.verifyCode', requestId, code),
      anon().call('auth.verifyCode', requestId, code),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('signs store reviewers in with their fixed code without sending anything', async () => {
    const sent = api.otp.sent.length;
    const { requestId } = await anon().call<CodeAnswer>('auth.requestCode', '+9647712345678');
    expect(api.otp.sent.length).toBe(sent);
    await anon().call<VerifyAnswer>('auth.verifyCode', requestId, '246810');
  });
});

describe('sessions', () => {
  async function signIn() {
    const phone = api.nextPhone();
    const { requestId } = await anon().call<CodeAnswer>('auth.requestCode', phone);
    return anon().call<VerifyAnswer>('auth.verifyCode', requestId, api.otp.lastCode(phone));
  }

  it('slide while used and end after 60 days without use', async () => {
    const { session } = await signIn();
    api.clock.advance(59 * 86_400_000);
    const used = await api.client(session.token).call<Session>('auth.getSession');
    expect(Date.parse(used.expiresAt)).toBe(api.clock.now() + 60 * 86_400_000);
    api.clock.advance(61 * 86_400_000);
    expect(await api.client(session.token).call('auth.getSession')).toBeNull();
  });

  it('end with sign-out', async () => {
    const { session } = await signIn();
    const client = api.client(session.token);
    await client.call('auth.signOut');
    expect(await client.call('auth.getSession')).toBeNull();
    await expectServiceError(client.call('auth.deleteAccount'), 'unauthorized');
  });

  it('ignore garbage tokens', async () => {
    expect(await api.client('garbage token').call('auth.getSession')).toBeNull();
    expect(await api.client('x'.repeat(43)).call('auth.getSession')).toBeNull();
  });
});

describe('http', () => {
  it('answers health checks', async () => {
    const response = await api.fetch('/v1/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { ok: true } });
  });

  it('maps errors to statuses and never leaks internals', async () => {
    const unknown = await anon().raw('nope.nothing', { args: [] });
    expect(unknown.status).toBe(404);
    const unauthorized = await anon().raw('auth.deleteAccount', { args: [] });
    expect(unauthorized.status).toBe(401);
    expect(await unauthorized.json()).toEqual({ error: { code: 'unauthorized', message: 'Sign in first' } });
    const badArgs = await anon().raw('auth.requestCode', { args: 'x' });
    expect(badArgs.status).toBe(400);
    const notJson = await api.fetch('/v1/rpc/auth.getSession', { method: 'POST', body: 'x', headers: { 'content-type': 'text/plain' } });
    expect(notJson.status).toBe(415);
    const tooBig = await anon().raw('auth.requestCode', { args: ['x'.repeat(1_100_000)] });
    expect(tooBig.status).toBe(413);
    const limited = await (async () => {
      const phone = api.nextPhone();
      await anon().call('auth.requestCode', phone);
      return anon().raw('auth.requestCode', { args: [phone] });
    })();
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('60');
  });

  it('serves the cleanup job only with the secret', async () => {
    const denied = await api.fetch('/v1/cron/cleanup', { method: 'POST' });
    expect(denied.status).toBe(403);
    const ok = await api.fetch('/v1/cron/cleanup', { method: 'POST', headers: { 'x-cron-secret': 'test-cron-secret-0123456789' } });
    expect(ok.status).toBe(200);
  });
});
