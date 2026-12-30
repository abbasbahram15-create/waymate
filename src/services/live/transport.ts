/**
 * HTTP transport to the Axiaway API server (`backend/src/http/handler.ts`): one `POST /v1/rpc/<service>.<method>`
 * per call with `{ "args": [...] }`; the server answers `{ "data": … }` or an error status with
 * `{ "error": { code, message, retryAfterS?, details? } }`.
 *
 * - Every failure reaches the caller as a `ServiceError`. No connection, a timeout, a gateway error
 *   (502/503/504) or a page that is not our server's (a captive portal, a block page) is `network`; an
 *   answer this app does not understand is `unknown`.
 * - `retry: true` repeats a call after a network-type failure, twice at most. Only for calls that are safe
 *   to repeat: reads, and writes the server de-duplicates (an `Idempotency-Key`, a chat `clientId`).
 *   A refusal (4xx) is never repeated.
 * - The timeout covers the whole answer, body included (a stalled download fails like a dropped connection).
 *
 * Pure TypeScript (no React Native import), so the backend's tests drive it against the real server.
 */
import { isServiceError, ServiceError } from '../contracts';
import type { LanguageCode, ServiceErrorCode } from '../types';

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface TransportOptions {
  /** Server root, e.g. "https://api.example.com". */
  baseUrl: string;
  /** Default: the global `fetch`. */
  fetch?: FetchLike;
  /** The UI language: names the server makes (areas, "Deleted user") come in it. */
  language: () => LanguageCode;
  /** Per attempt, the whole answer included. Default 15 s (slow mobile networks). */
  timeoutMs?: number;
  /** Wait before retry `n` (1-based). Default 0.6 s then 1.8 s, ±25 %. */
  retryDelayMs?: (retry: number) => number;
  /** Extra headers on every request (the backend tests send their test clock this way). */
  headers?: () => Record<string, string>;
  /** Called when the server refuses the session a call was made with (expired, revoked, deleted account). */
  onUnauthorized?: (token: string) => void;
}

export interface CallOptions {
  /** Bearer token; omitted for public calls (sign-in). */
  token?: string | null;
  idempotencyKey?: string;
  /** Repeat after a network-type failure. Only for calls that are safe to repeat. */
  retry?: boolean;
  timeoutMs?: number;
}

export interface Transport {
  /** Calls `<service>.<method>` with positional arguments; resolves with the server's `data`. */
  call<T>(method: string, args: readonly unknown[], opts?: CallOptions): Promise<T>;
  /** Sends raw bytes (a verification document) to `POST /v1/upload`; resolves with its `upload:<id>` URI. */
  upload(body: Blob, opts: CallOptions & { contentType?: string }): Promise<{ uri: string }>;
}

const KNOWN_CODES: ReadonlySet<string> = new Set<ServiceErrorCode>([
  'invalid_input',
  'not_found',
  'unauthorized',
  'forbidden',
  'rate_limited',
  'conflict',
  'seats_unavailable',
  'code_invalid',
  'code_expired',
  'too_many_attempts',
  'network',
  'blocked',
  'unknown',
]);

const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 2;
const GATEWAY_STATUS = new Set([502, 503, 504]);

/** What a failed status means when the body is not our server's error JSON. */
function codeForStatus(status: number): ServiceErrorCode {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 413 || status === 415) return 'invalid_input';
  if (status === 429) return 'rate_limited';
  if (GATEWAY_STATUS.has(status) || status === 408) return 'network';
  return 'unknown';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function retryAfterHeader(headers: Headers): number | undefined {
  const value = Number(headers.get('retry-after') ?? '');
  return Number.isFinite(value) && value > 0 ? Math.ceil(value) : undefined;
}

