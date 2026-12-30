/**
 * `realtime.poll(after?)`: the signed-in user's realtime events (docs/BACKEND_PLAN.md §6), by polling.
 *
 * Handlers store WHAT changed for each user (`app.user_events`, backend/src/core/events.ts). A poll reads the
 * viewer's refs after the cursor (oldest first, at most 200 events) and builds each one as the viewer sees
 * it NOW, in the request's language (`buildEvents`, backend/src/views/events.ts). A ref whose item the
 * viewer may no longer see is dropped, but the cursor still moves past it. "Is typing" signals older than
 * 10 seconds are not returned (a phone back from the background must not show a stale "X is typing").
 *
 * - Without `after` (a fresh start) nothing is replayed: the answer has no events and the cursor is the
 *   viewer's newest settled event, so the app continues from "now" (screens load current data themselves).
 * - `cursor` is the string '<xid>:<id>' of the last event row read (or `after` when there was none): the
 *   transaction id and the row id, in decimal. Send it back next time. It is opaque to the app. A cursor
 *   that is malformed, or whose transaction id this database has not reached yet (`pg_snapshot_xmax`: it can
 *   only come from another database, e.g. before a restore from backup), is answered `invalid_input`; the app
 *   then starts again without a cursor.
 * - A full page of 200 events means more may be waiting; the app polls again at once.
 *
 * Why this is commit order and cannot skip a row: ids come from a sequence and are taken at insert, so an
 * id says nothing about commit order. The transaction id (`xid`) is taken at the transaction's first write.
 * A poll returns only rows whose xid is below `pg_snapshot_xmin(pg_current_snapshot())`, the oldest
 * transaction still running, and orders them by (xid, id). Every transaction with an xid below that has
 * finished, so all its rows are visible now and will never change. A row that is not visible yet belongs
 * to a transaction that is still running or starts later, so its xid is at or above that bound, and so
 * above every xid this poll returned: the cursor is already behind it. A slow transaction holds back the
 * newer ones until it ends (a delay, never a loss).
 */
import { ServiceError } from '@/services/contracts';
import type { ServiceEvent } from '@/services/types';

import type { RequestContext } from '../core/context';
import type { EventRef } from '../core/events';
import type { ExtraHandlers } from '../rpc/registry';
import { buildEvents } from '../views/events';

/** Most events one poll returns. */
export const POLL_PAGE = 200;
/** Event rows read per round when some are dropped (the page is then topped up from the next rows). */
const MAX_ROUNDS = 5;
/** "Is typing" signals older than this are not delivered. */
export const TYPING_MAX_AGE_MS = 10_000;

export interface PollAnswer {
  events: ServiceEvent[];
  cursor: string;
}

const CURSOR = /^(\d{1,20}):(\d{1,19})$/;
const MAX_XID = 18_446_744_073_709_551_615n; // largest xid8
const MAX_ID = 9_223_372_036_854_775_807n; // largest bigint

interface Cursor {
  xid: string;
  id: string;
}

function cursorArg(value: unknown): Cursor | undefined {
  if (value === undefined) return undefined;
  const match = typeof value === 'string' ? CURSOR.exec(value) : null;
  // The numbers must also fit the database types, or the query would fail with a 500.
  if (!match || BigInt(match[1]) > MAX_XID || BigInt(match[2]) > MAX_ID) throw new ServiceError('invalid_input', 'Invalid cursor');
  return { xid: BigInt(match[1]).toString(), id: BigInt(match[2]).toString() };
}

const cursorText = (c: Cursor) => `${c.xid}:${c.id}`;

async function poll(ctx: RequestContext, afterArg: unknown): Promise<PollAnswer> {
  const viewerId = ctx.requireViewer();
  const after = cursorArg(afterArg);
  if (after !== undefined) {
    // A cursor is made of an xid below the oldest running transaction, so it is always below xmax later on.
    const [known] = await ctx.tx<{ ok: boolean }[]>`select ${after.xid}::xid8 < pg_snapshot_xmax(pg_current_snapshot()) as ok`;
    if (!known?.ok) throw new ServiceError('invalid_input', 'Unknown cursor');
  }

  if (after === undefined) {
    // The output columns are text; `order by` must sort the real columns, so it names them with the table.
    const [row] = await ctx.tx<{ xid: string; id: string }[]>`
      select e.xid::text as xid, e.id::text as id from app.user_events e
      where e.user_id = ${viewerId}::uuid and e.xid < pg_snapshot_xmin(pg_current_snapshot())
      order by e.xid desc, e.id desc
      limit 1`;
    return { events: [], cursor: row ? cursorText(row) : '0:0' };
  }

  const typingSince = ctx.nowIso(-TYPING_MAX_AGE_MS);
  let cursor = after;
  const events: ServiceEvent[] = [];
  for (let round = 0; round < MAX_ROUNDS && events.length < POLL_PAGE; round += 1) {
    const rows = await ctx.tx<{ xid: string; id: string; event: EventRef }[]>`
      select e.xid::text as xid, e.id::text as id, e.event from app.user_events e
      where e.user_id = ${viewerId}::uuid
        and (e.xid, e.id) > (${cursor.xid}::xid8, ${cursor.id}::bigint)
        and e.xid < pg_snapshot_xmin(pg_current_snapshot())
        and ((e.event ->> 'type') <> 'typing' or e.created_at > ${typingSince}::timestamptz)
      order by e.xid, e.id
      limit ${POLL_PAGE - events.length}::int`;
    if (!rows.length) break;
    const built = await buildEvents(
      ctx,
      viewerId,
      rows.map((r) => r.event),
    );
    for (const event of built) if (event) events.push(event);
    const last = rows[rows.length - 1];
    if (last) cursor = { xid: last.xid, id: last.id };
  }
  return { events, cursor: cursorText(cursor) };
}

export const realtimeHandlers: ExtraHandlers = {
  poll: {
    auth: 'user',
    run: (ctx, after) => poll(ctx, after),
  },
};
