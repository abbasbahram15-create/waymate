/**
 * The server's methods, typed against the app's own service interfaces (`src/services/contracts.ts`), so a
 * method cannot return a different shape from the one the screens expect.
 *
 * Arguments arrive as untrusted JSON (`unknown[]`): every handler parses each one with the shared zod
 * schemas (`parseInput(schemas.x, arg)`), exactly like the demo backend does.
 */
import type {
  AuthService,
  ChatService,
  PresenceService,
  ProfileService,
  ReportsService,
  RidesService,
} from '@/services/contracts';

import type { RequestContext } from '../core/context';

export type HandlerAuth = 'public' | 'user';

export interface Handler<R = unknown> {
  /** `user`: needs a valid session (else `unauthorized`). `public`: the viewer may be null. */
  auth: HandlerAuth;
  /** A retry with the same `Idempotency-Key` gets the first answer instead of running again. */
  idempotent?: boolean;
  run(ctx: RequestContext, ...args: unknown[]): Promise<R>;
}

type ResultOf<F> = F extends (...args: never[]) => infer R ? Awaited<R> : never;

/** One handler per method of a contract interface. */
export type ServiceHandlers<S> = { [K in keyof S]-?: Handler<ResultOf<S[K]>> };

export type AuthHandlers = ServiceHandlers<AuthService>;
export type ProfileHandlers = ServiceHandlers<ProfileService>;
export type ReportsHandlers = ServiceHandlers<ReportsService>;
export type PresenceHandlers = ServiceHandlers<PresenceService>;
export type RidesHandlers = ServiceHandlers<RidesService>;
export type ChatHandlers = ServiceHandlers<ChatService>;

/** Methods only the API has (not part of the app's `Services`): realtime polling and similar. */
export type ExtraHandlers = Record<string, Handler>;

export type Registry = ReadonlyMap<string, Handler>;

/** Methods are named `<service>.<method>`, e.g. `rides.requestBooking`. */
export const METHOD_NAME = /^[a-z][a-zA-Z]*\.[a-z][a-zA-Z]*$/;

export function buildRegistry(services: Record<string, Record<string, Handler>>): Registry {
  const map = new Map<string, Handler>();
  for (const [service, handlers] of Object.entries(services)) {
    for (const [method, handler] of Object.entries(handlers)) {
      const name = `${service}.${method}`;
      if (!METHOD_NAME.test(name)) throw new Error(`Bad method name ${name}`);
      map.set(name, handler);
    }
  }
  return map;
}
