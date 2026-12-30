/**
 * Account deletion (App Store / Play requirement, docs/BACKEND_PLAN.md §11), one transaction:
 *
 * - open trips of the driver (scheduled or in progress) are cancelled and the rider's open bookings are
 *   cancelled with the normal system messages and events (`cancelTripRecord`, `cancelBookingRecord`), so
 *   the other side is told. A rider who was already picked up stays on the trip (it ends normally);
 * - the account is anonymised, not removed: phone, name, alt names, avatar, home and work places are gone,
 *   `deleted_at` is set. Rows the other side relies on stay (chats, bookings, trips) and show the person as
 *   "Deleted user" with a neutral profile (backend/src/views/people.ts);
 * - driver: bases (and their exact points), verification documents and uploads (rows now, files after the
 *   commit: see `purgeQueuedDocuments`), plate, bio and notes are removed; the car row stays (trips hang on
 *   it) with a placeholder plate;
 * - exact places the person typed in rows that stay (pickup and drop-off of their bookings, start and end of
 *   their trips) are reduced to the 500 m cell and its area name; location messages they sent are deleted;
 *   notes and review comments they wrote are removed;
 * - removed: hazard reports and their votes and thanks, blocks and report mutes (both ways), presence, devices, sessions
 *   (revoked), reviews about them, idempotency keys, rate-limit counters, queued notifications, stored
 *   events, pending login codes of their number.
 * Kept: the text of chat messages they sent and reports about people they filed (moderation records), the
 * HMACs of login rate limits, and an audit line with the user id.
 */
import { PRIVACY_GRID_M } from '@/config/app';
import { ServiceError } from '@/services/contracts';
import type { ID, LatLng } from '@/services/types';
import { snapToGrid } from '@/utils/privacy';

import type { RequestContext, ServerDeps } from '../core/context';
import { areaNameAt } from '../core/places';
import { cancelBookingRecord, cancelTripRecord } from '../ops';
import { ACTIVE_BOOKING } from '../views/shared';

/** Files of one transaction are deleted after it committed; paths that could not be deleted stay queued. */
export async function purgeQueuedDocuments(
  deps: Pick<ServerDeps, 'db' | 'documents' | 'logger'>,
  paths?: readonly string[],
): Promise<number> {
  const queued = paths
    ? [...paths]
    : (await deps.db<{ storage_path: string }[]>`select storage_path from app.document_deletions order by queued_at limit 200`).map(
        (r) => r.storage_path,
      );
  let removed = 0;
  for (const path of queued) {
    try {
      await deps.documents.delete(path);
      await deps.db`delete from app.document_deletions where storage_path = ${path}`;
      removed += 1;
    } catch (e) {
      deps.logger.error('could not delete a stored document', { path, error: e });
    }
  }
  return removed;
}

function cell(lat: number, lng: number): LatLng {
  return snapToGrid({ latitude: lat, longitude: lng }, PRIVACY_GRID_M.driverBase);
}

async function cancelOpenWork(ctx: RequestContext, userId: ID): Promise<void> {
  // Locked in id order, then each trip's bookings (trip before booking, like every writer).
  const trips = await ctx.tx<{ id: ID }[]>`
    select id from app.trips where driver_id = ${userId}::uuid and status in ('scheduled', 'in_progress')
    order by id for update`;
  for (const trip of trips) await cancelTripRecord(ctx, trip.id);

  const bookings = await ctx.tx<{ id: ID }[]>`
    select id from app.bookings
    where rider_id = ${userId}::uuid and status = any(${[...ACTIVE_BOOKING]}::text[]) and picked_up_at is null
    order by created_at, id`;
  for (const booking of bookings) {
    try {
      await cancelBookingRecord(ctx, booking.id, 'rider');
    } catch (e) {
      // The driver answered or the trip changed a moment ago: nothing left to cancel.
      if (!(e instanceof ServiceError) || e.code !== 'conflict') throw e;
    }
  }
}

