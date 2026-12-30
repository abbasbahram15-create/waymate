/**
 * Drivers as riders see them, and as the driver sees their own profile. Mirrors src/services/mock/views.ts:
 * bases only as a neighbourhood name and the 500 m grid cell centre, the plate masked unless `showPlate`.
 * A driver who turned "share my area" off (`users.share_driver_area`) shows no bases at all to anyone but
 * themself; the trips they post keep showing their endpoints as areas.
 */
import { PRIVACY_GRID_M } from '@/config/app';
import type { MyDriverProfile } from '@/services/contracts';
import type { DriverBase, DriverBasePrivate, DriverProfile, ID } from '@/services/types';
import { carColors } from '@/theme/tokens';
import { maskPlate, snapToGrid } from '@/utils/privacy';

import type { RequestContext } from '../core/context';
import { areaNameAt } from '../core/places';
import { publicProfile } from './people';
import {
  type BaseRow,
  type DriverRow,
  loadDrivers,
  loadPrivateBases,
  loadUsers,
  type PrivateBaseRow,
  type UserRow,
} from './rows';
import { definedOnly, groupBy, point, uniqueIds } from './shared';

/** The driver's own name for the area, else the neighbourhood around the approximate centre in `ctx.lang`. */
export function baseAreaName(ctx: RequestContext, base: BaseRow): string {
  return base.area_name ?? areaNameAt(point(base.approx_lat, base.approx_lng), ctx.lang);
}

export function publicBase(ctx: RequestContext, base: BaseRow): DriverBase {
  return {
    kind: base.kind,
    areaName: baseAreaName(ctx, base),
    // Stored snapped already; snapping again is idempotent and guards against a bad write.
    approxCenter: snapToGrid(point(base.approx_lat, base.approx_lng), PRIVACY_GRID_M.driverBase),
    approxRadiusM: base.approx_radius_m,
  };
}

/** Owner only: the base with its exact point. */
export function privateBase(ctx: RequestContext, base: PrivateBaseRow): DriverBasePrivate {
  const pub = publicBase(ctx, base);
  const exact =
    base.exact_lat !== null && base.exact_lng !== null ? point(base.exact_lat, base.exact_lng) : { ...pub.approxCenter };
  return { ...pub, exact };
}

function colorHexOf(driver: DriverRow): string | undefined {
  if (driver.color_hex) return driver.color_hex;
  return Object.hasOwn(carColors, driver.color) ? carColors[driver.color as keyof typeof carColors] : undefined;
}

/**
 * A driver's public profile. `showPlate`: the driver themself, or a rider whose booking is confirmed.
 * A deleted account keeps its car (past bookings show it) but no bases, bio or note.
 */
export function driverView(
  ctx: RequestContext,
  driver: DriverRow,
  user: UserRow,
  bases: readonly BaseRow[],
  opts: { showPlate: boolean },
): DriverProfile {
  const deleted = Boolean(user.deleted_at);
  return definedOnly({
    userId: driver.user_id,
    profile: publicProfile(ctx, user),
    vehicle: definedOnly({
      make: driver.make,
      model: driver.model,
      color: driver.color,
      colorHex: colorHexOf(driver),
      year: driver.year ?? undefined,
      plateMasked: maskPlate(driver.plate_full),
      plate: opts.showPlate ? driver.plate_full : undefined,
      seats: driver.seats,
      hasAirConditioning: driver.has_air_conditioning,
    }),
    bases: deleted ? [] : bases.map((b) => publicBase(ctx, b)),
    verification: driver.verification,
    bio: deleted ? undefined : (driver.bio ?? undefined),
    completedTrips: driver.completed_trips,
    reliability: driver.reliability,
    responseMinutes: driver.response_minutes ?? undefined,
    preferences: definedOnly({
      smokingAllowed: driver.smoking_allowed,
      luggageOk: driver.luggage_ok,
      note: deleted ? undefined : (driver.preference_note ?? undefined),
    }),
  });
}

/** Everything `driverView` needs for these drivers, in three queries (bases: only the ones the viewer may see). */
export interface DriverData {
  drivers: Map<ID, DriverRow>;
  users: Map<ID, UserRow>;
  bases: Map<ID, BaseRow[]>;
}

/**
 * Public bases per driver (home first), without the bases of drivers who do not share their area, except the
 * viewer's own (`viewerId`, default the request's viewer).
 */
async function loadSharedBases(ctx: RequestContext, driverIds: Iterable<ID | null | undefined>, viewerId: ID | null): Promise<Map<ID, BaseRow[]>> {
  const list = uniqueIds(driverIds);
  if (!list.length) return new Map();
  const viewer = uniqueIds([viewerId])[0] ?? null;
  const rows = await ctx.tx<BaseRow[]>`
    select b.id, b.user_id, b.kind, b.area_name, b.approx_lat, b.approx_lng, b.approx_radius_m
    from app.driver_bases b
    join app.users u on u.id = b.user_id
    where b.user_id = any(${list}::uuid[]) and (u.share_driver_area or b.user_id = ${viewer}::uuid)
    order by b.user_id, b.kind`;
  return groupBy(rows, (r) => r.user_id);
}

/** `viewerId`: whose own bases are shown even when they do not share them (default: the request's viewer). */
export async function loadDriverData(
  ctx: RequestContext,
  ids: Iterable<ID | null | undefined>,
  viewerId: ID | null = ctx.viewerId,
): Promise<DriverData> {
  const list = [...ids];
  const [drivers, users, bases] = await Promise.all([
    loadDrivers(ctx, list),
    loadUsers(ctx, list),
    loadSharedBases(ctx, list, viewerId),
  ]);
  return { drivers, users, bases };
}

export function driverViewFrom(ctx: RequestContext, data: DriverData, driverId: ID, opts: { showPlate: boolean }): DriverProfile | null {
  const driver = data.drivers.get(driverId);
  const user = data.users.get(driverId);
  if (!driver || !user) return null;
  return driverView(ctx, driver, user, data.bases.get(driverId) ?? [], opts);
}

/**
 * Public driver profiles by user id (people without a driver profile are left out). The plate is shown only
 * where `showPlate(driverId)` says so (default: nowhere).
 */
export async function buildDrivers(
  ctx: RequestContext,
  ids: Iterable<ID | null | undefined>,
  opts: { showPlate?: (driverId: ID) => boolean } = {},
): Promise<Map<ID, DriverProfile>> {
  const data = await loadDriverData(ctx, ids);
  const out = new Map<ID, DriverProfile>();
  for (const id of data.drivers.keys()) {
    const view = driverViewFrom(ctx, data, id, { showPlate: opts.showPlate?.(id) ?? false });
    if (view) out.set(id, view);
  }
  return out;
}

/** The driver's own profile with exact bases and the full plate (`rides.getMyDriverProfile`). Owner only. */
export async function buildMyDriverProfile(ctx: RequestContext, userId: ID): Promise<MyDriverProfile | null> {
  const [data, privateBases] = await Promise.all([loadDriverData(ctx, [userId], userId), loadPrivateBases(ctx, userId)]);
  const driver = data.drivers.get(userId);
  const profile = driverViewFrom(ctx, data, userId, { showPlate: true });
  if (!driver || !profile) return null;
  return {
    profile,
    privateBases: privateBases.map((b) => privateBase(ctx, b)),
    plate: driver.plate_full,
  };
}
