/** Serves an `ApiHandler` (web Request/Response) with Node's http module. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';

import { LIMITS } from '@/utils/validation';

import type { ApiHandler } from './handler';

export function toWebRequest(req: IncomingMessage, origin: string): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const v of value) headers.append(name, v);
    else if (value !== undefined) headers.set(name, value);
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const init: RequestInit & { duplex?: 'half' } = {
    method: req.method,
    headers,
    body: hasBody ? (Readable.toWeb(req) as unknown as ReadableStream<Uint8Array>) : undefined,
    duplex: hasBody ? 'half' : undefined,
  };
  return new Request(new URL(req.url ?? '/', origin), init);
}

export async function sendWebResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
}

/**
 * Limits against slow or stalled clients holding connections open (slowloris). The app waits
 * `LIMITS.uploadTimeoutMs` for a 5 MB document, so the server gives the whole request twice that: an upload the
 * app still waits for is never cut off. `headersTimeout` must stay below `requestTimeout`.
 */
export const SERVER_TIMEOUTS = {
  /** The whole request (headers and body) must arrive within this time. */
  requestTimeoutMs: 2 * LIMITS.uploadTimeoutMs,
  /** The request line and headers must arrive within this time. */
  headersTimeoutMs: 15_000,
  /** Idle keep-alive connections are closed after this; above the usual 60 s idle time of load balancers. */
  keepAliveTimeoutMs: 65_000,
} as const;

export function createNodeServer(handler: ApiHandler): Server {
  const server = createServer((req, res) => {
    // Building the request can throw (an address Node accepted but the URL parser does not): that must not crash the process.
    Promise.resolve()
      .then(() => handler(toWebRequest(req, 'http://localhost'), { remoteAddr: req.socket.remoteAddress }))
      .then((response) => sendWebResponse(res, response))
      .catch(() => {
        res.statusCode = 500;
        res.end();
      });
  });
  server.requestTimeout = SERVER_TIMEOUTS.requestTimeoutMs;
  server.headersTimeout = SERVER_TIMEOUTS.headersTimeoutMs;
  server.keepAliveTimeout = SERVER_TIMEOUTS.keepAliveTimeoutMs;
  return server;
}