/** Places the person typed in rows that stay become area + cell centre; their free-text notes go. */
async function reducePlaces(ctx: RequestContext, userId: ID): Promise<void> {
  const bookings = await ctx.tx<
    { id: ID; pickup_lat: number; pickup_lng: number; dropoff_lat: number | null; dropoff_lng: number | null }[]
  >`select id, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng from app.bookings where rider_id = ${userId}::uuid`;
  for (const b of bookings) {
    const pickup = cell(b.pickup_lat, b.pickup_lng);
    const drop = b.dropoff_lat !== null && b.dropoff_lng !== null ? cell(b.dropoff_lat, b.dropoff_lng) : null;
    await ctx.tx`
      update app.bookings
      set pickup_label = ${areaNameAt(pickup, ctx.lang)}, pickup_lat = ${pickup.latitude}::float8, pickup_lng = ${pickup.longitude}::float8,
          dropoff_label = ${drop ? areaNameAt(drop, ctx.lang) : null},
          dropoff_lat = ${drop?.latitude ?? null}::float8, dropoff_lng = ${drop?.longitude ?? null}::float8,
          note = null
      where id = ${b.id}::uuid`;
  }
  const trips = await ctx.tx<{ id: ID; from_lat: number; from_lng: number; to_lat: number; to_lng: number }[]>`
    select id, from_lat, from_lng, to_lat, to_lng from app.trips where driver_id = ${userId}::uuid`;
  for (const t of trips) {
    const from = cell(t.from_lat, t.from_lng);
    const to = cell(t.to_lat, t.to_lng);
    await ctx.tx`
      update app.trips
      set from_label = ${areaNameAt(from, ctx.lang)}, from_lat = ${from.latitude}::float8, from_lng = ${from.longitude}::float8,
          to_label = ${areaNameAt(to, ctx.lang)}, to_lat = ${to.latitude}::float8, to_lng = ${to.longitude}::float8,
          note = null
      where id = ${t.id}::uuid`;
  }
}

/** Tells the other side that the person's name changed ("Deleted user"): their chats and bookings refresh. */
async function notifyCounterparts(ctx: RequestContext, userId: ID, threadIds: readonly ID[]): Promise<void> {
  const others = await ctx.tx<{ thread_id: ID; user_id: ID }[]>`
    select thread_id, user_id from app.thread_participants
    where thread_id = any(${threadIds as ID[]}::uuid[]) and user_id <> ${userId}::uuid`;
  for (const o of others) ctx.emit([o.user_id], { type: 'thread.upserted', threadId: o.thread_id });
  const bookings = await ctx.tx<{ id: ID; rider_id: ID; driver_id: ID }[]>`
    select id, rider_id, driver_id from app.bookings
    where rider_id = ${userId}::uuid or driver_id = ${userId}::uuid`;
  for (const b of bookings) {
    ctx.emit([b.rider_id === userId ? b.driver_id : b.rider_id], { type: 'booking.upserted', bookingId: b.id });
  }
}

