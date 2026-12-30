/**
 * The signed-in session on this device: held in memory, saved through a `SessionStorage` (SecureStore on
 * phones, see ./native.ts) and announced to listeners (the realtime poller) whenever the signed-in token changes.
 */
import { logger } from '@/utils/logger';

import type { Unsubscribe } from '../contracts';
import type { Session } from '../types';

export interface SessionStorage {
  load(): Promise<Session | null>;
  save(session: Session): Promise<void>;
  clear(): Promise<void>;
}

/** Reads a saved session; anything malformed counts as none. */
export function parseStoredSession(raw: string | null | undefined): Session | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const { userId, token, expiresAt } = value as Record<string, unknown>;
    if (typeof userId !== 'string' || typeof token !== 'string' || typeof expiresAt !== 'string') return null;
    if (!userId || !token) return null;
    return { userId, token, expiresAt };
  } catch {
    return null;
  }
}

export function memorySessionStorage(initial: Session | null = null): SessionStorage {
  let value = initial;
  return {
    load: async () => value,
    save: async (session) => {
      value = session;
    },
    clear: async () => {
      value = null;
    },
  };
}

export class SessionKeeper {
  private current: Session | null = null;
  private loading: Promise<void> | null = null;
  private readonly listeners = new Set<(session: Session | null) => void>();

  constructor(private readonly storage: SessionStorage) {}

  /** The session, loaded from storage on first use (a storage that cannot be read counts as signed out). */
  async get(): Promise<Session | null> {
    this.loading ??= this.storage.load().then(
      (session) => {
        if (!session || this.current) return;
        this.current = session;
        this.notify();
      },
      (e: unknown) => logger.warn('session: could not read the saved session', e),
    );
    await this.loading;
    return this.current;
  }

  /** The session as known right now, without waiting for storage. */
  peek(): Session | null {
    return this.current;
  }

  async token(): Promise<string | null> {
    return (await this.get())?.token ?? null;
  }

  /** Signed in, or the same session with a new expiry. Listeners hear only about a different token. */
  async set(session: Session): Promise<void> {
    await this.get();
    const changed = this.current?.token !== session.token;
    this.current = session;
    if (changed) this.notify();
    try {
      await this.storage.save(session);
    } catch (e) {
      logger.warn('session: could not save the session', e);
    }
  }

  /** Signed out on this device. */
  async clear(): Promise<void> {
    await this.get();
    const had = this.current !== null;
    this.current = null;
    if (had) this.notify();
    try {
      await this.storage.clear();
    } catch (e) {
      logger.warn('session: could not clear the saved session', e);
    }
  }

  /**
   * Signs out only if `token` is still the current session (a late refusal of an old session must not sign
   * out a newer one). Resolves true when it did.
   */
  async clearIf(token: string): Promise<boolean> {
    await this.get();
    if (this.current?.token !== token) return false;
    await this.clear();
    return true;
  }

  subscribe(listener: (session: Session | null) => void): Unsubscribe {
    const entry = (session: Session | null) => listener(session);
    this.listeners.add(entry);
    return () => {
      this.listeners.delete(entry);
    };
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(this.current);
      } catch (e) {
        logger.warn('session listener failed', e);
      }
    }
  }
}
