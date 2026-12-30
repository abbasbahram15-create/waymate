/**
 * Runs one RPC: one database transaction around authentication, idempotency, the handler, and the realtime
 * events it produced. Answers are always a value or a `ServiceError`; unexpected failures are logged
 * (redacted) and become `unknown`, so internals never reach the client.
 *
 * Isolation is READ COMMITTED; handlers lock the rows they change (`select … for update`). Serialization
 * failures and deadlocks are retried (up to 3 runs). `keepWrites(error)` commits the transaction and then
 * answers with the error (wrong login codes must still count). `ctx.inBackground(…)` work starts right after a
 * successful commit and is never awaited by the request (`deps.background` keeps track of it).
 */
import { isServiceError, ServiceError } from '@/services/contracts';
import type { LanguageCode } from '@/services/types';

import { type RequestInfo, RequestContext, type ServerDeps } from '../core/context';
import { sha256Hex } from '../core/crypto';
import { isRetryableDbError, isUniqueViolation, KeepWritesError, pgErrorCode } from '../core/errors';
import { withIdempotency } from '../core/idempotency';
import type { Handler, Registry } from './registry';

export interface RpcRequest {
  method: string;
  args: unknown;
  token: string | null;
  lang: LanguageCode;
  ipHash: string | null;
  idempotencyKey: string | null;
  nowMs: number;
}

export type RpcResult = { ok: true; data: unknown } | { ok: false; error: ServiceError };

const MAX_ARGS = 6;
const MAX_RUNS = 3;
/** Read-only and the most frequent call: see `authenticate`. */
const LOCK_FREE_METHOD = 'realtime.poll';
const DELETE_ACCOUNT_METHOD = 'auth.deleteAccount';
const TOKEN = /^[A-Za-z0-9_-]{20,200}$/;
/** Sessions are extended at most once per hour while used. */
const SESSION_TOUCH_MS = 3_600_000;

/** JSON turns `undefined` arguments into `null`: top-level nulls mean "not given". */
function normalizeArgs(args: unknown): unknown[] {
  if (args === undefined || args === null) return [];
  if (!Array.isArray(args) || args.length > MAX_ARGS) throw new ServiceError('invalid_input', 'Invalid arguments');
  return args.map((a) => (a === null ? undefined : a));
}

interface SessionRow {
  id: string;
  user_id: string;
  last_seen_at: string;
  expires_at: string;
}

/** The live session of a token (not revoked or expired, its user neither deleted nor suspended), or nothing. */
function findSession(ctx: RequestContext, hash: string): Promise<SessionRow[]> {
  return ctx.tx<SessionRow[]>`
    select s.id, s.user_id, s.last_seen_at, s.expires_at
    from app.sessions s
    join app.users u on u.id = s.user_id
    where s.token_hash = ${hash}
      and s.revoked_at is null
      and s.expires_at > ${ctx.nowIso()}::timestamptz
      and u.deleted_at is null
      and u.suspended_at is null`;
}

/**
 * Resolves the bearer token to a viewer. An unknown, expired or revoked token means "signed out".
 *
 * Every request except a poll holds an advisory lock on its user until it ends: shared, and exclusive for
 * `auth.deleteAccount`. Deleting an account therefore waits for that person's requests that are still running
 * (and cancels what they wrote), and requests that start later wait for the deletion and then find the session
 * revoked: after the lock is held the session is read again, in a new statement (READ COMMITTED sees what
 * committed while we waited), and a request that finds it gone is signed out. Shared locks do not conflict, so
 * a person's own requests never wait for each other here, and `updateMe`'s row lock cannot deadlock with it.
 * An advisory lock gives the transaction no transaction id; a row lock (`for key share`) would, and a transaction
 * id held open delays every user's realtime events (src/services/realtime.ts). Polling only reads, so it takes
 * no lock at all.
 */
