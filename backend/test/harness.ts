/**
 * An API server for one test file: its own database (cloned from the migrated template), the real HTTP
 * handler called in-process, a test clock, and an OTP sender that keeps codes in memory.
 *
 *   const api = await createTestBackend();
 *   const sara = await api.signUp({ name: 'Sara' });
 *   const me = await sara.client.call<Me>('profile.getMe');
 */
import postgres from 'postgres';
import { inject } from 'vitest';

import { ServiceError } from '@/services/contracts';
import type { LanguageCode, Me, Session } from '@/services/types';

import { loadConfig, type ServerConfig } from '../src/config';
import { createBackgroundTasks, type ServerDeps } from '../src/core/context';
import { randomToken } from '../src/core/crypto';
import { memoryDocumentStore } from '../src/core/documents';
import { silentLogger } from '../src/core/logger';
import { TestOtpSender } from '../src/core/otp-sender';
import { createDb, type Db } from '../src/db/client';
import { type ApiHandler, createApiHandler } from '../src/http/handler';
import { createRegistry } from '../src/services';
import { ADMIN_URL, urlFor } from './db-urls';

/** Thursday 10 December 2026, 12:00 in Baghdad (same start as the demo backend's tests). */
export const THURSDAY_NOON = '2026-12-10T09:00:00.000Z';
export const BAGHDAD = { latitude: 33.3287, longitude: 44.4209 };
export const KARRADA = { latitude: 33.2983, longitude: 44.4209 };
export const MANSOUR = { latitude: 33.3175, longitude: 44.3391 };

export interface TestClock {
  now(): number;
  iso(): string;
  set(iso: string | number): void;
  advance(ms: number): void;
}

export interface CallOptions {
  idempotencyKey?: string;
  lang?: LanguageCode;
  headers?: Record<string, string>;
}

export interface TestClient {
  token: string | null;
  lang: LanguageCode;
  /** Calls `<service>.<method>`; resolves with `data` or rejects with the `ServiceError` the server sent. */
  call<T = unknown>(method: string, ...args: unknown[]): Promise<T>;
  /** Same, with headers such as an Idempotency-Key. */
  callWith<T = unknown>(opts: CallOptions, method: string, ...args: unknown[]): Promise<T>;
  /** Raw HTTP response of an RPC. */
  raw(method: string, body: unknown, headers?: Record<string, string>): Promise<Response>;
  upload(bytes: Uint8Array): Promise<{ uri: string }>;
  /** A copy that speaks another language. */
  withLang(lang: LanguageCode): TestClient;
}

export interface TestUser {
  id: string;
  phone: string;
  name: string;
  token: string;
  client: TestClient;
}

export interface TestBackend {
  handler: ApiHandler;
  db: Db;
  deps: ServerDeps;
  config: ServerConfig;
  otp: TestOtpSender;
  clock: TestClock;
  /** A client (signed in when `token` is given). */
  client(token?: string | null, lang?: LanguageCode): TestClient;
  /** A fresh valid Iraqi mobile number. */
  nextPhone(): string;
  /** Signs a new user up (code by "WhatsApp", name set unless `name: ''`). */
  signUp(opts?: { name?: string; phone?: string; lang?: LanguageCode }): Promise<TestUser>;
  /** HTTP request to any path of the API (`remoteAddr`: the socket address the server sees, default 10.0.0.1). */
  fetch(path: string, init?: RequestInit, remoteAddr?: string): Promise<Response>;
  /** Empties every table (fast reset between tests that need a clean world). */
  reset(): Promise<void>;
  close(): Promise<void>;
}

async function cloneTemplate(name: string, template: string): Promise<void> {
  const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => undefined });
  try {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await admin.unsafe(`create database "${name}" template "${template}"`);
        return;
      } catch (e) {
        // Another file is cloning the template at this moment.
        if ((e as { code?: string }).code === '55006' && attempt < 40) {
          await new Promise((r) => setTimeout(r, 50 + Math.random() * 100));
          continue;
        }
        throw e;
      }
    }
  } finally {
    await admin.end();
  }
}

async function dropDatabase(name: string): Promise<void> {
  const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => undefined });
  try {
    await admin.unsafe(`drop database if exists "${name}" with (force)`);
  } finally {
    await admin.end();
  }
}

function toServiceError(body: unknown, status: number): ServiceError {
  const error = (body as { error?: { code?: string; message?: string; retryAfterS?: number; details?: Record<string, unknown> } })
    ?.error;
  if (!error?.code) return new ServiceError('unknown', `HTTP ${status}`);
  return new ServiceError(error.code as ServiceError['code'], error.message, {
    retryAfterS: error.retryAfterS,
    details: error.details,
  });
}

