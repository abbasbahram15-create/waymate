/**
 * Tiny JSON-over-HTTPS client for the public OpenStreetMap services (OSRM, Photon).
 *
 * The only place in the app that calls `fetch` (ARCHITECTURE §8). It adds what the services' usage
 * policies ask for: a timeout (for the whole exchange, body included), an identifying User-Agent where
 * the platform allows one (browsers do not), a small response cache and in-flight de-duplication so the
 * same request is never sent twice at once.
 * Every failure becomes `ServiceError('network')` with `details.reason` (`offline` | `timeout` | `http`
 * | `parse`) and, for HTTP errors, `details.status`.
 */
import { ServiceError } from '../contracts';

export interface HttpClientOptions {
  /** Injected in tests; defaults to the global `fetch`. */
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  /** Per-request timeout. Default 8 s. */
  timeoutMs?: number;
  /** Sent as `User-Agent`. Pass it on native only: browsers refuse to let pages set it. */
  userAgent?: string;
  /** Number of cached responses kept (least recently used are dropped). Default 100. */
  cacheSize?: number;
  /** How long a response stays fresh. Default 5 minutes. */
  cacheTtlMs?: number;
  /** Clock, injectable in tests. */
  now?: () => number;
}

export interface GetJsonOptions {
  /** Non-2xx statuses whose JSON body the caller wants to read itself (e.g. OSRM's 400 `NoRoute`). */
  acceptStatuses?: readonly number[];
  /** Override the cache lifetime for this request; 0 disables caching. */
  cacheTtlMs?: number;
}

export interface HttpClient {
  getJson<T>(url: string, opts?: GetJsonOptions): Promise<T>;
  clearCache(): void;
}

export type NetworkFailureReason = 'offline' | 'timeout' | 'http' | 'parse';

export function networkError(reason: NetworkFailureReason, status?: number): ServiceError {
  return new ServiceError('network', status ? `HTTP ${status}` : `request failed (${reason})`, {
    details: status ? { reason, status } : { reason },
  });
}

interface CacheEntry {
  expiresAt: number;
  value: unknown;
}

export function createHttpClient(options: HttpClientOptions = {}): HttpClient {
  const timeoutMs = options.timeoutMs ?? 8000;
  const cacheSize = options.cacheSize ?? 100;
  const defaultTtl = options.cacheTtlMs ?? 5 * 60_000;
  const now = options.now ?? Date.now;
  const doFetch = options.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  /** Map keeps insertion order: the first key is the least recently used. */
  const cache = new Map<string, CacheEntry>();
  const inFlight = new Map<string, Promise<unknown>>();

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.userAgent) headers['User-Agent'] = options.userAgent;

  async function request(url: string, opts: GetJsonOptions): Promise<unknown> {
    const controller = new AbortController();
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The timeout covers the whole exchange, body included: a body that stops arriving must not hang
    // the callers sharing this request. Its rejection wins even if the transfer ignores the abort.
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(networkError('timeout'));
        controller.abort();
      }, timeoutMs);
    });
    try {
      const response = await Promise.race([
        doFetch(url, { method: 'GET', headers, signal: controller.signal }).catch(() => {
          throw networkError(timedOut ? 'timeout' : 'offline');
        }),
        timeout,
      ]);
      if (!response.ok && !opts.acceptStatuses?.includes(response.status)) {
        throw networkError('http', response.status);
      }
      return await Promise.race([
        response.json().catch(() => {
          throw networkError(timedOut ? 'timeout' : 'parse');
        }),
        timeout,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    getJson<T>(url: string, opts: GetJsonOptions = {}): Promise<T> {
      const ttl = opts.cacheTtlMs ?? defaultTtl;
      const hit = cache.get(url);
      if (hit && hit.expiresAt > now()) {
        cache.delete(url);
        cache.set(url, hit);
        return Promise.resolve(hit.value as T);
      }
      if (hit) cache.delete(url);

      const pending = inFlight.get(url);
      if (pending) return pending as Promise<T>;

      const promise = request(url, opts)
        .then((value) => {
          if (ttl > 0) {
            cache.set(url, { expiresAt: now() + ttl, value });
            while (cache.size > cacheSize) {
              const oldest = cache.keys().next().value;
              if (oldest === undefined) break;
              cache.delete(oldest);
            }
          }
          return value;
        })
        .finally(() => inFlight.delete(url));
      inFlight.set(url, promise);
      return promise as Promise<T>;
    },
    clearCache() {
      cache.clear();
    },
  };
}
