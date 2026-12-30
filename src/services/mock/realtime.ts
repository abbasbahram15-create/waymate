/**
 * In-process event bus behind `services.realtime` (Supabase Realtime / websockets later).
 * The demo simulation runs only while someone listens.
 */
import { logger } from '@/utils/logger';

import type { RealtimeService, Unsubscribe } from '../contracts';
import type { ServiceEvent } from '../types';

export class EventBus {
  private readonly listeners = new Set<(event: ServiceEvent) => void>();

  constructor(private readonly hooks: { onFirst?: () => void; onLast?: () => void } = {}) {}

  get size(): number {
    return this.listeners.size;
  }

  subscribe(listener: (event: ServiceEvent) => void): Unsubscribe {
    // Wrap so the same function can subscribe twice and unsubscribe independently.
    const entry = (event: ServiceEvent) => listener(event);
    this.listeners.add(entry);
    if (this.listeners.size === 1) this.hooks.onFirst?.();
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.listeners.delete(entry);
      if (this.listeners.size === 0) this.hooks.onLast?.();
    };
  }

  emit(event: ServiceEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (e) {
        logger.warn('realtime listener failed', e);
      }
    }
  }

  setHooks(hooks: { onFirst?: () => void; onLast?: () => void }): void {
    Object.assign(this.hooks, hooks);
  }
}

export function createRealtimeService(bus: EventBus): RealtimeService {
  return { subscribe: (listener) => bus.subscribe(listener) };
}
