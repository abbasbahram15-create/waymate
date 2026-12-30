/**
 * `services.realtime` for the live backend: polls `realtime.poll` (backend/src/services/realtime.ts) while
 * someone listens, a session exists and the app is in the foreground.
 *
 * - The first poll of a session sends no cursor: the server answers with "now", so a fresh start never
 *   replays old events (the screens load current data themselves).
 * - A full page (200 events) is followed at once by the next one.
 * - Failures back off (doubling, up to a minute); a rate limit waits as long as the server asks.
 * - A cursor the server refuses as invalid (`invalid_input`, e.g. after the database was restored from a backup)
 *   would be refused forever: it is dropped and the next poll starts from "now" again, at the normal interval.
 * - Signing in or out starts over with a new cursor; the answer of a poll made for the old session is dropped.
 */
import { logger } from '@/utils/logger';

import { isServiceError, type RealtimeService, type Unsubscribe } from '../contracts';
import type { ServiceEvent } from '../types';
import type { SessionKeeper } from './session';
import type { Transport } from './transport';

/** React Native's `AppState`, or a stand-in in tests. */
export interface AppStateSource {
  readonly currentState?: string | null;
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
}

export interface PollingOptions {
  transport: Transport;
  session: SessionKeeper;
  /** null: always in the foreground (tests, servers). */
  appState?: AppStateSource | null;
  /** Between polls while all is well. Default 4 s. */
  intervalMs?: number;
  /** Longest wait after repeated failures. Default 60 s. */
  maxBackoffMs?: number;
}

export interface PollingRealtime extends RealtimeService {
  /** Polls now (tests; also after the app comes back to the foreground). */
  pollNow(): Promise<void>;
  dispose(): void;
}

/** The server's page size: a full page means more are waiting. */
export const POLL_PAGE = 200;
const POLL_TIMEOUT_MS = 20_000;

/** The server's cursor: an opaque string, sent back unchanged. */
export type PollCursor = string;

export function createPollingRealtime(opts: PollingOptions): PollingRealtime {
  const intervalMs = opts.intervalMs ?? 4000;
  const maxBackoffMs = opts.maxBackoffMs ?? 60_000;
  const listeners = new Set<(event: ServiceEvent) => void>();

  /** Opaque position in the user's event stream, exactly as the server returned it. */
  let cursor: PollCursor | undefined;
  let failures = 0;
  /** Bumped on every session change: answers for an older generation are dropped. */
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> | null = null;
  let foreground = opts.appState ? opts.appState.currentState !== 'background' : true;
  let disposed = false;

  const stopSession = opts.session.subscribe(() => {
    generation++;
    cursor = undefined;
    failures = 0;
    reschedule(0);
  });
  const appStateSubscription = opts.appState?.addEventListener('change', (state) => {
    const next = state !== 'background';
    if (next === foreground) return;
    foreground = next;
    // Back in the foreground: catch up at once.
    reschedule(0);
  });

  const wanted = () => !disposed && foreground && listeners.size > 0 && opts.session.peek() !== null;

  function reschedule(delayMs: number): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (!wanted()) return;
    timer = setTimeout(() => {
      timer = undefined;
      void pollNow();
    }, delayMs);
  }

  function emit(event: ServiceEvent): void {
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch (e) {
        logger.warn('realtime listener failed', e);
      }
    }
  }

  async function pollOnce(): Promise<void> {
    const session = await opts.session.get();
    if (!session || !wanted()) return;
    const mine = generation;
    let next = intervalMs;
    try {
      const answer = await opts.transport.call<{ events: ServiceEvent[]; cursor: PollCursor }>('realtime.poll', [cursor ?? null], {
        token: session.token,
        timeoutMs: POLL_TIMEOUT_MS,
      });
      if (mine !== generation) return;
      cursor = answer.cursor;
      failures = 0;
      for (const event of answer.events) emit(event);
      if (answer.events.length >= POLL_PAGE) next = 0;
    } catch (e) {
      if (mine !== generation) return;
      if (isServiceError(e) && e.code === 'unauthorized') return; // the session listener takes over
      if (isServiceError(e) && e.code === 'invalid_input') {
        // The server will never accept this cursor; retrying it would stall every chat and booking event.
        logger.warn('realtime: the server did not accept the cursor, starting again from now', e);
        cursor = undefined;
        failures = 0;
        if (mine === generation) reschedule(intervalMs);
        return;
      }
      failures++;
      next =
        isServiceError(e) && e.code === 'rate_limited' && e.retryAfterS
          ? e.retryAfterS * 1000
          : Math.min(intervalMs * 2 ** failures, maxBackoffMs);
      if (!isServiceError(e) || e.code !== 'network') logger.warn('realtime: poll failed', e);
    }
    if (mine === generation) reschedule(next);
  }

  /** A poll asked for while one is running (new session, back in the foreground) runs right after it. */
  let again = false;

  function pollNow(): Promise<void> {
    if (inFlight) {
      again = true;
      return inFlight;
    }
    inFlight = pollOnce().finally(() => {
      inFlight = null;
      if (again) {
        again = false;
        reschedule(0);
      }
    });
    return inFlight;
  }

  return {
    subscribe(listener): Unsubscribe {
      const entry = (event: ServiceEvent) => listener(event);
      listeners.add(entry);
      if (listeners.size === 1) reschedule(0);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        listeners.delete(entry);
        if (listeners.size === 0) reschedule(0);
      };
    },
    pollNow,
    dispose() {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      stopSession();
      appStateSubscription?.remove();
      listeners.clear();
    },
  };
}
