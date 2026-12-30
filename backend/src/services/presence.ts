/**
 * People nearby (docs/BACKEND_PLAN.md §4 PresenceService, §5; behaviour reference: src/services/mock/presence.ts).
 *
 * Privacy rules enforced here:
 * - The exact position is never stored: it is snapped to the 300 m grid on arrival (`app.presence` has only
 *   the cell centre and a heading rounded to 15 degrees). The table is unlogged and entries count for 2 minutes.
 * - Ghost mode stores nothing (and removes what is there): no presence, no speed sample.
 * - People are shown under a handle that is NOT their user id and rotates every 10-15 minutes (and after a
 *   gap), so nobody can be followed for long. A viewer never sees themself, people they blocked, people who
 *   blocked them, suspended or deleted accounts.
 * - `taxi` only for verified drivers who share their area (checked again when read); anonymous people appear
 *   with a neutral colour and never as taxi.
 * - A speed sample goes to `app.traffic_samples` WITHOUT a user id: only the 300 m cell and a per-hour hash that
 *   lets the server count distinct contributors (k-anonymity of the traffic layer, see reports.ts).
 * - A driver with a trip in progress also gets their position stored for the riders on that trip
 *   (`recordDriverPosition`, full precision, riders only; never part of presence).
 */
import { PRIVACY_GRID_M } from '@/config/app';
import { ServiceError } from '@/services/contracts';
import type { NearbyUser } from '@/services/types';
import { carColors } from '@/theme/tokens';
import { cellKey } from '@/utils/geo';
import { snapToGrid } from '@/utils/privacy';
import { parseInput, schemas } from '@/utils/validation';

import type { RequestContext } from '../core/context';
import { hmacHex, newUuid, randomIndex } from '../core/crypto';
import { RATE_LIMITS, rateLimit } from '../core/rate-limit';
import { recordDriverPosition } from '../ops';
import type { PresenceHandlers } from '../rpc/registry';
import { MAX_AREA_RADIUS_M } from './reports';

/** A shared position is shown for this long. */
export const PRESENCE_TTL_MS = 2 * 60_000;
const ROTATE_MIN_MS = 10 * 60_000;
const ROTATE_MAX_MS = 15 * 60_000;
const MAX_NEARBY = 200;
/** Below this speed a person is not "in traffic" (parked, walking): no speed sample. */
const SAMPLE_MIN_KMH = 1;

/** Direction of travel at 15 degree steps (the exact direction is not kept). */
function roundedHeading(heading: number | undefined): number | null {
  if (heading === undefined || !Number.isFinite(heading)) return null;
  return (Math.round((((heading % 360) + 360) % 360) / 15) * 15) % 360;
}

/** A speed sample of this moving person, anonymous: 300 m cell + per-hour contributor hash, no user id. */
async function recordSpeedSample(
  ctx: RequestContext,
  userId: string,
  cell: { latitude: number; longitude: number },
  heading: number | null,
  speedKmh: number,
): Promise<void> {
  const hour = Math.floor(ctx.now() / 3_600_000);
  const contributor = (await hmacHex(ctx.config.pepper, `traffic:${userId}:${hour}`)).slice(0, 32);
  await ctx.tx`
    insert into app.traffic_samples (cell, cell_lat, cell_lng, heading, speed_kmh, contributor, sampled_at)
    values (${cellKey(cell, PRIVACY_GRID_M.nearbyUser)}, ${cell.latitude}::float8, ${cell.longitude}::float8,
            ${heading}::real, ${speedKmh}::real, ${contributor}, ${ctx.nowIso()}::timestamptz)`;
}

