/**
 * The API over HTTP, written against the web-standard Request/Response so it runs on Node (src/node), Deno
 * (Supabase Edge Functions) and Bun unchanged.
 *
 * Routes:
 * - `POST /v1/rpc/<service>.<method>` body `{ "args": [...] }` → 200 `{ "data": … }` or an error status with
 *   `{ "error": { code, message, retryAfterS?, details? } }`;
 * - `POST /v1/upload` raw bytes (verification document) → `{ "data": { "uri": "upload:<id>" } }`;
 * - `GET /v1/avatars/<id>` a profile photo (no sign-in: image tags cannot send tokens; ids are random and a new
 *   photo gets a new id, so the answer can be cached for good);
 * - `GET /v1/health`;
 * - `POST /v1/cron/cleanup` with header `X-Cron-Secret`;
 * - test mode only: `GET /v1/test/otp?phone=…`, `POST /v1/test/reset`.
 *
 * Headers read: `Authorization: Bearer <token>`, `X-Axiaway-Lang` (en | ar | ckb), `Idempotency-Key`,
 * and in test mode `X-Axiaway-Test-Now` (ISO time the request runs at).
 */
import { ServiceError } from '@/services/contracts';
import type { LanguageCode } from '@/services/types';
import { normalizeIraqiPhone } from '@/utils/validation';

import { cleanup } from '../core/cleanup';
import type { ServerDeps } from '../core/context';
import { hmacHex, timingSafeEqual } from '../core/crypto';
import { errorBody, HTTP_STATUS } from '../core/errors';
import { isUuid } from '../core/ids';
import { TestOtpSender } from '../core/otp-sender';
import { createUpload, UPLOAD_MAX_BYTES } from '../core/uploads';
import type { Handler, Registry } from '../rpc/registry';
import { hasLiveSession, type RpcResult, runHandler, runRpc } from '../rpc/runner';

export const RPC_MAX_BYTES = 1024 * 1024;

export interface ClientInfo {
  /** Address of the TCP peer (the proxy's, behind one). */
  remoteAddr?: string;
}

export type ApiHandler = (request: Request, client?: ClientInfo) => Promise<Response>;

export interface ApiOptions {
  deps: ServerDeps;
  registry: Registry;
  /** The server's clock (tests replace it). */
  now?: () => number;
}

const LANGS: readonly LanguageCode[] = ['en', 'ar', 'ckb'];

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly error: ServiceError,
  ) {
    super(error.message);
  }
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });
}

function errorResponse(error: ServiceError, status = HTTP_STATUS[error.code] ?? 500): Response {
  const headers: Record<string, string> = {};
  if (error.retryAfterS !== undefined) headers['retry-after'] = String(Math.max(1, Math.ceil(error.retryAfterS)));
  return json(status, { error: errorBody(error) }, headers);
}

function resultResponse(result: RpcResult): Response {
  return result.ok ? json(200, { data: result.data }) : errorResponse(result.error);
}

/** Reads at most `limit` bytes of the body, or fails with 413. */
async function readBody(request: Request, limit: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > limit) {
    throw new HttpError(413, new ServiceError('invalid_input', 'Request too large'));
  }
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      throw new HttpError(413, new ServiceError('invalid_input', 'Request too large'));
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return m ? m[1] : null;
}

function languageOf(request: Request): LanguageCode {
  const value = (request.headers.get('x-axiaway-lang') ?? '').trim().toLowerCase();
  return (LANGS as readonly string[]).includes(value) ? (value as LanguageCode) : 'en';
}

