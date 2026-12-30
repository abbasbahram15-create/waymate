/**
 * The HTTP edge (backend/src/http): which address a request counts as coming from behind a proxy, malformed
 * paths, uploads from signed-out callers, server timeouts, and the settings in src/config.ts.
 */
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { LIMITS } from '@/utils/validation';

import { loadConfig } from '../src/config';
import { hmacHex } from '../src/core/crypto';
import { createNodeServer, SERVER_TIMEOUTS } from '../src/http/node-adapter';
import { createTestBackend, expectServiceError, type TestBackend, THURSDAY_NOON } from './harness';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const BASE_ENV = { DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/x', AXIAWAY_PEPPER: 'p'.repeat(40) };

let api: TestBackend;
let twoHops: TestBackend;

beforeAll(async () => {
  api = await createTestBackend({ env: { TRUST_PROXY: '1' } });
  twoHops = await createTestBackend({ env: { TRUST_PROXY: '1', TRUST_PROXY_HOPS: '2' } });
});
afterAll(async () => {
  await api?.close();
  await twoHops?.close();
});
beforeEach(async () => {
  for (const backend of [api, twoHops]) {
    await backend.reset();
    backend.clock.set(THURSDAY_NOON);
  }
});

/** `auth.requestCode` for a new number, as seen from socket address `remote` with these headers. */
async function requestCode(backend: TestBackend, remote: string, headers: Record<string, string> = {}): Promise<Response> {
  return backend.fetch(
    '/v1/rpc/auth.requestCode',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ args: [backend.nextPhone()] }),
    },
    remote,
  );
}

/** The address hashes the per-address login limit has counted so far. */
async function ipKeys(backend: TestBackend): Promise<string[]> {
  const rows = await backend.db<{ key: string }[]>`select distinct key from app.rate_hits where key like 'otp:ip:%' order by 1`;
  return rows.map((r) => r.key);
}

const keyOf = async (backend: TestBackend, ip: string) => `otp:ip:${await hmacHex(backend.config.pepper, `ip:${ip}`)}`;

describe('the client address behind a proxy', () => {
  it('takes the entry our own proxy appended (the right-most), not the one the client wrote', async () => {
    for (const forged of ['1.1.1.1', '2.2.2.2', '3.3.3.3, 4.4.4.4']) {
      expect((await requestCode(api, '10.0.0.1', { 'x-forwarded-for': `${forged}, 203.0.113.7` })).status).toBe(200);
    }
    expect(await ipKeys(api)).toEqual([await keyOf(api, '203.0.113.7')]);
  });

  it('cannot be talked past the 30-per-hour login-code limit with forged left entries', async () => {
    for (let i = 0; i < 30; i += 1) {
      const response = await requestCode(api, '10.0.0.1', { 'x-forwarded-for': `198.51.100.${i}, 203.0.113.7` });
      expect(response.status).toBe(200);
    }
    const refused = await requestCode(api, '10.0.0.1', { 'x-forwarded-for': '198.51.100.99, 203.0.113.7' });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ error: { code: 'rate_limited' } });
    // Another real address is not affected.
    expect((await requestCode(api, '10.0.0.1', { 'x-forwarded-for': '203.0.113.8' })).status).toBe(200);
  });

  it('with hops = 2 takes the second entry from the right', async () => {
    expect((await requestCode(twoHops, '10.0.0.1', { 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 3.3.3.3' })).status).toBe(200);
    expect((await requestCode(twoHops, '10.0.0.1', { 'x-forwarded-for': '9.9.9.9, 2.2.2.2, 8.8.8.8' })).status).toBe(200);
    expect(await ipKeys(twoHops)).toEqual([await keyOf(twoHops, '2.2.2.2')]);
  });

  it('uses the socket address when the header has fewer entries than the hops (or none)', async () => {
    expect((await requestCode(twoHops, '10.0.0.5', { 'x-forwarded-for': '7.7.7.7' })).status).toBe(200);
    expect((await requestCode(twoHops, '10.0.0.5')).status).toBe(200);
    expect((await requestCode(twoHops, '10.0.0.5', { 'x-forwarded-for': ' , ' })).status).toBe(200);
    expect(await ipKeys(twoHops)).toEqual([await keyOf(twoHops, '10.0.0.5')]);
  });

  it('ignores the header without TRUST_PROXY', async () => {
    const plain = await createTestBackend();
    try {
      await requestCode(plain, '10.0.0.5', { 'x-forwarded-for': '1.1.1.1, 203.0.113.7' });
      expect(await ipKeys(plain)).toEqual([await keyOf(plain, '10.0.0.5')]);
    } finally {
      await plain.close();
    }
  });

  it('lets CLIENT_IP_HEADER win when it is set and present', async () => {
    const behindCdn = await createTestBackend({ env: { TRUST_PROXY: '1', CLIENT_IP_HEADER: 'CF-Connecting-IP' } });
    try {
      await requestCode(behindCdn, '10.0.0.1', { 'cf-connecting-ip': '192.0.2.44', 'x-forwarded-for': '1.1.1.1, 203.0.113.7' });
      // Header missing: the forwarded entries are used as before.
      await requestCode(behindCdn, '10.0.0.1', { 'x-forwarded-for': '1.1.1.1, 203.0.113.7' });
      expect(await ipKeys(behindCdn)).toEqual([await keyOf(behindCdn, '192.0.2.44'), await keyOf(behindCdn, '203.0.113.7')].sort());
    } finally {
      await behindCdn.close();
    }
  });
});

describe('malformed paths', () => {
  it('answers 404 (not 500, nothing logged as an error) for a method name that is not valid percent-encoding', async () => {
    const error = vi.spyOn(api.deps.logger, 'error');
    try {
      const response = await api.fetch('/v1/rpc/%E0%A4%A', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"args":[]}',
      });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: { code: 'not_found' } });
      // Same answer as for a method that simply does not exist.
      const unknown = await api.fetch('/v1/rpc/nothing.here', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"args":[]}',
      });
      expect(unknown.status).toBe(404);
      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });
});