export const presenceHandlers: PresenceHandlers = {
  listNearby: {
    // Signed-in people only: the list is as private as the app map, but needs no public scraping surface.
    auth: 'user',
    async run(ctx, centerArg, radiusArg) {
      const viewer = ctx.requireViewer();
      const center = parseInput(schemas.latLng, centerArg);
      const radiusM = Math.min(parseInput(schemas.radiusM, radiusArg), MAX_AREA_RADIUS_M);
      const rows = await ctx.tx<
        {
          handle: string;
          cell_lat: number;
          cell_lng: number;
          heading: number | null;
          kind: NearbyUser['kind'];
          last_seen_at: string;
          avatar_color: string;
          visibility: string;
          share_driver_area: boolean;
          verification: string | null;
        }[]
      >`
        select p.handle, p.cell_lat, p.cell_lng, p.heading, p.kind, p.last_seen_at, u.avatar_color, u.visibility,
               u.share_driver_area, d.verification
        from app.presence p
        join app.users u on u.id = p.user_id
        left join app.drivers d on d.user_id = p.user_id
        where p.last_seen_at > ${ctx.nowIso(-PRESENCE_TTL_MS)}::timestamptz and p.last_seen_at <= ${ctx.nowIso()}::timestamptz
          and p.user_id <> ${viewer}::uuid
          and u.deleted_at is null and u.suspended_at is null and u.visibility <> 'ghost'
          and st_dwithin(p.geog, st_makepoint(${center.longitude}::float8, ${center.latitude}::float8)::geography, ${radiusM}::float8)
          and not exists (
            select 1 from app.user_blocks b
            where (b.blocker_id = ${viewer}::uuid and b.blocked_id = p.user_id)
               or (b.blocker_id = p.user_id and b.blocked_id = ${viewer}::uuid))
        order by st_distance(p.geog, st_makepoint(${center.longitude}::float8, ${center.latitude}::float8)::geography), p.handle
        limit ${MAX_NEARBY}::int`;
      return rows.map((r): NearbyUser => {
        const anonymous = r.visibility === 'anonymous';
        const taxi = r.kind === 'taxi' && !anonymous && r.verification === 'verified' && r.share_driver_area;
        return {
          id: r.handle,
          location: { latitude: r.cell_lat, longitude: r.cell_lng },
          ...(r.heading === null ? {} : { heading: r.heading }),
          kind: taxi ? 'taxi' : 'driver',
          avatarColor: anonymous ? carColors.grey : r.avatar_color,
          lastSeenAt: r.last_seen_at,
        };
      });
    },
  },

  updateMyLocation: {
    auth: 'user',
    async run(ctx, locationArg, headingArg, speedArg) {
      const viewer = ctx.requireViewer();
      const input = parseInput(schemas.myLocation, { location: locationArg, heading: headingArg, speedKmh: speedArg });
      await rateLimit(ctx, `loc:${viewer}`, RATE_LIMITS.locationUpdates, 'Too many location updates');

      const [me] = await ctx.tx<
        { visibility: string; share_driver_area: boolean; avatar_color: string; verification: string | null }[]
      >`
        select u.visibility, u.share_driver_area, u.avatar_color, d.verification
        from app.users u left join app.drivers d on d.user_id = u.id
        where u.id = ${viewer}::uuid and u.deleted_at is null and u.suspended_at is null`;
      if (!me) throw new ServiceError('unauthorized', 'Sign in first');

      // Riders on a trip this person is driving follow the exact position (not presence; riders only).
      await recordDriverPosition(ctx, viewer, input.location, input.heading);

      if (me.visibility === 'ghost') {
        // Ghost mode: nothing is shared or kept, and what was shared before goes.
        await ctx.tx`delete from app.presence where user_id = ${viewer}::uuid`;
        return;
      }

      const cell = snapToGrid(input.location, PRIVACY_GRID_M.nearbyUser);
      const heading = roundedHeading(input.heading);
      const anonymous = me.visibility === 'anonymous';
      const kind = !anonymous && me.verification === 'verified' && me.share_driver_area ? 'taxi' : 'driver';
      const rotatesAt = ctx.nowIso(ROTATE_MIN_MS + randomIndex(ROTATE_MAX_MS - ROTATE_MIN_MS + 1));
      // The handle stays while it is valid and the person was seen recently; otherwise a new one starts.
      await ctx.tx`
        insert into app.presence (user_id, handle, handle_rotates_at, cell_lat, cell_lng, heading, kind, avatar_color, last_seen_at)
        values (${viewer}::uuid, ${newUuid()}::uuid, ${rotatesAt}::timestamptz, ${cell.latitude}::float8, ${cell.longitude}::float8,
                ${heading}::real, ${kind}, ${me.avatar_color}, ${ctx.nowIso()}::timestamptz)
        on conflict (user_id) do update set
          handle = case when app.presence.handle_rotates_at > ${ctx.nowIso()}::timestamptz
                         and app.presence.last_seen_at > ${ctx.nowIso(-PRESENCE_TTL_MS)}::timestamptz
                        then app.presence.handle else excluded.handle end,
          handle_rotates_at = case when app.presence.handle_rotates_at > ${ctx.nowIso()}::timestamptz
                         and app.presence.last_seen_at > ${ctx.nowIso(-PRESENCE_TTL_MS)}::timestamptz
                        then app.presence.handle_rotates_at else excluded.handle_rotates_at end,
          cell_lat = excluded.cell_lat, cell_lng = excluded.cell_lng, heading = excluded.heading,
          kind = excluded.kind, avatar_color = excluded.avatar_color, last_seen_at = excluded.last_seen_at`;

      if (input.speedKmh !== undefined && input.speedKmh > SAMPLE_MIN_KMH) {
        await recordSpeedSample(ctx, viewer, cell, heading, input.speedKmh);
      }
    },
  },
};