export async function deleteAccount(ctx: RequestContext): Promise<void> {
  const userId = ctx.requireViewer();
  const now = ctx.nowIso();
  const [user] = await ctx.tx<{ phone_e164: string | null; deleted_at: string | null }[]>`
    select phone_e164, deleted_at from app.users where id = ${userId}::uuid for update`;
  if (!user || user.deleted_at) return; // asked twice at once: the first one did it

  await cancelOpenWork(ctx, userId);
  await reducePlaces(ctx, userId);

  // Chats: the other side keeps the text, not the places the person shared.
  const threads = await ctx.tx<{ thread_id: ID }[]>`
    select thread_id from app.thread_participants where user_id = ${userId}::uuid`;
  await ctx.tx`delete from app.messages where sender_id = ${userId}::uuid and kind = 'location'`;

  // Reports: the reporter is the link to the person, so the reports go (voters hear that they are gone).
  const reports = await ctx.tx<{ id: ID }[]>`
    select id from app.reports where reporter_id = ${userId}::uuid and removed_at is null and expires_at > ${now}::timestamptz`;
  for (const r of reports) {
    const audience = await ctx.tx<{ user_id: ID }[]>`
      select user_id from app.report_votes where report_id = ${r.id}::uuid
      union select user_id from app.report_thanks where report_id = ${r.id}::uuid`;
    ctx.emit(
      audience.map((a) => a.user_id),
      { type: 'report.removed', reportId: r.id },
    );
  }
  await ctx.tx`delete from app.reports where reporter_id = ${userId}::uuid`;
  await ctx.tx`delete from app.report_votes where user_id = ${userId}::uuid`;
  await ctx.tx`delete from app.report_thanks where user_id = ${userId}::uuid`;
  await ctx.tx`delete from app.reviews where subject_id = ${userId}::uuid`;
  await ctx.tx`update app.reviews set comment = null where author_id = ${userId}::uuid`;

  // Driver data. Files are queued in this transaction and deleted after it commits.
  const queued = await ctx.tx<{ storage_path: string }[]>`
    insert into app.document_deletions (storage_path, queued_at)
    select storage_path, ${now}::timestamptz from (
      select storage_path from app.verification_docs where user_id = ${userId}::uuid
      union select storage_path from app.uploads where user_id = ${userId}::uuid
    ) p
    on conflict do nothing
    returning storage_path`;
  await ctx.tx`delete from app.verification_docs where user_id = ${userId}::uuid`;
  await ctx.tx`delete from app.uploads where user_id = ${userId}::uuid`;
  await ctx.tx`delete from app.driver_bases where user_id = ${userId}::uuid`;
  await ctx.tx`delete from app.avatars where user_id = ${userId}::uuid`;
  await ctx.tx`
    update app.drivers
    set plate_full = 'XX', plate_key = ${`DELETED${userId.replaceAll('-', '').toUpperCase()}`},
        verification = 'unverified', rejection_reason = null, bio = null, preference_note = null,
        permit_expires_on = null, updated_at = ${now}::timestamptz
    where user_id = ${userId}::uuid`;

  // The person.
  await ctx.tx`delete from app.user_blocks where blocker_id = ${userId}::uuid or blocked_id = ${userId}::uuid`;
  await ctx.tx`delete from app.report_mutes where user_id = ${userId}::uuid or muted_id = ${userId}::uuid`;
  await ctx.tx`delete from app.presence where user_id = ${userId}::uuid`;
  await ctx.tx`delete from app.devices where user_id = ${userId}::uuid`;
  await ctx.tx`delete from app.notification_outbox where user_id = ${userId}::uuid`;
  await ctx.tx`delete from app.idempotency_keys where user_id = ${userId}::uuid`;
  await ctx.tx`delete from app.rate_hits where right(key, 36) = ${userId}`;
  if (user.phone_e164) await ctx.tx`delete from app.otp_requests where phone_e164 = ${user.phone_e164}`;
  await ctx.tx`update app.sessions set revoked_at = ${now}::timestamptz where user_id = ${userId}::uuid and revoked_at is null`;
  await ctx.tx`
    update app.users
    set phone_e164 = null, display_name = '', alt_names = '{}'::jsonb, avatar_url = null, languages = array['en']::text[],
        rating_sum = 0, rating_count = 0, reputation = 0, home_place = null, work_place = null,
        visibility = 'ghost', share_driver_area = false, updated_at = ${now}::timestamptz, deleted_at = ${now}::timestamptz
    where id = ${userId}::uuid`;
  await ctx.tx`
    insert into app.audit_log (actor, action, target, created_at)
    values (${`user:${userId}`}, 'account.deleted', ${`user:${userId}`}, ${now}::timestamptz)`;

  await notifyCounterparts(
    ctx,
    userId,
    threads.map((t) => t.thread_id),
  );

  // After the commit: files out of the store, and the events other requests of this one's cancellations
  // addressed to this person (they can never poll again).
  const paths = queued.map((q) => q.storage_path);
  const { db } = ctx.deps;
  ctx.afterCommit(async () => {
    await db`delete from app.user_events where user_id = ${userId}::uuid`;
    await purgeQueuedDocuments(ctx.deps, paths);
  });
}
