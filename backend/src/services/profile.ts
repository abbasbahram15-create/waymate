/**
 * Profile, blocking and user reports (docs/BACKEND_PLAN.md §4 ProfileService; behaviour reference:
 * src/services/mock/profile.ts).
 *
 * - `getMe` is the only place a phone number is returned, and only to its owner.
 * - A block hides two people from each other in BOTH directions (profiles, lists, trips, reports, presence), and
 *   settles the open booking requests between them at once.
 * - `block`, `unblock` and `reportUser` accept the opaque reporter handle `reporter:<reportId>` of a report view.
 *   A block made through that handle is only a *mute* of the reporter's road reports (`app.report_mutes`): a
 *   real block would make every other screen answer "not found" for exactly that person, which would link the
 *   report (an exact place and time) to a known person.
 * - `updateMe` stores the privacy settings (`visibility`, `shareDriverArea`); going `ghost` removes the live
 *   presence row in the same transaction.
 */
import { ServiceError } from '@/services/contracts';
import type { LanguageCode, Me, Place } from '@/services/types';
import { isInIraq } from '@/utils/geo';
import { LIMITS, parseInput, schemas } from '@/utils/validation';

import { AVATAR_STORED_PREFIX, avatarPublicUrl, isAvatarDataUri, parseAvatarDataUri } from '../core/avatars';
import type { RequestContext } from '../core/context';
import { newUuid } from '../core/crypto';
import { keepWrites } from '../core/errors';
import { isUuid, REPORTER_HANDLE_PREFIX, requireUuid } from '../core/ids';
import { RATE_LIMITS, rateLimit } from '../core/rate-limit';
import type { ProfileHandlers } from '../rpc/registry';
import { cancelBookingRecord, declineBooking, emitMeChanged } from '../ops';
import { lockPair } from '../ops/bookings';
import { blockedEitherWay, buildMe, loadUsers, mutedReporterView, publicProfile, resolveUserRef } from '../views';

type JsonParam = Parameters<RequestContext['tx']['json']>[0];
type AltNames = Partial<Record<LanguageCode, string>>;

/** A value for a jsonb column without `undefined` members. */
function jsonOf(ctx: RequestContext, value: unknown) {
  return ctx.tx.json(JSON.parse(JSON.stringify(value)) as JsonParam);
}

/** The place as stored: the app's own shape, with its kind fixed to home or work. */
function storedPlace(place: Place, kind: 'home' | 'work', field: string): Place {
  if (!isInIraq(place.location)) {
    throw new ServiceError('invalid_input', 'The place must be inside Iraq', { details: { field } });
  }
  return { ...place, kind };
}

function avatarError(issue: 'unsupported' | 'too_big'): ServiceError {
  return new ServiceError('invalid_input', 'Invalid avatarUrl', { details: { field: 'avatarUrl', issues: [issue] } });
}

type AvatarChange = { kind: 'keep' } | { kind: 'remove' } | { kind: 'set'; photo: ReturnType<typeof parseAvatarDataUri> };

/**
 * Judges the profile photo part of `updateMe` before anything is written. `requested`: undefined leaves it, null
 * removes it, the user's own current URL leaves it, a JPEG/PNG data URI becomes a new stored photo; every other
 * string is refused (a URL would make other people's phones load whatever address the client chose).
 *
 * The rate hit is counted before the work, so a stream of broken pictures cannot be used to keep the server busy,
 * and it is kept (`keepWrites`) when the picture is refused: the hit is a write of this request and would roll back
 * with the error, so broken pictures would never count. `keepWrites` commits everything written so far, which is
 * why nothing else of the patch may be written before this runs.
 */
async function judgeAvatar(
  ctx: RequestContext,
  userId: string,
  requested: string | null | undefined,
  currentStored: string | null,
): Promise<AvatarChange> {
  if (requested === undefined) return { kind: 'keep' };
  if (requested === null) return { kind: 'remove' };
  if (requested === avatarPublicUrl(ctx.config, currentStored)) return { kind: 'keep' };
  if (requested.length > LIMITS.dataUriMax) throw avatarError('too_big');
  if (!isAvatarDataUri(requested)) throw avatarError('unsupported');
  await rateLimit(ctx, `avatar:${userId}`, RATE_LIMITS.avatarUpdates, 'Too many photo changes');
  try {
    return { kind: 'set', photo: parseAvatarDataUri(requested) };
  } catch (e) {
    if (e instanceof ServiceError) throw keepWrites(e);
    throw e;
  }
}

