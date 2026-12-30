/**
 * Everything one API request needs: its database transaction, the signed-in viewer, a clock that is fixed
 * for the whole request, the viewer's language, and the events and follow-up work it produces.
 *
 * Business code never reads the wall clock or SQL `now()`: it uses `ctx.now()` / `ctx.nowIso()`, so tests
 * can move time (header `X-Axiaway-Test-Now` in test mode) and one request sees one instant.
 */
import { ServiceError } from '@/services/contracts';
import type { ID, LanguageCode, LocalDate } from '@/services/types';
import { todayInBaghdad } from '@/utils/time';

import type { ServerConfig } from '../config';
import type { Db, Tx } from '../db/client';
import type { DocumentStore } from './documents';
import { type EventRef, eventKey } from './events';
import type { Logger } from './logger';
import type { OtpSender } from './otp-sender';

/**
 * Work that outlives its request (sending a login code): started right after the commit, never awaited by the
 * request, so a slow provider cannot hold a database transaction open or make answers differ in time.
 */
export interface BackgroundTasks {
  /** Starts `task` now (it runs its first synchronous part before this returns). Errors are logged, never thrown. */
  start(name: string, task: () => Promise<void> | void): void;
  /** Resolves when every task started so far (and any they started) has finished. For tests and graceful shutdown. */
  idle(): Promise<void>;
}

export function createBackgroundTasks(logger: Logger): BackgroundTasks {
  const running = new Set<Promise<void>>();
  return {
    start(name, task) {
      const done: Promise<void> = (async () => {
        try {
          await task();
        } catch (e) {
          logger.error('background task failed', { task: name, error: e });
        }
      })().finally(() => running.delete(done));
      running.add(done);
    },
    async idle() {
      while (running.size > 0) await Promise.all([...running]);
    },
  };
}

/** Long-lived parts of the server, shared by all requests. */
export interface ServerDeps {
  db: Db;
  config: ServerConfig;
  otp: OtpSender;
  documents: DocumentStore;
  logger: Logger;
  background: BackgroundTasks;
}

export interface RequestInfo {
  /** RPC method, e.g. "rides.requestBooking". */
  method: string;
  /** The request's instant (ms since epoch). */
  nowMs: number;
  lang: LanguageCode;
  /** HMAC of the caller's IP address (never the address itself), when known. */
  ipHash: string | null;
  /** Client-chosen key that makes a retried write return the first answer (header `Idempotency-Key`). */
  idempotencyKey: string | null;
  /** The bearer token as sent (only `auth.getSession` echoes it back to its owner). */
  token: string | null;
}

export class RequestContext {
  viewerId: ID | null = null;
  sessionId: ID | null = null;
  sessionExpiresAt: string | null = null;

  private readonly events = new Map<string, { userId: ID; ref: EventRef }>();
  private readonly afterCommitTasks: (() => Promise<void> | void)[] = [];
  private readonly backgroundTasks: { name: string; task: () => Promise<void> | void }[] = [];

  constructor(
    readonly deps: ServerDeps,
    readonly tx: Tx,
    readonly info: RequestInfo,
  ) {}

  get config(): ServerConfig {
    return this.deps.config;
  }

  get log(): Logger {
    return this.deps.logger;
  }

  get lang(): LanguageCode {
    return this.info.lang;
  }

  /** The request's instant in ms. */
  now(): number {
    return this.info.nowMs;
  }

  /** ISO timestamp of the request's instant plus `offsetMs`. */
  nowIso(offsetMs = 0): string {
    return new Date(this.info.nowMs + offsetMs).toISOString();
  }

  /** Today's date in Iraq (Asia/Baghdad). */
  today(): LocalDate {
    return todayInBaghdad(new Date(this.info.nowMs));
  }

  /** The signed-in user's id, or `unauthorized`. */
  requireViewer(): ID {
    if (!this.viewerId) throw new ServiceError('unauthorized', 'Sign in first');
    return this.viewerId;
  }

  /** Tells these users that something changed (stored when the request commits). */
  emit(userIds: Iterable<ID | null | undefined>, ref: EventRef): void {
    for (const userId of userIds) {
      if (!userId) continue;
      const key = eventKey(userId, ref);
      this.events.delete(key);
      this.events.set(key, { userId, ref });
    }
  }

  /** Runs after the transaction committed (errors are logged, never sent to the client). */
  afterCommit(task: () => Promise<void> | void): void {
    this.afterCommitTasks.push(task);
  }

  /**
   * Runs after the transaction committed, without the request waiting for it (`deps.background`): for slow
   * outside calls. A request that fails or rolls back starts nothing.
   */
  inBackground(name: string, task: () => Promise<void> | void): void {
    this.backgroundTasks.push({ name, task });
  }

  /** @internal Used by the request runner. */
  takeBackground(): { name: string; task: () => Promise<void> | void }[] {
    return this.backgroundTasks.splice(0);
  }

  /** @internal Used by the request runner. */
  takeEvents(): { userId: ID; ref: EventRef }[] {
    const list = [...this.events.values()];
    this.events.clear();
    return list;
  }

  /** @internal Used by the request runner. */
  takeAfterCommit(): (() => Promise<void> | void)[] {
    return this.afterCommitTasks.splice(0);
  }
}