function parseJson(text: string): unknown {
  try {
    return text ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}

/** Turns one HTTP answer into the call's data, or throws the matching `ServiceError`. */
export function readAnswer(status: number, headers: Headers, text: string): unknown {
  const parsed = parseJson(text);
  const body = isRecord(parsed) ? parsed : null;
  if (status >= 200 && status < 300) {
    // A 200 that is not JSON did not come from our server (captive portal, block page): no connection.
    if (!body || 'error' in body) throw new ServiceError('network', 'Unexpected answer');
    return body.data;
  }
  const error = body && isRecord(body.error) ? body.error : null;
  if (!error) throw new ServiceError(codeForStatus(status), `HTTP ${status}`, { retryAfterS: retryAfterHeader(headers) });
  const code = typeof error.code === 'string' && KNOWN_CODES.has(error.code) ? (error.code as ServiceErrorCode) : 'unknown';
  const message = typeof error.message === 'string' ? error.message : code;
  const retryAfterS = typeof error.retryAfterS === 'number' && error.retryAfterS > 0 ? error.retryAfterS : retryAfterHeader(headers);
  const details = isRecord(error.details) ? error.details : undefined;
  throw new ServiceError(code, message, { retryAfterS, details });
}

/** A failure worth repeating for a call that is safe to repeat. */
export function isTransient(e: unknown): boolean {
  return isServiceError(e) && e.code === 'network';
}

function defaultRetryDelay(retry: number): number {
  const base = retry === 1 ? 600 : 1800;
  return Math.round(base * (0.75 + Math.random() * 0.5));
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createTransport(opts: TransportOptions): Transport {
  const baseUrl = opts.baseUrl.replace(/\/+$/, '');
  const retryDelay = opts.retryDelayMs ?? defaultRetryDelay;

  function headersFor(call: CallOptions, contentType: string): Record<string, string> {
    const headers: Record<string, string> = {
      ...opts.headers?.(),
      accept: 'application/json',
      'content-type': contentType,
      'x-axiaway-lang': opts.language(),
    };
    if (call.token) headers.authorization = `Bearer ${call.token}`;
    if (call.idempotencyKey) headers['idempotency-key'] = call.idempotencyKey;
    return headers;
  }

  /** One attempt: the timeout covers the request and the whole body. */
  async function attempt(url: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
    const fetchImpl: FetchLike = opts.fetch ?? ((input, requestInit) => fetch(input, requestInit));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let status: number;
    let headers: Headers;
    let text: string;
    try {
      const response = await fetchImpl(url, { ...init, signal: controller.signal });
      status = response.status;
      headers = response.headers;
      text = await response.text();
    } catch {
      throw new ServiceError('network', 'No connection');
    } finally {
      clearTimeout(timer);
    }
    return readAnswer(status, headers, text);
  }

  async function send<T>(path: string, init: RequestInit, call: CallOptions): Promise<T> {
    const url = `${baseUrl}${path}`;
    const timeoutMs = call.timeoutMs ?? opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    for (let retry = 0; ; retry++) {
      try {
        return (await attempt(url, init, timeoutMs)) as T;
      } catch (e) {
        if (isServiceError(e) && e.code === 'unauthorized' && call.token) opts.onUnauthorized?.(call.token);
        if (!call.retry || retry >= MAX_RETRIES || !isTransient(e)) throw e;
        await sleep(retryDelay(retry + 1));
      }
    }
  }

  return {
    call<T>(method: string, args: readonly unknown[], call: CallOptions = {}): Promise<T> {
      // `undefined` → null: JSON drops undefined array items' meaning; the server reads null as "not given".
      const body = JSON.stringify({ args: args.map((a) => (a === undefined ? null : a)) });
      return send<T>(
        `/v1/rpc/${encodeURIComponent(method)}`,
        { method: 'POST', headers: headersFor(call, 'application/json'), body },
        call,
      );
    },
    upload(body: Blob, call: CallOptions & { contentType?: string }): Promise<{ uri: string }> {
      const contentType = call.contentType || body.type || 'application/octet-stream';
      return send<{ uri: string }>('/v1/upload', { method: 'POST', headers: headersFor(call, contentType), body }, call);
    },
  };
}