async function storeAvatar(ctx: RequestContext, userId: string, change: AvatarChange): Promise<void> {
  if (change.kind === 'keep') return;
  if (change.kind === 'remove') {
    await ctx.tx`update app.users set avatar_url = null where id = ${userId}::uuid`;
    await ctx.tx`delete from app.avatars where user_id = ${userId}::uuid`;
    return;
  }
  const id = newUuid();
  await ctx.tx`
    insert into app.avatars (id, user_id, mime, bytes, created_at)
    values (${id}::uuid, ${userId}::uuid, ${change.photo.mime}, ${change.photo.bytes}, ${ctx.nowIso()}::timestamptz)`;
  await ctx.tx`update app.users set avatar_url = ${`${AVATAR_STORED_PREFIX}${id}`} where id = ${userId}::uuid`;
  await ctx.tx`delete from app.avatars where user_id = ${userId}::uuid and id <> ${id}::uuid`;
}

async function requireExistingUser(ctx: RequestContext, userId: string): Promise<void> {
  const [row] = await ctx.tx<{ id: string }[]>`select id from app.users where id = ${userId}::uuid and deleted_at is null`;
  if (!row) throw new ServiceError('not_found', 'No such user');
}

function blocksKey(userId: string): string {
  return `blocks:${userId}`;
}

function isReporterHandle(ref: string): boolean {
  return ref.startsWith(REPORTER_HANDLE_PREFIX);
}

/**
 * Takes back a mute. `ref` is the handle of the report the mute was made through (the id its blocked-list entry
 * carries), or of any other live report of the same reporter. Always silent when nothing was muted, so the answer
 * says nothing about who a report's author is.
 */
async function unmuteReporter(ctx: RequestContext, viewer: string, ref: string): Promise<void> {
  const reportId = ref.slice(REPORTER_HANDLE_PREFIX.length);
  // The entry's own id works even after that report is gone.
  if (isUuid(reportId)) {
    const done = await ctx.tx<{ muted_id: string }[]>`
      delete from app.report_mutes where user_id = ${viewer}::uuid and via_report_id = ${reportId.toLowerCase()}::uuid
      returning muted_id`;
    if (done.length) return;
  }
  const reporterId = await resolveUserRef(ctx, ref);
  await ctx.tx`delete from app.report_mutes where user_id = ${viewer}::uuid and muted_id = ${reporterId}::uuid`;
}

/**
 * Open booking requests between a blocker and the person they blocked are settled at once, so nobody keeps
 * waiting on an answer that cannot come: the blocker as driver declines, the blocker as rider cancels. Confirmed
 * bookings stay as they are. The caller holds the pair lock (`lockPair`), so no new request between the two can
 * commit unseen. Each booking is re-checked under the trip lock by the operation (trip first, then booking, like
 * every writer) and settled only if it is still `requested`: one the driver just confirmed, or that was answered
 * or cancelled a moment ago, is skipped.
 */
async function settleRequestsBetween(ctx: RequestContext, blocker: string, blocked: string): Promise<void> {
  const open = await ctx.tx<{ id: string; driver_id: string }[]>`
    select id, driver_id from app.bookings
    where status = 'requested'
      and ((driver_id = ${blocker}::uuid and rider_id = ${blocked}::uuid) or (rider_id = ${blocker}::uuid and driver_id = ${blocked}::uuid))
    order by trip_id, id`;
  for (const booking of open) {
    try {
      if (booking.driver_id === blocker) await declineBooking(ctx, booking.id);
      else await cancelBookingRecord(ctx, booking.id, 'rider', undefined, 'requested');
    } catch (e) {
      if (!(e instanceof ServiceError) || e.code !== 'conflict') throw e;
    }
  }
}

