/**
 * Retried writes return the first answer. Iraq's networks drop often (and are cut nationwide on exam
 * days), so an app that did not hear back sends the same write again with the same `Idempotency-Key`
 * header; the server answers from `app.idempotency_keys` instead of booking twice (docs/BACKEND_PLAN.md §11).
 *
 * Only methods marked `idempotent` in their handler use it. Keys are per user and kept for 48 hours.
 */
import { ServiceError } from '@/services/contracts';

import type { RequestContext } from './context';
import { sha256Hex } from './crypto';

export const IDEMPOTENCY_KEEP_MS = 48 * 3_600_000;
const KEY = /^[A-Za-z0-9_-]{8,100}$/;

export function isValidIdempotencyKey(key: string): boolean {
  return KEY.test(key);
}

/**
 * Runs `run` once per (viewer, key): a retry with the same method and arguments gets the stored answer; the
 * same key with a different request is a `conflict`. Failed runs store nothing (their transaction is rolled
 * back), so they can be retried.
 */
export async function withIdempotency<T>(
  ctx: RequestContext,
  key: string,
  args: readonly unknown[],
  run: () => Promise<T>,
): Promise<T> {
  if (!isValidIdempotencyKey(key)) throw new ServiceError('invalid_input', 'Invalid Idempotency-Key');
  const userId = ctx.requireViewer();
  const method = ctx.info.method;
  const requestHash = await sha256Hex(`${method}\n${JSON.stringify(args)}`);
  // Two copies of the same request at once: the second waits here, then finds the first one's answer.
  await ctx.tx`select pg_advisory_xact_lock(hashtextextended(${`idem:${userId}:${key}`}, 0))`;
  const [found] = await ctx.tx<{ method: string; request_hash: string; response: { v: T } }[]>`
    select method, request_hash, response from app.idempotency_keys
    where user_id = ${userId} and key = ${key} and created_at > ${ctx.nowIso(-IDEMPOTENCY_KEEP_MS)}::timestamptz`;
  if (found) {
    if (found.method !== method || found.request_hash !== requestHash) {
      throw new ServiceError('conflict', 'Idempotency-Key was used for another request');
    }
    return found.response.v;
  }
  const result = await run();
  // Wrapped, so `undefined` (void methods) and null round-trip.
  const stored = JSON.parse(JSON.stringify({ v: result ?? null })) as { v: null };
  await ctx.tx`
    insert into app.idempotency_keys (user_id, key, method, request_hash, response, created_at)
    values (${userId}, ${key}, ${method}, ${requestHash}, ${ctx.tx.json(stored)}, ${ctx.nowIso()}::timestamptz)
    on conflict (user_id, key) do update
      set method = excluded.method, request_hash = excluded.request_hash, response = excluded.response,
          created_at = excluded.created_at`;
  return result;
}
