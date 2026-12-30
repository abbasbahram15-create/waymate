import { isServiceError, type ServiceError } from '../contracts';
import { createFakeServer, fakeResponse } from './test-fakes';
import { createTransport, readAnswer, type TransportOptions } from './transport';

async function errorOf(promise: Promise<unknown>): Promise<ServiceError> {
  try {
    await promise;
  } catch (e) {
    if (isServiceError(e)) return e;
    throw e;
  }
  throw new Error('expected a ServiceError');
}

function setup(extra: Partial<TransportOptions> = {}) {
  const server = createFakeServer();
  const transport = createTransport({
    baseUrl: 'https://api.test/',
    fetch: server.fetch,
    language: () => 'ckb',
    retryDelayMs: () => 0,
    ...extra,
  });
  return { server, transport };
}

const headers = (h: Record<string, string> = {}) => fakeResponse(200, '', h).headers;

describe('readAnswer', () => {
  it('returns data, and undefined for a void method', () => {
    expect(readAnswer(200, headers(), JSON.stringify({ data: { a: 1 } }))).toEqual({ a: 1 });
    expect(readAnswer(200, headers(), '{}')).toBeUndefined();
    expect(readAnswer(200, headers(), JSON.stringify({ data: null }))).toBeNull();
  });

  it('maps the error body to a ServiceError with its retry time and details', () => {
    let error: unknown;
    try {
      readAnswer(429, headers(), JSON.stringify({ error: { code: 'rate_limited', message: 'Slow down', retryAfterS: 42, details: { x: 1 } } }));
    } catch (e) {
      error = e;
    }
    expect(isServiceError(error) && error.code).toBe('rate_limited');
    expect(error).toMatchObject({ message: 'Slow down', retryAfterS: 42, details: { x: 1 } });
  });

  it('treats an unknown code as unknown and a page that is not ours as no connection', () => {
    expect(() => readAnswer(400, headers(), JSON.stringify({ error: { code: 'weird' } }))).toThrow(
      expect.objectContaining({ code: 'unknown' }) as unknown as Error,
    );
    // A captive portal or block page answering 200 with HTML.
    expect(() => readAnswer(200, headers(), '<html>login</html>')).toThrow(expect.objectContaining({ code: 'network' }) as unknown as Error);
    expect(() => readAnswer(502, headers(), '<html>bad gateway</html>')).toThrow(expect.objectContaining({ code: 'network' }) as unknown as Error);
    expect(() => readAnswer(429, headers({ 'Retry-After': '30' }), '')).toThrow(
      expect.objectContaining({ code: 'rate_limited', retryAfterS: 30 }) as unknown as Error,
    );
    expect(() => readAnswer(500, headers(), '')).toThrow(expect.objectContaining({ code: 'unknown' }) as unknown as Error);
  });
});

describe('createTransport', () => {
  it('posts the arguments with the language, token and idempotency key', async () => {
    const { server, transport } = setup();
    server.on('rides.getTrip', () => ({ data: { id: 't1' } }));
    await expect(transport.call('rides.getTrip', ['t1', undefined], { token: 'tok_123', idempotencyKey: 'key-12345' })).resolves.toEqual({ id: 't1' });
    const [req] = server.sent;
    expect(req?.url).toBe('https://api.test/v1/rpc/rides.getTrip');
    expect(req?.method).toBe('POST');
    expect(req?.headers).toMatchObject({
      authorization: 'Bearer tok_123',
      'content-type': 'application/json',
      'x-axiaway-lang': 'ckb',
      'idempotency-key': 'key-12345',
    });
    // `undefined` travels as null ("not given").
    expect(req?.body).toEqual({ args: ['t1', null] });
  });

  it('sends no Authorization header for public calls', async () => {
    const { server, transport } = setup();
    server.on('auth.requestCode', () => ({ data: { requestId: 'r' } }));
    await transport.call('auth.requestCode', ['+9647701234567']);
    expect(server.sent[0]?.headers.authorization).toBeUndefined();
  });

  it('turns a dropped connection into network and repeats only calls marked safe', async () => {
    const { server, transport } = setup();
    let n = 0;
    server.on('chat.listThreads', () => (++n < 3 ? { fail: true } : { data: [] }));
    await expect(transport.call('chat.listThreads', [], { retry: true })).resolves.toEqual([]);
    expect(n).toBe(3);

    n = 0;
    server.on('rides.cancelTrip', () => (++n < 3 ? { fail: true } : { data: {} }));
    expect((await errorOf(transport.call('rides.cancelTrip', ['t1']))).code).toBe('network');
    expect(n).toBe(1);
  });

  it('gives up after two retries and never repeats a refusal', async () => {
    const { server, transport } = setup();
    let n = 0;
    server.on('rides.getTrip', () => {
      n++;
      return { raw: 'Service Unavailable', status: 503 };
    });
    expect((await errorOf(transport.call('rides.getTrip', ['t1'], { retry: true }))).code).toBe('network');
    expect(n).toBe(3);

    n = 0;
    server.on('rides.getDriver', () => {
      n++;
      return { error: { code: 'not_found', message: 'Driver not found' }, status: 404 };
    });
    const error = await errorOf(transport.call('rides.getDriver', ['d1'], { retry: true }));
    expect(error.code).toBe('not_found');
    expect(error.message).toBe('Driver not found');
    expect(n).toBe(1);
  });

  it('sends the same idempotency key on every retry', async () => {
    const { server, transport } = setup();
    let n = 0;
    server.on('rides.requestBooking', () => (++n < 2 ? { fail: true } : { data: { id: 'b1' } }));
    await transport.call('rides.requestBooking', [{}], { retry: true, idempotencyKey: 'same-key-1' });
    expect(server.sent.map((r) => r.headers['idempotency-key'])).toEqual(['same-key-1', 'same-key-1']);
  });

  it('times out a request that never answers (the body included)', async () => {
    const transport = createTransport({
      baseUrl: 'https://api.test',
      language: () => 'en',
      timeoutMs: 30,
      fetch: (_url, init) =>
        new Promise((resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          // Headers arrive, the body never does.
          resolve({
            status: 200,
            headers: fakeResponse(200, '').headers,
            text: () =>
              new Promise<string>((_res, rej) => {
                init.signal?.addEventListener('abort', () => rej(new Error('aborted')));
              }),
          } as Response);
        }),
    });
    expect((await errorOf(transport.call('profile.getMe', []))).code).toBe('network');
  });

  it('reports a refused session once per call, with the token it was made with', async () => {
    const onUnauthorized = jest.fn();
    const { server, transport } = setup({ onUnauthorized });
    server.on('profile.getMe', () => ({ error: { code: 'unauthorized', message: 'Sign in first' }, status: 401 }));
    expect((await errorOf(transport.call('profile.getMe', [], { token: 'old-token', retry: true }))).code).toBe('unauthorized');
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledWith('old-token');
  });

  it('uploads raw bytes with their content type', async () => {
    const { server, transport } = setup();
    server.on('upload', () => ({ data: { uri: 'upload:u1' } }));
    const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });
    await expect(transport.upload(blob, { token: 'tok' })).resolves.toEqual({ uri: 'upload:u1' });
    expect(server.sent[0]?.url).toBe('https://api.test/v1/upload');
    expect(server.sent[0]?.headers['content-type']).toBe('image/jpeg');
    expect(server.sent[0]?.body).toBe(blob);
  });
});
