import { isServiceError, ServiceError } from '../contracts';
import { createHttpClient } from './http';

type FetchArgs = Parameters<typeof fetch>;

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

async function errorOf(promise: Promise<unknown>): Promise<ServiceError> {
  try {
    await promise;
  } catch (e) {
    if (isServiceError(e)) return e;
    throw e;
  }
  throw new Error('expected a ServiceError');
}

describe('createHttpClient', () => {
  it('parses JSON, sends the User-Agent when given and caches successful responses', async () => {
    const fetchMock = jest.fn(async (..._args: FetchArgs) => jsonResponse({ ok: 1 }));
    const http = createHttpClient({ fetch: fetchMock, userAgent: 'Axiaway-test/1.0' });
    await expect(http.getJson('https://example.test/a')).resolves.toEqual({ ok: 1 });
    await expect(http.getJson('https://example.test/a')).resolves.toEqual({ ok: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0][1];
    expect(init?.headers).toEqual(expect.objectContaining({ 'User-Agent': 'Axiaway-test/1.0', Accept: 'application/json' }));
  });

  it('shares one request between concurrent callers', async () => {
    let resolve: (r: Response) => void = () => {};
    const fetchMock = jest.fn(() => new Promise<Response>((r) => (resolve = r)));
    const http = createHttpClient({ fetch: fetchMock });
    const a = http.getJson('https://example.test/b');
    const b = http.getJson('https://example.test/b');
    resolve(jsonResponse([1, 2]));
    await expect(Promise.all([a, b])).resolves.toEqual([
      [1, 2],
      [1, 2],
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('expires cached entries after the TTL', async () => {
    let now = 1_000;
    const fetchMock = jest.fn(async () => jsonResponse({ n: now }));
    const http = createHttpClient({ fetch: fetchMock, cacheTtlMs: 100, now: () => now });
    await http.getJson('https://example.test/c');
    now += 50;
    await http.getJson('https://example.test/c');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now += 100;
    await http.getJson('https://example.test/c');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('turns a rejected fetch into ServiceError("network") and does not cache it', async () => {
    const fetchMock = jest
      .fn<Promise<Response>, FetchArgs>()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    const http = createHttpClient({ fetch: fetchMock });
    const error = await errorOf(http.getJson('https://example.test/d'));
    expect(error.code).toBe('network');
    expect(error.details).toEqual({ reason: 'offline' });
    await expect(http.getJson('https://example.test/d')).resolves.toEqual({ ok: true });
  });

  it('times out slow requests', async () => {
    const fetchMock = jest.fn(
      (_url: FetchArgs[0], init?: FetchArgs[1]) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const http = createHttpClient({ fetch: fetchMock, timeoutMs: 20 });
    const error = await errorOf(http.getJson('https://example.test/e'));
    expect(error.code).toBe('network');
    expect(error.details).toEqual({ reason: 'timeout' });
  });

  it('times out a body that stops arriving, cancels the transfer and lets the next call try again', async () => {
    const signals: AbortSignal[] = [];
    const fetchMock = jest.fn(async (_url: FetchArgs[0], init?: FetchArgs[1]) => {
      if (init?.signal) signals.push(init.signal);
      // The headers came; the body never does (and the stream ignores the abort).
      return { ok: true, status: 200, json: () => new Promise<unknown>(() => undefined) } as Response;
    });
    const http = createHttpClient({ fetch: fetchMock, timeoutMs: 20 });
    const error = await errorOf(http.getJson('https://example.test/f'));
    expect(error.code).toBe('network');
    expect(error.details).toEqual({ reason: 'timeout' });
    expect(signals[0]?.aborted).toBe(true);

    // Not left in flight: the next call sends a new request.
    await errorOf(http.getJson('https://example.test/f'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports HTTP errors and unreadable bodies, unless the status is accepted', async () => {
    const http = createHttpClient({
      fetch: async (url) =>
        String(url).endsWith('/bad-json')
          ? ({ ok: true, status: 200, json: async () => JSON.parse('{') } as Response)
          : jsonResponse({ code: 'NoRoute' }, String(url).endsWith('/429') ? 429 : 400),
    });
    const tooMany = await errorOf(http.getJson('https://example.test/429'));
    expect(tooMany.code).toBe('network');
    expect(tooMany.details).toEqual({ reason: 'http', status: 429 });
    const parse = await errorOf(http.getJson('https://example.test/bad-json'));
    expect(parse.details).toEqual({ reason: 'parse' });
    await expect(http.getJson('https://example.test/400', { acceptStatuses: [400] })).resolves.toEqual({ code: 'NoRoute' });
  });
});
