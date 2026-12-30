/**
 * Nearby users for the demo: 25 simulated people around the map centre who drift every few seconds.
 * Everything leaves the "server" snapped to the 300 m privacy grid, with ids that rotate every
 * 10–15 minutes, so nobody can be followed. In ghost mode my position is never stored.
 */
import { PRIVACY_GRID_M } from '@/config/app';
import { avatarColors } from '@/theme/tokens';
import { bearingDeg, destinationPoint, distanceM } from '@/utils/geo';
import { newId } from '@/utils/id';
import { snapToGrid } from '@/utils/privacy';
import { parseInput, schemas } from '@/utils/validation';

import type { PresenceService } from '../contracts';
import type { LatLng, NearbyUser } from '../types';
import type { MockContext } from './context';

export const PRESENCE_COUNT = 25;
export const PRESENCE_DRIFT_MS = 3000;
/** Users are spread over this radius around the centre. */
const SPREAD_M = 2500;
/** A centre further than this from the simulated crowd moves the crowd. */
const RECENTER_M = 5000;
const ROTATE_MIN_MS = 10 * 60_000;
const ROTATE_MAX_MS = 15 * 60_000;

interface SimUser {
  position: LatLng;
  heading: number;
  /** Metres per second. */
  speed: number;
  kind: NearbyUser['kind'];
  avatarColor: string;
  publicId: string;
  rotateAt: number;
  lastSeenAt: number;
}

export class PresenceSim {
  private center: LatLng | null = null;
  private users: SimUser[] = [];
  /** My last shared position (never returned to anyone in the demo; it only re-centres the crowd). */
  private mine: { location: LatLng; heading?: number; at: number } | null = null;

  constructor(private readonly ctx: MockContext) {}

  /** Creates the crowd around `center`, or moves it there when it is far away. */
  ensure(center: LatLng): void {
    if (this.center && distanceM(this.center, center) <= RECENTER_M) return;
    const { rng } = this.ctx;
    const now = this.ctx.now();
    this.center = { latitude: center.latitude, longitude: center.longitude };
    this.users = Array.from({ length: PRESENCE_COUNT }, () => ({
      position: destinationPoint(center, Math.sqrt(rng.next()) * SPREAD_M, rng.range(0, 360)),
      heading: rng.range(0, 360),
      speed: rng.range(2, 14),
      kind: rng.chance(0.3) ? 'taxi' : 'driver',
      avatarColor: rng.pick(avatarColors),
      publicId: newId('nu'),
      rotateAt: now + rng.range(ROTATE_MIN_MS, ROTATE_MAX_MS),
      lastSeenAt: now,
    }));
  }

  get hasCrowd(): boolean {
    return this.center !== null;
  }

  /** Moves everyone a little (one drift tick) and rotates ids that are due. */
  step(dtMs: number = PRESENCE_DRIFT_MS): void {
    const center = this.center;
    if (!center) return;
    const { rng } = this.ctx;
    const now = this.ctx.now();
    for (const u of this.users) {
      if (distanceM(center, u.position) > SPREAD_M) {
        // Wandered too far: head back towards the middle.
        u.heading = bearingDeg(u.position, center) + rng.range(-25, 25);
      } else {
        u.heading += rng.range(-20, 20);
      }
      u.heading = ((u.heading % 360) + 360) % 360;
      u.speed = Math.min(16, Math.max(1, u.speed + rng.range(-1.5, 1.5)));
      u.position = destinationPoint(u.position, (u.speed * dtMs) / 1000, u.heading);
      u.lastSeenAt = now;
      if (now >= u.rotateAt) {
        u.publicId = newId('nu');
        u.rotateAt = now + rng.range(ROTATE_MIN_MS, ROTATE_MAX_MS);
      }
    }
  }

  /** What other people may see: grid-snapped positions and rotating ids. */
  list(center?: LatLng, radiusM = Infinity): NearbyUser[] {
    return this.users
      .map((u) => ({ u, location: snapToGrid(u.position, PRIVACY_GRID_M.nearbyUser) }))
      .filter(({ location }) => !center || distanceM(center, location) <= radiusM)
      .map(({ u, location }) => ({
        id: u.publicId,
        location,
        // Rounded so the exact direction of travel is not shared either.
        heading: (Math.round(u.heading / 15) * 15) % 360,
        kind: u.kind,
        avatarColor: u.avatarColor,
        lastSeenAt: new Date(u.lastSeenAt).toISOString(),
      }));
  }

  setMine(location: LatLng, heading: number | undefined): void {
    this.mine = { location, heading, at: this.ctx.now() };
    this.ensure(location);
  }

  clearMine(): void {
    this.mine = null;
  }

  get myLastShared(): { location: LatLng; heading?: number; at: number } | null {
    return this.mine;
  }

  /** Forgets the crowd (demo reset). */
  reset(): void {
    this.center = null;
    this.users = [];
    this.mine = null;
  }
}

export function createPresenceService(ctx: MockContext, sim: PresenceSim): PresenceService {
  return {
    listNearby: (center, radiusM) =>
      ctx.call('presence.listNearby', () => {
        const c = parseInput(schemas.latLng, center);
        const r = parseInput(schemas.radiusM, radiusM);
        sim.ensure(c);
        return sim.list(c, r);
      }),

    updateMyLocation: (location, heading, speedKmh) =>
      ctx.call(
        'presence.updateMyLocation',
        () => {
          ctx.requireUser();
          const input = parseInput(schemas.myLocation, { location, heading, speedKmh });
          if (ctx.isGhost()) {
            // Ghost mode: nothing is shared or kept.
            sim.clearMine();
            return;
          }
          sim.setMine(snapToGrid(input.location, PRIVACY_GRID_M.nearbyUser), input.heading);
        },
        { latency: false },
      ),
  };
}