async function authenticate(ctx: RequestContext): Promise<void> {
  const token = ctx.info.token;
  if (!token || !TOKEN.test(token)) return;
  const hash = await sha256Hex(token);
  let [session] = await findSession(ctx, hash);
  if (!session) return;
  if (ctx.info.method !== LOCK_FREE_METHOD) {
    const key = `user:${session.user_id}`;
    if (ctx.info.method === DELETE_ACCOUNT_METHOD) {
      await ctx.tx`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    } else {
      await ctx.tx`select pg_advisory_xact_lock_shared(hashtextextended(${key}, 0))`;
    }
    // A deletion (or sign-out, or suspension) may have committed while we waited for the lock.
    [session] = await findSession(ctx, hash);
    if (!session) return;
  }
  ctx.viewerId = session.user_id;
  ctx.sessionId = session.id;
  ctx.sessionExpiresAt = session.expires_at;
  if (ctx.now() - Date.parse(session.last_seen_at) >= SESSION_TOUCH_MS) {
    const expiresAt = ctx.nowIso(ctx.config.sessionTtlDays * 86_400_000);
    await ctx.tx`
      update app.sessions set last_seen_at = ${ctx.nowIso()}::timestamptz, expires_at = ${expiresAt}::timestamptz
      where id = ${session.id}`;
    ctx.sessionExpiresAt = expiresAt;
  }
}

/**
 * Is this token a live session right now? A plain read without a transaction or lock, for routes that must
 * refuse an anonymous caller before they read a large body (`POST /v1/upload`). The same rule as `authenticate`.
 */
export async function hasLiveSession(deps: Pick<ServerDeps, 'db'>, token: string | null, nowMs: number): Promise<boolean> {
  if (!token || !TOKEN.test(token)) return false;
  const hash = await sha256Hex(token);
  const rows = await deps.db<{ ok: boolean }[]>`
    select true as ok
    from app.sessions s
    join app.users u on u.id = s.user_id
    where s.token_hash = ${hash}
      and s.revoked_at is null
      and s.expires_at > ${new Date(nowMs).toISOString()}::timestamptz
      and u.deleted_at is null
      and u.suspended_at is null`;
  return rows.length > 0;
}

async function flushEvents(ctx: RequestContext): Promise<void> {
  const events = ctx.takeEvents();
  if (!events.length) return;
  const at = ctx.nowIso();
  for (const e of events) {
    await ctx.tx`
      insert into app.user_events (user_id, event, created_at)
      values (${e.userId}, ${ctx.tx.json(e.ref)}, ${at}::timestamptz)`;
  }
}

type Outcome =
  | {
      kind: 'ok';
      data: unknown;
      after: (() => Promise<void> | void)[];
      background: ReturnType<RequestContext['takeBackground']>;
    }
  | { kind: 'kept'; error: ServiceError };

async function runOnce(deps: ServerDeps, handler: Handler, info: RequestInfo, args: unknown[]): Promise<Outcome> {
  return deps.db.begin(async (tx) => {
    await tx`select set_config('search_path', 'app, extensions, public', true), set_config('statement_timeout', '10000', true)`;
    const ctx = new RequestContext(deps, tx, info);
    await authenticate(ctx);
    if (handler.auth === 'user') ctx.requireViewer();
    try {
      const data =
        handler.idempotent && info.idempotencyKey && ctx.viewerId
          ? await withIdempotency(ctx, info.idempotencyKey, args, () => handler.run(ctx, ...args))
          : await handler.run(ctx, ...args);
      await flushEvents(ctx);
      return { kind: 'ok', data: data ?? null, after: ctx.takeAfterCommit(), background: ctx.takeBackground() } satisfies Outcome;
    } catch (e) {
      if (e instanceof KeepWritesError) return { kind: 'kept', error: e.error } satisfies Outcome;
      throw e;
    }
  }) as Promise<Outcome>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs a handler directly (internal routes such as uploads pass non-JSON arguments). */
export async function runHandler(
  deps: ServerDeps,
  handler: Handler,
  req: Omit<RpcRequest, 'args'>,
  args: unknown[],
): Promise<RpcResult> {
  const info: RequestInfo = {
    method: req.method,
    nowMs: req.nowMs,
    lang: req.lang,
    ipHash: req.ipHash,
    idempotencyKey: req.idempotencyKey,
    token: req.token,
  };
  for (let run = 1; ; run += 1) {
    try {
      const outcome = await runOnce(deps, handler, info, args);
      if (outcome.kind === 'kept') return { ok: false, error: outcome.error };
      // Started before anything is awaited, so a task's first synchronous part has run when the answer goes out.
      for (const { name, task } of outcome.background) deps.background.start(name, task);
      for (const task of outcome.after) {
        try {
          await task();
        } catch (e) {
          deps.logger.error('after-commit task failed', { method: req.method, error: e });
        }
      }
      return { ok: true, data: outcome.data };
    } catch (e) {
      if (isServiceError(e)) return { ok: false, error: e };
      if (isRetryableDbError(e) && run < MAX_RUNS) {
        await sleep(15 * run + Math.floor(Math.random() * 25));
        continue;
      }
      if (isUniqueViolation(e)) return { ok: false, error: new ServiceError('conflict', 'Already exists') };
      deps.logger.error('rpc failed', { method: req.method, pgCode: pgErrorCode(e), error: e });
      return { ok: false, error: new ServiceError('unknown', 'Something went wrong') };
    }
  }
}

export async function runRpc(deps: ServerDeps, registry: Registry, req: RpcRequest): Promise<RpcResult> {
  const handler = registry.get(req.method);
  if (!handler) return { ok: false, error: new ServiceError('not_found', 'Unknown method') };
  let args: unknown[];
  try {
    args = normalizeArgs(req.args);
  } catch (e) {
    return { ok: false, error: e as ServiceError };
  }
  return runHandler(deps, handler, req, args);
}