export function createApiHandler(opts: ApiOptions): ApiHandler {
  const { deps, registry } = opts;
  const config = deps.config;
  const clock = opts.now ?? Date.now;

  const corsHeaders = (request: Request): Record<string, string> => {
    const origin = request.headers.get('origin');
    if (!origin || !config.corsOrigins.includes(origin)) return {};
    return { 'access-control-allow-origin': origin, vary: 'Origin' };
  };

  const requestTime = (request: Request): number => {
    const forced = request.headers.get('x-axiaway-test-now');
    if (!forced || !config.testMode) return clock();
    const ms = Date.parse(forced);
    if (Number.isNaN(ms)) throw new HttpError(400, new ServiceError('invalid_input', 'Bad X-Axiaway-Test-Now'));
    return ms;
  };

  /**
   * The caller's address. Behind a proxy, only what the proxy itself wrote may be believed: a header it overwrites
   * (`CLIENT_IP_HEADER`), or the entry of `X-Forwarded-For` that many hops from the right (proxies append, so the
   * left-most entry is the client's own claim and could differ on every request). See src/config.ts.
   */
  const clientIpOf = (request: Request, client?: ClientInfo): string | null => {
    const socket = client?.remoteAddr ?? null;
    if (!config.trustProxy) return socket;
    if (config.clientIpHeader) {
      const own = request.headers.get(config.clientIpHeader)?.trim();
      if (own) return own;
    }
    const entries = (request.headers.get('x-forwarded-for') ?? '')
      .split(',')
      .map((e) => e.trim())
      .filter(Boolean);
    return entries.length >= config.trustProxyHops ? entries[entries.length - config.trustProxyHops] : socket;
  };

  const ipHashOf = async (request: Request, client?: ClientInfo): Promise<string | null> => {
    const ip = clientIpOf(request, client);
    return ip ? hmacHex(config.pepper, `ip:${ip}`) : null;
  };

  const baseRequest = async (request: Request, client: ClientInfo | undefined, method: string) => ({
    method,
    token: bearerToken(request),
    lang: languageOf(request),
    ipHash: await ipHashOf(request, client),
    idempotencyKey: request.headers.get('idempotency-key'),
    nowMs: requestTime(request),
  });

  const uploadHandler: Handler<{ uri: string }> = {
    auth: 'user',
    run: (ctx, bytes) => createUpload(ctx, bytes as Uint8Array),
  };

  /** A stored profile photo. The id is the only secret-free handle there is; unknown or malformed ids are 404. */
  async function avatarResponse(id: string): Promise<Response> {
    const [row] = isUuid(id)
      ? await deps.db<{ mime: string; bytes: Uint8Array }[]>`select mime, bytes from app.avatars where id = ${id.toLowerCase()}::uuid`
      : [];
    if (!row) throw new HttpError(404, new ServiceError('not_found', 'Not found'));
    return new Response(new Uint8Array(row.bytes), {
      status: 200,
      headers: {
        'content-type': row.mime,
        // A new photo gets a new id, so a cached answer is never out of date.
        'cache-control': 'public, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
        // The bytes were checked, but they are shown as an image only: no script, no framing, no sub-requests.
        'content-security-policy': "default-src 'none'; sandbox",
        // Other origins (the web app) may show it in an <img>.
        'cross-origin-resource-policy': 'cross-origin',
      },
    });
  }

  async function route(request: Request, client?: ClientInfo): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');

    if (request.method === 'OPTIONS') {
      const cors = corsHeaders(request);
      if (!cors['access-control-allow-origin']) return new Response(null, { status: 403 });
      const allowed = ['authorization', 'content-type', 'idempotency-key', 'x-axiaway-lang'];
      if (config.testMode) allowed.push('x-axiaway-test-now');
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': allowed.join(', '),
          'access-control-max-age': '600',
        },
      });
    }

    if (path === '/v1/health' && request.method === 'GET') {
      try {
        await deps.db`select 1`;
        return json(200, { data: { ok: true } });
      } catch {
        return json(503, { error: { code: 'unknown', message: 'Database unavailable' } });
      }
    }

    if (path.startsWith('/v1/rpc/') && request.method === 'POST') {
      // A name that is not valid percent-encoding cannot be a method: answered like any unknown method.
      let method: string;
      try {
        method = decodeURIComponent(path.slice('/v1/rpc/'.length));
      } catch {
        throw new HttpError(404, new ServiceError('not_found', 'Unknown method'));
      }
      const type = request.headers.get('content-type') ?? '';
      if (!/^application\/json\b/i.test(type)) {
        throw new HttpError(415, new ServiceError('invalid_input', 'Send JSON'));
      }
      const bytes = await readBody(request, RPC_MAX_BYTES);
      let body: unknown;
      try {
        body = bytes.length ? JSON.parse(new TextDecoder().decode(bytes)) : {};
      } catch {
        throw new HttpError(400, new ServiceError('invalid_input', 'Invalid JSON'));
      }
      const args = typeof body === 'object' && body !== null ? (body as { args?: unknown }).args : undefined;
      return resultResponse(await runRpc(deps, registry, { ...(await baseRequest(request, client, method)), args }));
    }

    if (path === '/v1/upload' && request.method === 'POST') {
      // Up to 5 MB would be read into memory: only for a signed-in caller, checked first (the handler checks again).
      if (!(await hasLiveSession(deps, bearerToken(request), requestTime(request)))) {
        throw new HttpError(401, new ServiceError('unauthorized', 'Sign in first'));
      }
      const bytes = await readBody(request, UPLOAD_MAX_BYTES);
      return resultResponse(await runHandler(deps, uploadHandler, await baseRequest(request, client, 'uploads.create'), [bytes]));
    }

    const avatarId = request.method === 'GET' ? /^\/v1\/avatars\/([^/]+)$/.exec(path)?.[1] : undefined;
    if (avatarId !== undefined) return avatarResponse(avatarId);

    if (path === '/v1/cron/cleanup' && request.method === 'POST') {
      const secret = request.headers.get('x-cron-secret') ?? '';
      if (!config.cronSecret || !timingSafeEqual(secret, config.cronSecret)) {
        throw new HttpError(403, new ServiceError('forbidden', 'Forbidden'));
      }
      return json(200, { data: await cleanup(deps, clock()) });
    }

    if (config.testMode && path === '/v1/test/otp' && request.method === 'GET') {
      const phone = normalizeIraqiPhone(url.searchParams.get('phone') ?? '');
      const code = phone && deps.otp instanceof TestOtpSender ? deps.otp.lastCode(phone) : null;
      if (!code) throw new HttpError(404, new ServiceError('not_found', 'No code sent'));
      return json(200, { data: { code } });
    }

    if (config.testMode && path === '/v1/test/reset' && request.method === 'POST') {
      const tables = await deps.db<{ name: string }[]>`
        select tablename as name from pg_tables where schemaname = 'app' and tablename <> 'app_config'`;
      if (tables.length) {
        await deps.db.unsafe(`truncate ${tables.map((t) => `app.${t.name}`).join(', ')} restart identity cascade`);
      }
      return json(200, { data: { ok: true } });
    }

    throw new HttpError(404, new ServiceError('not_found', 'Not found'));
  }

  return async (request, client) => {
    let response: Response;
    try {
      response = await route(request, client);
    } catch (e) {
      if (e instanceof HttpError) response = errorResponse(e.error, e.status);
      else {
        deps.logger.error('http handler failed', { error: e });
        response = errorResponse(new ServiceError('unknown', 'Something went wrong'));
      }
    }
    const cors = corsHeaders(request);
    for (const [k, v] of Object.entries(cors)) response.headers.set(k, v);
    return response;
  };
}