export const profileHandlers: ProfileHandlers = {
  getMe: {
    auth: 'user',
    async run(ctx) {
      const viewer = ctx.requireViewer();
      const me: Me | null = await buildMe(ctx, viewer);
      if (!me) throw new ServiceError('unauthorized', 'Sign in first');
      return me;
    },
  },

  updateMe: {
    auth: 'user',
    async run(ctx, patch) {
      const viewer = ctx.requireViewer();
      // The app's input check only knows https image addresses; our own photo URL may be http in development and
      // the photo itself is judged by `applyAvatar`, so a text value is taken out of the patch before the check.
      const rawPatch = typeof patch === 'object' && patch !== null ? (patch as Record<string, unknown>) : null;
      const avatarText = typeof rawPatch?.avatarUrl === 'string' ? rawPatch.avatarUrl.trim() : undefined;
      const input = parseInput(schemas.updateMe, rawPatch && avatarText !== undefined ? { ...rawPatch, avatarUrl: undefined } : patch);
      const homePlace = input.homePlace ? storedPlace(input.homePlace, 'home', 'homePlace') : input.homePlace;
      const workPlace = input.workPlace ? storedPlace(input.workPlace, 'work', 'workPlace') : input.workPlace;

      const [current] = await ctx.tx<{ display_name: string; alt_names: AltNames | null; avatar_url: string | null }[]>`
        select display_name, alt_names, avatar_url from app.users where id = ${viewer}::uuid and deleted_at is null for update`;
      if (!current) throw new ServiceError('unauthorized', 'Sign in first');

      // The picture is judged before anything is written (see `judgeAvatar`).
      const avatar = await judgeAvatar(ctx, viewer, avatarText ?? input.avatarUrl, current.avatar_url);

      let displayName = current.display_name;
      let altNames: AltNames = current.alt_names ?? {};
      if (input.displayName !== undefined) {
        // Spellings in other scripts belonged to the old name.
        if (input.displayName !== current.display_name && input.altNames === undefined) altNames = {};
        displayName = input.displayName;
      }
      if (input.altNames !== undefined) altNames = { ...input.altNames };

      // One statement; a column the patch does not mention keeps its value.
      await ctx.tx`
        update app.users set
          display_name = ${displayName},
          alt_names = ${jsonOf(ctx, altNames)}::jsonb,
          languages = case when ${input.languages !== undefined}::boolean then ${input.languages ?? ['en']}::text[] else languages end,
          home_place = case when ${homePlace !== undefined}::boolean then ${homePlace ? jsonOf(ctx, homePlace) : null}::jsonb else home_place end,
          work_place = case when ${workPlace !== undefined}::boolean then ${workPlace ? jsonOf(ctx, workPlace) : null}::jsonb else work_place end,
          visibility = case when ${input.visibility !== undefined}::boolean then ${input.visibility ?? 'visible'} else visibility end,
          share_driver_area = case when ${input.shareDriverArea !== undefined}::boolean then ${input.shareDriverArea ?? true}::boolean else share_driver_area end,
          updated_at = ${ctx.nowIso()}::timestamptz
        where id = ${viewer}::uuid`;
      // A ghost is seen by nobody: their live position goes now, not when it ages out.
      if (input.visibility === 'ghost') await ctx.tx`delete from app.presence where user_id = ${viewer}::uuid`;
      await storeAvatar(ctx, viewer, avatar);
      emitMeChanged(ctx, viewer);
      const me = await buildMe(ctx, viewer);
      if (!me) throw new ServiceError('unauthorized', 'Sign in first');
      return me;
    },
  },

  getPublicProfile: {
    auth: 'user',
    async run(ctx, userIdArg) {
      const viewer = ctx.requireViewer();
      const userId = requireUuid(parseInput(schemas.id, userIdArg), 'User');
      const user = (await loadUsers(ctx, [userId])).get(userId);
      if (!user) throw new ServiceError('not_found', 'No such user');
      if (userId !== viewer) {
        // Suspended people and people on either side of a block do not exist for each other.
        if (user.suspended_at || (await blockedEitherWay(ctx, viewer, userId))) {
          throw new ServiceError('not_found', 'No such user');
        }
      }
      return publicProfile(ctx, user);
    },
  },

  block: {
    auth: 'user',
    async run(ctx, userIdArg) {
      const viewer = ctx.requireViewer();
      const ref = parseInput(schemas.id, userIdArg);
      await rateLimit(ctx, blocksKey(viewer), RATE_LIMITS.blocks, 'Too many block changes');
      const userId = await resolveUserRef(ctx, ref);
      if (userId === viewer) {
        throw new ServiceError('invalid_input', 'Cannot block yourself', { details: { field: 'userId' } });
      }
      if (isReporterHandle(ref)) {
        // Answers like any other block and stores no block: the reporter stays unidentified.
        await ctx.tx`
          insert into app.report_mutes (user_id, muted_id, via_report_id, created_at)
          values (${viewer}::uuid, ${userId}::uuid, ${ref.slice(REPORTER_HANDLE_PREFIX.length).toLowerCase()}::uuid, ${ctx.nowIso()}::timestamptz)
          on conflict do nothing`;
        return;
      }
      await requireExistingUser(ctx, userId);
      // Before the block is stored and the bookings are read: a booking request between the two takes the same
      // lock before its block check, so it either commits first (and is settled below) or sees the block.
      await lockPair(ctx, viewer, userId);
      await ctx.tx`
        insert into app.user_blocks (blocker_id, blocked_id, created_at)
        values (${viewer}::uuid, ${userId}::uuid, ${ctx.nowIso()}::timestamptz)
        on conflict do nothing`;
      await settleRequestsBetween(ctx, viewer, userId);
    },
  },

  unblock: {
    auth: 'user',
    async run(ctx, userIdArg) {
      const viewer = ctx.requireViewer();
      const ref = parseInput(schemas.id, userIdArg);
      await rateLimit(ctx, blocksKey(viewer), RATE_LIMITS.blocks, 'Too many block changes');
      if (isReporterHandle(ref)) {
        await unmuteReporter(ctx, viewer, ref);
        return;
      }
      const userId = requireUuid(ref, 'User');
      await ctx.tx`delete from app.user_blocks where blocker_id = ${viewer}::uuid and blocked_id = ${userId}::uuid`;
    },
  },

  listBlocked: {
    auth: 'user',
    async run(ctx) {
      const viewer = ctx.requireViewer();
      const [rows, mutes] = await Promise.all([
        ctx.tx<{ blocked_id: string }[]>`
          select blocked_id from app.user_blocks where blocker_id = ${viewer}::uuid order by created_at desc, blocked_id`,
        ctx.tx<{ muted_id: string; via_report_id: string; created_at: string }[]>`
          select muted_id, via_report_id, created_at from app.report_mutes
          where user_id = ${viewer}::uuid order by created_at desc, via_report_id`,
      ]);
      const users = await loadUsers(ctx, [...rows.map((r) => r.blocked_id), ...mutes.map((m) => m.muted_id)]);
      const blocked = rows.flatMap((r) => {
        const user = users.get(r.blocked_id);
        return user && !user.deleted_at ? [publicProfile(ctx, user)] : [];
      });
      // One opaque entry per muted reporter, named like their reports are: nothing here says who they are.
      const muted = mutes.flatMap((m) => {
        const user = users.get(m.muted_id);
        return user && !user.deleted_at ? [mutedReporterView(ctx, user, m.via_report_id, m.created_at)] : [];
      });
      return [...blocked, ...muted];
    },
  },

  reportUser: {
    auth: 'user',
    async run(ctx, userIdArg, reasonArg, detailsArg) {
      const viewer = ctx.requireViewer();
      const input = parseInput(schemas.reportUser, { userId: userIdArg, reason: reasonArg, details: detailsArg });
      const targetId = await resolveUserRef(ctx, input.userId);
      if (targetId === viewer) {
        throw new ServiceError('invalid_input', 'Cannot report yourself', { details: { field: 'userId' } });
      }
      await requireExistingUser(ctx, targetId);
      await rateLimit(ctx, `userReport:${viewer}`, RATE_LIMITS.userReports, 'Too many reports');
      await ctx.tx`
        insert into app.user_reports (reporter_id, target_id, reason, details, created_at)
        values (${viewer}::uuid, ${targetId}::uuid, ${input.reason}, ${input.details ?? null}, ${ctx.nowIso()}::timestamptz)`;
    },
  },
};
