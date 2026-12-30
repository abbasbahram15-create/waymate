/**
 * Block relations (`app.user_blocks`). A block hides people from each other in BOTH directions: profiles,
 * drivers, trips, reports and presence (docs/superpowers/plans/2026-12-14-backend.md, review focus 3), and
 * stops new chats and bookings between them.
 */
import type { ID } from '@/services/types';

import type { RequestContext } from '../core/context';
import { uniqueIds } from './shared';

/** `a` blocked `b` or `b` blocked `a`. */
export async function blockedEitherWay(ctx: RequestContext, a: ID | null | undefined, b: ID | null | undefined): Promise<boolean> {
  const [x, y] = [uniqueIds([a])[0], uniqueIds([b])[0]];
  if (!x || !y || x === y) return false;
  const [row] = await ctx.tx<{ blocked: boolean }[]>`
    select exists (
      select 1 from app.user_blocks
      where (blocker_id = ${x}::uuid and blocked_id = ${y}::uuid) or (blocker_id = ${y}::uuid and blocked_id = ${x}::uuid)
    ) as blocked`;
  return Boolean(row?.blocked);
}

/** People hidden from `viewerId`: the ones they blocked and the ones who blocked them. */
export async function hiddenUserIds(ctx: RequestContext, viewerId: ID | null | undefined): Promise<Set<ID>> {
  const viewer = uniqueIds([viewerId])[0];
  if (!viewer) return new Set();
  const rows = await ctx.tx<{ id: ID }[]>`
    select blocked_id as id from app.user_blocks where blocker_id = ${viewer}::uuid
    union
    select blocker_id as id from app.user_blocks where blocked_id = ${viewer}::uuid`;
  return new Set(rows.map((r) => r.id));
}

/** Which of `ids` `blockerId` has blocked (one direction: "blocked by me"). */
export async function blockedBy(
  ctx: RequestContext,
  blockerId: ID | null | undefined,
  ids: Iterable<ID | null | undefined>,
): Promise<Set<ID>> {
  const blocker = uniqueIds([blockerId])[0];
  const list = uniqueIds(ids);
  if (!blocker || !list.length) return new Set();
  const rows = await ctx.tx<{ id: ID }[]>`
    select blocked_id as id from app.user_blocks
    where blocker_id = ${blocker}::uuid and blocked_id = any(${list}::uuid[])`;
  return new Set(rows.map((r) => r.id));
}

/**
 * People whose road reports `viewerId` muted by blocking a report's author through its handle. A mute hides
 * those reports only: it is not a block, so it never changes a profile, chat or booking answer (which would
 * show who the reporter is).
 */
export async function mutedReporterIds(ctx: RequestContext, viewerId: ID | null | undefined): Promise<Set<ID>> {
  const viewer = uniqueIds([viewerId])[0];
  if (!viewer) return new Set();
  const rows = await ctx.tx<{ id: ID }[]>`select muted_id as id from app.report_mutes where user_id = ${viewer}::uuid`;
  return new Set(rows.map((r) => r.id));
}

/** Reporters whose reports are hidden from `viewerId`: blocked either way, or muted by the viewer. */
export async function hiddenReporterIds(ctx: RequestContext, viewerId: ID | null | undefined): Promise<Set<ID>> {
  const [blocked, muted] = await Promise.all([hiddenUserIds(ctx, viewerId), mutedReporterIds(ctx, viewerId)]);
  return new Set([...blocked, ...muted]);
}