export async function createTestBackend(opts: { env?: Record<string, string> } = {}): Promise<TestBackend> {
  const names = inject('testDb');
  const dbName = `${names.filePrefix}${randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;
  await cloneTemplate(dbName, names.template);
  const url = urlFor(dbName);
  const config = loadConfig({
    DATABASE_URL: url,
    AXIAWAY_TEST_MODE: '1',
    CRON_SECRET: 'test-cron-secret-0123456789',
    PUBLIC_URL: 'http://api.test',
    ...opts.env,
  });
  const db = createDb(url, { max: 4, idleTimeoutS: 5 });
  const otp = new TestOtpSender();
  const deps: ServerDeps = {
    db,
    config,
    otp,
    documents: memoryDocumentStore(),
    logger: silentLogger,
    background: createBackgroundTasks(silentLogger),
  };
  const handler = createApiHandler({ deps, registry: createRegistry() });

  let nowMs = Date.parse(THURSDAY_NOON);
  const clock: TestClock = {
    now: () => nowMs,
    iso: () => new Date(nowMs).toISOString(),
    set: (value) => {
      nowMs = typeof value === 'number' ? value : Date.parse(value);
    },
    advance: (ms) => {
      nowMs += ms;
    },
  };

  const fetchApi = (path: string, init: RequestInit = {}, remoteAddr = '10.0.0.1') => {
    const headers = new Headers(init.headers);
    if (!headers.has('x-axiaway-test-now')) headers.set('x-axiaway-test-now', clock.iso());
    return handler(new Request(`http://api.test${path}`, { ...init, headers }), { remoteAddr });
  };

  const makeClient = (token: string | null = null, lang: LanguageCode = 'en'): TestClient => {
    const raw = (method: string, body: unknown, headers: Record<string, string> = {}) =>
      fetchApi(`/v1/rpc/${method}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-axiaway-lang': lang,
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
        body: JSON.stringify(body),
      });
    const callWith = async <T,>(o: CallOptions, method: string, ...args: unknown[]): Promise<T> => {
      const headers: Record<string, string> = { ...o.headers };
      if (o.idempotencyKey) headers['idempotency-key'] = o.idempotencyKey;
      if (o.lang) headers['x-axiaway-lang'] = o.lang;
      const response = await raw(method, { args }, headers);
      const body = (await response.json()) as { data?: T };
      if (!response.ok) throw toServiceError(body, response.status);
      return body.data as T;
    };
    return {
      token,
      lang,
      raw,
      call: (method, ...args) => callWith({}, method, ...args),
      callWith,
      async upload(bytes) {
        const response = await fetchApi('/v1/upload', {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
          body: new Uint8Array(bytes),
        });
        const body = (await response.json()) as { data?: { uri: string } };
        if (!response.ok) throw toServiceError(body, response.status);
        return body.data as { uri: string };
      },
      withLang: (next) => makeClient(token, next),
    };
  };

  let phoneCounter = 0;
  const nextPhone = () => {
    phoneCounter += 1;
    return `+96477${String(phoneCounter).padStart(8, '0')}`;
  };

  return {
    handler,
    db,
    deps,
    config,
    otp,
    clock,
    client: makeClient,
    nextPhone,
    fetch: fetchApi,
    async signUp(o = {}) {
      const phone = o.phone ?? nextPhone();
      const lang = o.lang ?? 'en';
      const anon = makeClient(null, lang);
      const { requestId } = await anon.call<{ requestId: string }>('auth.requestCode', phone);
      // The code is sent in the background after the answer; a code that could not be sent is withdrawn there.
      await deps.background.idle();
      const code = otp.lastCode(phone);
      if (!code) throw new Error('no code sent');
      const { session } = await anon.call<{ session: Session }>('auth.verifyCode', requestId, code);
      const client = makeClient(session.token, lang);
      const name = o.name ?? 'Sara Ahmed';
      if (name) await client.call<Me>('profile.updateMe', { displayName: name });
      // A sign-up takes a minute of the clock, so rate limits of the next one start fresh.
      clock.advance(61_000);
      return { id: session.userId, phone, name, token: session.token, client };
    },
    async reset() {
      // A send that is still failing would invalidate rows of the world that is about to be emptied.
      await deps.background.idle();
      const response = await fetchApi('/v1/test/reset', { method: 'POST' });
      if (!response.ok) throw new Error(`reset failed: ${response.status}`);
    },
    async close() {
      await deps.background.idle();
      await db.end({ timeout: 5 });
      await dropDatabase(dbName);
    },
  };
}

/** Asserts that `promise` rejects with a ServiceError of `code`; returns it for more checks. */
/**
 * Waits until every stored realtime event can be polled. A poll returns only events of transactions older than
 * the oldest one still running anywhere on the Postgres server (src/services/realtime.ts), and test files run in
 * parallel on one server, so another file's open transaction can hold an event back for a moment. Call it after
 * the writes a test wants to see and before polling (and before taking a start cursor).
 */
export async function eventsSettled(db: Db): Promise<void> {
  for (let attempt = 0; attempt < 250; attempt += 1) {
    const [row] = await db<{ ok: boolean }[]>`
      select pg_snapshot_xmin(pg_current_snapshot()) > coalesce((select max(xid) from app.user_events), '0'::xid8) as ok`;
    if (row?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('stored events never settled');
}

/**
 * Waits until `count` requests of this test's database are blocked on a lock (so a test can add its next step
 * only once the request under test really waits; it would otherwise race). Other test files use other databases.
 */
export async function waitForLockWaiters(db: Db, count: number): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const [row] = await db<{ n: number }[]>`
      select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
    if (row && row.n >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`fewer than ${count} requests are waiting for a lock`);
}

export async function expectServiceError(promise: Promise<unknown>, code: ServiceError['code']): Promise<ServiceError> {
  try {
    await promise;
  } catch (e) {
    if (e instanceof ServiceError && e.code === code) return e;
    throw new Error(`expected ServiceError(${code}), got ${e instanceof ServiceError ? `ServiceError(${e.code}: ${e.message})` : String(e)}`);
  }
  throw new Error(`expected ServiceError(${code}), but it resolved`);
}
