/**
 * Requests of one person at the same time (backend/src/rpc/runner.ts, `authenticate`): they hold a shared advisory
 * lock on the user, an account deletion holds it exclusively. No request may answer `unknown` because of another
 * one, a deletion waits for the requests still running, and a read-only request must not hold a transaction id
 * (which would delay every user's realtime events).
 */
import type { Me } from '@/services/types';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createTestBackend, expectServiceError, type TestBackend, THURSDAY_NOON, waitForLockWaiters } from './harness';

let api: TestBackend;

beforeAll(async () => {
  api = await createTestBackend();
});
afterAll(async () => {
  await api.close();
});
beforeEach(async () => {
  await api.reset();
  api.clock.set(THURSDAY_NOON);
});

type Answer = { ok: true } | { ok: false; code: string };

async function answer(promise: Promise<unknown>): Promise<Answer> {
  try {
    await promise;
    return { ok: true };
  } catch (e) {
    return { ok: false, code: (e as { code?: string }).code ?? 'other' };
  }
}

describe('several requests of one person at the same time', () => {
  it('lets three concurrent profile.updateMe calls all succeed, quickly (no lock waits for another)', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const started = Date.now();
    const answers = await Promise.all(
      ['Sara A', 'Sara B', 'Sara C'].map((displayName) => answer(sara.client.call<Me>('profile.updateMe', { displayName }))),
    );
    expect(answers).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    // The measured failure was 8 s of waiting; healthy runs take tens of milliseconds.
    expect(Date.now() - started).toBeLessThan(1000);
    expect(['Sara A', 'Sara B', 'Sara C']).toContain((await sara.client.call<Me>('profile.getMe')).displayName);
  });

  it('answers updateMe + deleteAccount at the same time without `unknown`, and the account ends deleted', async () => {
    for (let round = 0; round < 4; round += 1) {
      const sara = await api.signUp({ name: `Sara ${round}` });
      const [update, deletion] = await Promise.all([
        answer(sara.client.call('profile.updateMe', { displayName: 'Sara Changed' })),
        answer(sara.client.call('auth.deleteAccount')),
      ]);
      // The update ran before the deletion, or came after it and was signed out; never an internal error.
      expect(update.ok || (!update.ok && update.code === 'unauthorized')).toBe(true);
      expect(deletion).toEqual({ ok: true });
      const [row] = await api.db<{ deleted_at: string | null; display_name: string }[]>`
        select deleted_at, display_name from app.users where id = ${sara.id}::uuid`;
      expect(row.deleted_at).not.toBeNull();
      // Whatever the update wrote was wiped by the deletion.
      expect(row.display_name).toBe('');
      await expectServiceError(sara.client.call('profile.getMe'), 'unauthorized');
    }
  });

  it('answers two deleteAccount calls at the same time: one deletes, the other is signed out, none is `unknown`', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const answers = await Promise.all([answer(sara.client.call('auth.deleteAccount')), answer(sara.client.call('auth.deleteAccount'))]);
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    for (const a of answers) expect(a.ok || (!a.ok && a.code === 'unauthorized')).toBe(true);
    expect(await api.db`select 1 from app.users where id = ${sara.id}::uuid and deleted_at is not null`).toHaveLength(1);
  });

  it('a deletion waits for requests that are already running, and later requests find the session revoked', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    // Its own connection: the test pool has 4, and three requests plus the monitoring query need them.
    const held = postgres(api.config.databaseUrl, { max: 1, onnotice: () => undefined });
    let reading: Promise<unknown> | undefined;
    let deleting: Promise<Answer> | undefined;
    let later: Promise<Answer> | undefined;
    try {
      // Stops getMe after it authenticated (it reads the driver table to build the profile).
      await held`begin`;
      await held`lock table app.drivers in access exclusive mode`;
      reading = sara.client.call('profile.getMe');
      reading.catch(() => undefined);
      await waitForLockWaiters(api.db, 1);
      deleting = answer(sara.client.call('auth.deleteAccount'));
      await waitForLockWaiters(api.db, 2);
      later = answer(sara.client.call('profile.getMe'));
      await waitForLockWaiters(api.db, 3);
      expect(await api.db`select 1 from app.users where id = ${sara.id}::uuid and deleted_at is not null`).toHaveLength(0);
      await held`commit`;
    } finally {
      await held.end();
    }
    expect(((await reading) as Me).id).toBe(sara.id);
    expect(await deleting).toEqual({ ok: true });
    expect(await later).toEqual({ ok: false, code: 'unauthorized' });
  });

  it('a read-only call holds no transaction id while it runs (it cannot delay other users\' events), only a shared user lock', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const held = await api.db.reserve();
    let reading: Promise<unknown> | undefined;
    try {
      await held`begin`;
      await held`lock table app.drivers in access exclusive mode`;
      reading = sara.client.call('profile.getMe');
      reading.catch(() => undefined);
      await waitForLockWaiters(api.db, 1);
      const waiting = await api.db<{ no_xid: boolean; shared_user_lock: boolean }[]>`
        select a.backend_xid is null as no_xid,
               exists (select 1 from pg_locks l where l.pid = a.pid and l.locktype = 'advisory' and l.mode = 'ShareLock' and l.granted) as shared_user_lock
        from pg_stat_activity a
        where a.datname = current_database() and a.wait_event_type = 'Lock' and a.pid <> pg_backend_pid()`;
      expect(waiting).toEqual([{ no_xid: true, shared_user_lock: true }]);
      await held`commit`;
    } finally {
      held.release();
    }
    expect(((await reading) as Me).id).toBe(sara.id);
  });
});
