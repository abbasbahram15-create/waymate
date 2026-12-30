/**
 * Demo-only controls (`services.demo`): seed around a point, reset, simulate a trip day, and the
 * start-up helpers the bootstrap uses (seed once around the user's position, sign in the demo user
 * for web screenshots).
 */
import { distanceM } from '@/utils/geo';
import { newToken } from '@/utils/id';
import { parseInput, schemas } from '@/utils/validation';

import type { DemoControls } from '../contracts';
import type { LatLng } from '../types';
import type { MockContext } from './context';
import { emptyDb } from './db';
import { emitMe } from './ops';
import type { PresenceSim } from './presence';
import { seedMyDriverProfile, seedWorld } from './seed';
import { DEMO_USER_ID } from './seed-ids';
import type { Simulation } from './simulation';

/** An untouched demo world further away than this is rebuilt around the user. */
export const RESEED_DISTANCE_M = 20_000;

export interface WorldControls {
  /** Rebuilds the world around `center`, keeping the demo user and real sign-ups. */
  reseed(center: LatLng): void;
  /** Wipes everything (data, session, timers) and builds a fresh world around the last centre. */
  reset(): Promise<void>;
}

export function createWorldControls(ctx: MockContext, sim: Simulation, presence: PresenceSim): WorldControls {
  return {
    reseed(center) {
      sim.reset();
      presence.reset();
      seedWorld(ctx, center, { keepAccounts: true });
      sim.resumePending();
      if (ctx.userId) emitMe(ctx, ctx.userId);
    },
    async reset() {
      const center = ctx.db.seed?.center ?? ctx.defaultCenter;
      sim.reset();
      presence.reset();
      for (const limiter of Object.values(ctx.limits)) limiter.reset();
      await ctx.endSession();
      ctx.db = emptyDb();
      await ctx.wipeStorage();
      seedWorld(ctx, center);
      sim.resumePending();
    },
  };
}

export function createDemoControls(ctx: MockContext, world: WorldControls, sim: Simulation): DemoControls {
  return {
    isDemo: true,

    seedAround: (center) =>
      ctx.call(
        'demo.seedAround',
        () => {
          world.reseed(parseInput(schemas.latLng, center));
        },
        { latency: false, seed: false },
      ),

    reset: () => ctx.call('demo.reset', () => world.reset(), { latency: false, seed: false }),

    simulateTripDay: (bookingId) =>
      ctx.call('demo.simulateTripDay', () => sim.simulateTripDay(parseInput(schemas.id, bookingId))),

    ensureSeeded: (center) =>
      ctx.call(
        'demo.ensureSeeded',
        () => {
          const c = parseInput(schemas.latLng, center);
          const seed = ctx.db.seed;
          if (seed && (seed.touched || distanceM(seed.center, c) <= RESEED_DISTANCE_M)) return false;
          world.reseed(c);
          return true;
        },
        { latency: false, seed: false },
      ),

    relocateUnused: (center) =>
      ctx.call(
        'demo.relocateUnused',
        () => {
          const c = parseInput(schemas.latLng, center);
          const seed = ctx.db.seed;
          if (seed && (seed.used || distanceM(seed.center, c) <= RESEED_DISTANCE_M)) return false;
          world.reseed(c);
          return true;
        },
        { latency: false, seed: false },
      ),

    signInDemoUser: (opts) =>
      ctx.call(
        'demo.signInDemoUser',
        async () => {
          if (!ctx.db.users[DEMO_USER_ID]) world.reseed(ctx.db.seed?.center ?? ctx.defaultCenter);
          if (opts?.driver) seedMyDriverProfile(ctx);
          return ctx.startSession(DEMO_USER_ID, newToken());
        },
        { latency: false },
      ),
  };
}
