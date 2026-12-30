/**
 * The demo backend (docs/ARCHITECTURE.md §4): every service of `contracts.ts` implemented in memory,
 * persisted to AsyncStorage, seeded for Iraq, with simulated drivers, riders and road users.
 *
 * Nothing happens at import time: the database is loaded (or seeded around Baghdad) on the first call,
 * and the bootstrap may seed around the user's position first with `services.demo.ensureSeeded(center)`.
 */
import type { Services } from '../contracts';
import { createAuthService } from './auth';
import { createChatService } from './chat';
import { MockContext, type MockOptions } from './context';
import { createDemoControls, createWorldControls } from './demo-controls';
import { createMockGeocoding } from './geocoding';
import { createPresenceService, PresenceSim } from './presence';
import { createProfileService } from './profile';
import { createRealtimeService } from './realtime';
import { createReportsService } from './reports';
import { createRidesService } from './rides';
import { createMockRouting } from './routing';
import { seedWorld, topUpWorld } from './seed';
import { createSimulation, type Simulation } from './simulation';

export type { MockOptions } from './context';
export { DEMO_PHONE, DEMO_USER_ID, SEED_IDS, seedTripId } from './seed-ids';

export interface MockBackend {
  services: Services;
  /** Internals for tests and tooling: database, clock, scheduler, event bus. */
  ctx: MockContext;
  presence: PresenceSim;
  simulation: Simulation;
  /** Stops timers and listeners (tests). */
  dispose(): void;
}

export function createMockBackend(opts: MockOptions = {}): MockBackend {
  const ctx = new MockContext(opts);
  const presence = new PresenceSim(ctx);
  const simulation = createSimulation(ctx, { presence });
  const world = createWorldControls(ctx, simulation, presence);

  ctx.hooks = simulation.hooks;
  ctx.seedWorld = (center) => {
    seedWorld(ctx, center, { keepAccounts: true });
    simulation.resumePending();
  };
  ctx.onLoaded = () => {
    topUpWorld(ctx);
    simulation.resumePending();
  };
  ctx.bus.setHooks({ onFirst: simulation.startAmbient, onLast: simulation.stopAmbient });

  const auth = createAuthService(ctx, { resetWorld: () => world.reset() });
  const services: Services = {
    auth: auth.service,
    profile: createProfileService(ctx),
    reports: createReportsService(ctx),
    presence: createPresenceService(ctx, presence),
    rides: createRidesService(ctx),
    chat: createChatService(ctx),
    routing: opts.routing ?? createMockRouting(ctx),
    geocoding: opts.geocoding ?? createMockGeocoding(ctx),
    realtime: createRealtimeService(ctx.bus),
    demo: createDemoControls(ctx, world, simulation),
  };
  return { services, ctx, presence, simulation, dispose: () => ctx.dispose() };
}

export function createMockServices(opts?: MockOptions): Services {
  return createMockBackend(opts).services;
}
