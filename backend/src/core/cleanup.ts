/**
 * Periodic cleanup (`POST /v1/cron/cleanup`, every few minutes from a scheduler such as Supabase Cron or a
 * systemd timer): deletes data that is no longer needed, so the database keeps as little as possible about
 * people (docs/BACKEND_PLAN.md §5), and ends trips that nobody ended:
 *
 * - a started trip older than `LIVE_TRIP_MAX_MS` is completed (the driver forgot to tap): accepted riders who
 *   were not marked as picked up become `completed`, not `no_show`, so both sides can rate;
 * - a scheduled trip whose start window closed (`startWindowState` 'too_late') is cancelled as if the driver
 *   cancelled it (accepted riders count against their reliability, as a manual cancel does); this also frees
 *   the riders, who could otherwise not book that driver again.
 * Each trip runs in its own transaction with the usual locks, messages and events, retried on deadlock like an
 * RPC call; one that fails is logged and the others go on.
 */
import { startWindowState } from '@/utils/trip-window';
import { todayInBaghdad } from '@/utils/time';

import { cancelTripRecord, completeTripRecord, lockTrip, LIVE_TRIP_MAX_MS } from '../ops';
import { runHandler } from '../rpc/runner';
import { purgeQueuedDocuments } from '../services/account-deletion';
import type { RequestContext, ServerDeps } from './context';
import { IDEMPOTENCY_KEEP_MS } from './idempotency';
import { RATE_HITS_KEEP_MS } from './rate-limit';

const DAY = 86_400_000;

export const KEEP = {
  /** Login code rows (they hold the phone number until then). */
  otpRequestsMs: DAY,
  /** Ended sessions. */
  endedSessionsMs: 7 * DAY,
  /** Realtime events: an app offline longer than this refetches everything when it comes back. */
  userEventsMs: 3 * DAY,
  /** Shared positions. */
  presenceMs: 10 * 60_000,
  /** Uploads never used in a verification request. */
  unusedUploadsMs: DAY,
  /** Anonymous speed samples of the traffic layer (the layer itself shows the last hour or so). */
  trafficSamplesMs: DAY,
  /** Profile photos nobody references (a photo is stored in the same transaction that points to it). */
  orphanAvatarsMs: 3_600_000,
} as const;

/** Trips closed per run and kind; the rest follows with the next run, so one run stays short. */
const MAX_TRIPS_PER_RUN = 200;

/** Runs `run` for one trip in its own transaction, as the request runner does (retry on deadlock, events stored). */
async function inOwnTransaction(
  deps: ServerDeps,
  method: string,
  nowMs: number,
  run: (ctx: RequestContext) => Promise<boolean>,
): Promise<boolean> {
  const result = await runHandler(
    deps,
    { auth: 'public', run },
    { method, token: null, lang: 'en', ipHash: null, idempotencyKey: null, nowMs },
    [],
  );
  if (!result.ok) throw result.error;
  return result.data === true;
}

/** Applies `close` to each trip; a failure is logged and the next trip goes on. Returns how many were closed. */
async function closeEach(deps: ServerDeps, what: string, ids: readonly string[], close: (id: string) => Promise<boolean>): Promise<number> {
  let closed = 0;
  for (const id of ids) {
    try {
      if (await close(id)) closed += 1;
    } catch (e) {
      deps.logger.error(`cleanup: could not ${what}`, { tripId: id, error: e });
    }
  }
  return closed;
}

/** Started trips older than `LIVE_TRIP_MAX_MS` are completed. Each is checked again under its lock. */
async function autoCompleteTrips(deps: ServerDeps, nowMs: number): Promise<number> {
  const stale = await deps.db<{ id: string }[]>`
    select id from app.trips
    where status = 'in_progress' and started_at < ${new Date(nowMs - LIVE_TRIP_MAX_MS).toISOString()}::timestamptz
    order by started_at, id
    limit ${MAX_TRIPS_PER_RUN}::int`;
  return closeEach(deps, 'complete a trip', stale.map((t) => t.id), (id) =>
    inOwnTransaction(deps, 'cleanup.completeTrip', nowMs, async (ctx) => {
      const trip = await lockTrip(ctx, id);
      if (!trip || trip.status !== 'in_progress' || !trip.started_at || nowMs - Date.parse(trip.started_at) < LIVE_TRIP_MAX_MS) {
        return false;
      }
      await completeTripRecord(ctx, trip.id, { auto: true });
      return true;
    }),
  );
}