describe('POST /v1/upload without a sign-in', () => {
  /** A request whose body must not be read: counts how often the stream is asked for data. */
  function watchedUpload(headers: Record<string, string> = {}) {
    const state = { pulls: 0 };
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          state.pulls += 1;
          controller.enqueue(new Uint8Array(1024));
        },
      },
      { highWaterMark: 0 },
    );
    const request = new Request('http://api.test/v1/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', 'x-axiaway-test-now': THURSDAY_NOON, ...headers },
      body,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });
    return { request, state };
  }

  it('answers 401 without reading the body when there is no token', async () => {
    const { request, state } = watchedUpload();
    const response = await api.handler(request, { remoteAddr: '10.0.0.1' });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: 'unauthorized' } });
    expect(state.pulls).toBe(0);
  });

  it('answers 401 without reading the body for an unknown token, a malformed token and a signed-out session', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    await sara.client.call('auth.deleteAccount');
    for (const token of ['x'.repeat(40), 'short', sara.token]) {
      const { request, state } = watchedUpload({ authorization: `Bearer ${token}` });
      const response = await api.handler(request, { remoteAddr: '10.0.0.1' });
      expect(response.status).toBe(401);
      expect(state.pulls).toBe(0);
    }
  });

  it('still takes the upload of a signed-in caller', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    expect((await sara.client.upload(PNG)).uri).toMatch(/^upload:/);
    await expectServiceError(api.client().upload(PNG), 'unauthorized');
  });
});

describe('the Node server', () => {
  it('has explicit timeouts, the header one below the request one', () => {
    const server = createNodeServer(api.handler);
    expect(server.requestTimeout).toBe(SERVER_TIMEOUTS.requestTimeoutMs);
    expect(server.headersTimeout).toBe(SERVER_TIMEOUTS.headersTimeoutMs);
    expect(server.keepAliveTimeout).toBe(SERVER_TIMEOUTS.keepAliveTimeoutMs);
    // A document upload the app still waits for (LIMITS.uploadTimeoutMs) must not be cut off by the server.
    expect(server.requestTimeout).toBeGreaterThan(LIMITS.uploadTimeoutMs);
    expect(server.headersTimeout).toBeLessThan(server.requestTimeout);
    expect(server.keepAliveTimeout).toBeGreaterThan(5_000);
  });

  it('serves a request over a real socket', async () => {
    const server = createNodeServer(api.handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}/v1/health`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ data: { ok: true } });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('settings', () => {
  it('PUBLIC_URL defaults to localhost outside production and loses a trailing slash', () => {
    expect(loadConfig({ ...BASE_ENV, PORT: '9000' }).publicUrl).toBe('http://localhost:9000');
    expect(loadConfig(BASE_ENV).publicUrl).toBe('http://localhost:8787');
    expect(loadConfig({ ...BASE_ENV, PUBLIC_URL: 'https://api.example.com//' }).publicUrl).toBe('https://api.example.com');
    expect(() => loadConfig({ ...BASE_ENV, PUBLIC_URL: 'not a url' })).toThrow(/PUBLIC_URL/);
    expect(() => loadConfig({ ...BASE_ENV, PUBLIC_URL: 'ftp://files.example.com' })).toThrow(/PUBLIC_URL/);
  });

  it('production refuses to start without an https PUBLIC_URL', () => {
    const production = { ...BASE_ENV, NODE_ENV: 'production' };
    expect(() => loadConfig(production)).toThrow(/PUBLIC_URL is required/);
    expect(() => loadConfig({ ...production, PUBLIC_URL: 'http://api.example.com' })).toThrow(/https/);
    // With an https address the next problem (no real code sender yet) is the one reported.
    expect(() => loadConfig({ ...production, PUBLIC_URL: 'https://api.example.com' })).toThrow(/OTP provider/);
  });

  it('TRUST_PROXY_HOPS defaults to 1 and must be a whole number of at least 1; CLIENT_IP_HEADER is lower-cased', () => {
    expect(loadConfig(BASE_ENV)).toMatchObject({ trustProxy: false, trustProxyHops: 1, clientIpHeader: '' });
    expect(loadConfig({ ...BASE_ENV, TRUST_PROXY: '1', TRUST_PROXY_HOPS: '2', CLIENT_IP_HEADER: ' Fly-Client-IP ' })).toMatchObject({
      trustProxy: true,
      trustProxyHops: 2,
      clientIpHeader: 'fly-client-ip',
    });
    for (const bad of ['0', '-1', 'two', '1.5']) expect(() => loadConfig({ ...BASE_ENV, TRUST_PROXY_HOPS: bad })).toThrow(/TRUST_PROXY_HOPS/);
  });
});
