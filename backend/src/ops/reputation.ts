/** Community points (`addReputation` in src/services/mock/ops.ts; points in src/services/rules/reputation.ts). */
import type { ID } from '@/services/types';

import type { RequestContext } from '../core/context';
import { emitMeChanged } from './emit';

/**
 * Adds `points` (negative to take back) to the user's reputation, never below 0, and tells them
 * (`me.updated`). Returns the new value, or null for a deleted or unknown account.
 */
export async function addReputation(ctx: RequestContext, userId: ID, points: number): Promise<number | null> {
  const delta = Math.trunc(points);
  const [row] = await ctx.tx<{ reputation: number }[]>`
    update app.users set reputation = greatest(0, reputation + ${delta}::int)
    where id = ${userId}::uuid and deleted_at is null
    returning reputation`;
  if (!row) return null;
  emitMeChanged(ctx, userId);
  return row.reputation;
}
