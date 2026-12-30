/**
 * Test helpers for the live backend: a fake server behind `fetch`, answering like `backend/src/http/handler.ts`.
 */
import type { ServiceErrorCode } from '../types';
import type { FetchLike } from './transport';

export interface SentRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  /** RPC: the parsed `{ args }` body; upload: the raw body. */
  body: unknown;
}

export type FakeAnswer =
  | { data: unknown }
  | { error: { code: ServiceErrorCode | string; message?: string; retryAfterS?: number; details?: Record<string, unknown> }; status: number }
  | { raw: string; status: number; headers?: Record<string, string> }
  | { fail: true };

export function fakeResponse(status: number, text: string, headers: Record<string, string> = {}): Response {
  const lower: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = v;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => lower[name.toLowerCase()] ?? null } as Headers,
    text: async () => text,
  } as Response;
}

/**
 * A fake API server: `on(method, handler)` answers one RPC method (`'upload'` for uploads); every request
 * is recorded in `sent`. Unknown methods answer `not_found` like the real server.
 */
export function createFakeServer() {
  const sent: SentRequest[] = [];
  const handlers = new Map<string, (req: SentRequest) => FakeAnswer | Promise<FakeAnswer>>();

  const fetch: FetchLike = async (url, init) => {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((init.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v;
    const isRpc = url.includes('/v1/rpc/');
    const body = isRpc && typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : init.body;
    const req: SentRequest = { url, method: init.method ?? 'GET', headers, body };
    sent.push(req);
    const name = isRpc ? decodeURIComponent(url.slice(url.indexOf('/v1/rpc/') + '/v1/rpc/'.length)) : 'upload';
    const handler = handlers.get(name);
    const answer: FakeAnswer = handler ? await handler(req) : { error: { code: 'not_found', message: 'Not found' }, status: 404 };
    if ('fail' in answer) throw new TypeError('Network request failed');
    if ('raw' in answer) return fakeResponse(answer.status, answer.raw, answer.headers);
    if ('error' in answer) return fakeResponse(answer.status, JSON.stringify({ error: answer.error }));
    return fakeResponse(200, JSON.stringify({ data: answer.data }));
  };

  return {
    fetch,
    sent,
    on(method: string, handler: (req: SentRequest) => FakeAnswer | Promise<FakeAnswer>) {
      handlers.set(method, handler);
    },
    /** Requests to one RPC method. */
    calls(method: string): SentRequest[] {
      return sent.filter((r) => r.url.endsWith(`/v1/rpc/${method}`));
    },
    argsOf(req: SentRequest): unknown[] {
      return (req.body as { args: unknown[] }).args;
    },
  };
}

export async function waitUntil(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > until) throw new Error('condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