/** Scheduled trips whose start window closed are cancelled (no reason text: reasons are shown untranslated). */
async function expireTrips(deps: ServerDeps, nowMs: number): Promise<number> {
  // A trip dated today is never past its window (it lasts until the end of its day at least), so only earlier
  // dates are looked at; the window itself is judged in code, by the rule the app shares.
  const today = todayInBaghdad(new Date(nowMs));
  const past = await deps.db<{ id: string; date: string; departure_time: string; flex_minutes: number }[]>`
    select id, date, departure_time, flex_minutes from app.trips
    where status = 'scheduled' and date < ${today}::date
    order by date, departure_time, id`;
  const closed = past
    .filter((t) => startWindowState({ date: t.date, departureTime: t.departure_time, flexMinutes: t.flex_minutes }, nowMs) === 'too_late')
    .slice(0, MAX_TRIPS_PER_RUN);
  return closeEach(deps, 'cancel an expired trip', closed.map((t) => t.id), (id) =>
    inOwnTransaction(deps, 'cleanup.expireTrip', nowMs, async (ctx) => {
      const trip = await lockTrip(ctx, id);
      const times = trip && { date: trip.date, departureTime: trip.departure_time, flexMinutes: trip.flex_minutes };
      if (!trip || !times || trip.status !== 'scheduled' || startWindowState(times, ctx.now()) !== 'too_late') return false;
      await cancelTripRecord(ctx, trip.id);
      return true;
    }),
  );
}

export async function cleanup(deps: ServerDeps, nowMs: number): Promise<Record<string, number>> {
  const iso = (offsetMs: number) => new Date(nowMs - offsetMs).toISOString();
  const db = deps.db;
  const counts: Record<string, number> = {};
  counts.tripsAutoCompleted = await autoCompleteTrips(deps, nowMs);
  counts.tripsExpired = await expireTrips(deps, nowMs);
  // Safety net: a live position can only belong to a started trip.
  counts.tripLive = (
    await db`
      delete from app.trip_live l using app.trips t
      where t.id = l.trip_id and t.status <> 'in_progress'`
  ).count;
  counts.otpRequests = (await db`delete from app.otp_requests where created_at < ${iso(KEEP.otpRequestsMs)}::timestamptz`).count;
  counts.otpLockouts = (await db`delete from app.otp_lockouts where locked_until < ${iso(0)}::timestamptz`).count;
  counts.sessions = (
    await db`
      delete from app.sessions
      where expires_at < ${iso(KEEP.endedSessionsMs)}::timestamptz or revoked_at < ${iso(KEEP.endedSessionsMs)}::timestamptz`
  ).count;
  counts.rateHits = (await db`delete from app.rate_hits where at < ${iso(RATE_HITS_KEEP_MS)}::timestamptz`).count;
  counts.idempotencyKeys = (
    await db`delete from app.idempotency_keys where created_at < ${iso(IDEMPOTENCY_KEEP_MS)}::timestamptz`
  ).count;
  counts.userEvents = (await db`delete from app.user_events where created_at < ${iso(KEEP.userEventsMs)}::timestamptz`).count;
  counts.presence = (await db`delete from app.presence where last_seen_at < ${iso(KEEP.presenceMs)}::timestamptz`).count;
  const unused = await db<{ id: string; storage_path: string }[]>`
    delete from app.uploads where used_at is null and created_at < ${iso(KEEP.unusedUploadsMs)}::timestamptz
    returning id, storage_path`;
  for (const u of unused) {
    try {
      await deps.documents.delete(u.storage_path);
    } catch (e) {
      deps.logger.warn('cleanup: could not delete an upload', { uploadId: u.id, error: e });
    }
  }
  counts.uploads = unused.length;
  counts.trafficSamples = (await db`delete from app.traffic_samples where sampled_at < ${iso(KEEP.trafficSamplesMs)}::timestamptz`).count;
  counts.avatars = (
    await db`
      delete from app.avatars a
      where a.created_at < ${iso(KEEP.orphanAvatarsMs)}::timestamptz
        and not exists (select 1 from app.users u where u.avatar_url = 'avatar:' || a.id::text)`
  ).count;
  // Files of deleted accounts that could not be removed right after the deletion committed.
  counts.documents = await purgeQueuedDocuments(deps);
  return counts;
}
