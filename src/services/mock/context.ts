/**
 * Shared state of the demo backend: database, session, clock, randomness, rate limiters, event bus and
 * simulation timers. Every service method runs through `ctx.call()`, which waits for the database,
 * adds network-like latency, and turns unexpected errors into `ServiceError('unknown')`.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';

import { DEFAULT_CENTER } from '@/config/app';
import { i18n } from '@/i18n';
import { useSettingsStore } from '@/stores/settings-store';
import { logger } from '@/utils/logger';
import { createRateLimiter } from '@/utils/rate-limit';
import { todayInBaghdad } from '@/utils/time';

import { isServiceError, ServiceError, type GeocodingService, type RoutingService } from '../contracts';
import type { ID, LanguageCode, LatLng, LiveTripState, LocalDate, ServiceEvent } from '../types';
import {
  DB_STORAGE_KEY,
  type Db,
  emptyDb,
  type KeyValueStorage,
  loadDb,
  type LocalParam,
  type LocalString,
  serializeDb,
  type SessionRecord,
  type SystemKey,
  type UserRecord,
} from './db';
import { createRng, digest, type Rng } from './random';
import { EventBus } from './realtime';
import { Scheduler } from './scheduler';

/** Where the session token lives on the device (SecureStore on native, AsyncStorage on web). */
export interface TokenStore {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}

export interface AppStateLike {
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
}

export type Translate = (key: SystemKey, params: Record<string, string | number>, language: LanguageCode) => string;

export interface MockOptions {
  /** Persistence. Default AsyncStorage; `null` keeps everything in memory (tests). */
  storage?: KeyValueStorage | null;
  storageKey?: string;
  tokenStore?: TokenStore;
  /** Fake network latency, [min, max] ms (default 120–450). 0 = none. */
  latencyMs?: number | readonly [number, number];
  /** Seed for the demo world and the simulation (default: from the clock). */
  seed?: number;
  /** Ambient simulation (presence drift, new reports, traffic) while someone listens to realtime. Default true. */
  ambient?: boolean;
  /** AppState-like source used to pause timers in the background. Default React Native AppState; null = none. */
  appState?: AppStateLike | null;
  /** UI language used to resolve demo texts. Default: the i18n instance's language. */
  language?: () => LanguageCode;
  translate?: Translate;
  /** Ghost mode: location is not shared. Default: settings store (`privacy.visibility === 'ghost'`). */
  isGhost?: () => boolean;
  /** Where to seed when nothing else is known. Default Tahrir Square, Baghdad. */
  defaultCenter?: LatLng;
  /**
   * Routing: served as `services.routing` and used for simulated drives. The app passes the OSRM client
   * (`src/services/index.ts`); default (tests): offline straight lines.
   */
  routing?: RoutingService;
  /** Geocoding served as `services.geocoding`. The app passes the Photon client; default (tests): offline curated places. */
  geocoding?: GeocodingService;
}

const TOKEN_KEY = 'axiaway.session-token';

export function defaultTokenStore(): TokenStore {
  if (Platform.OS === 'web') {
    // Demo only: there is no SecureStore on web.
    return {
      get: () => AsyncStorage.getItem(TOKEN_KEY),
      set: (token) => AsyncStorage.setItem(TOKEN_KEY, token),
      clear: () => AsyncStorage.removeItem(TOKEN_KEY),
    };
  }
  return {
    get: async () => (await SecureStore.getItemAsync(TOKEN_KEY)) ?? null,
    set: async (token) => {
      await SecureStore.setItemAsync(TOKEN_KEY, token);
    },
    clear: async () => {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    },
  };
}

export function memoryTokenStore(): TokenStore {
  let value: string | null = null;
  return {
    get: async () => value,
    set: async (token) => {
      value = token;
    },
    clear: async () => {
      value = null;
    },
  };
}

function toLanguage(value: string | undefined): LanguageCode {
  return value === 'ar' || value === 'ckb' ? value : 'en';
}

const defaultTranslate: Translate = (key, params, language) => i18n.t(`system:${key}`, { ...params, lng: language });

/** Hooks the simulation installs (no-ops when it is off). */
export interface SimulationHooks {
  bookingRequested(bookingId: ID): void;
  bookingConfirmed(bookingId: ID, byUserId: ID): void;
  messageSent(messageId: ID): void;
  verificationSubmitted(userId: ID): void;
  tripPosted(tripId: ID): void;
}

const NO_HOOKS: SimulationHooks = {
  bookingRequested: () => undefined,
  bookingConfirmed: () => undefined,
  messageSent: () => undefined,
  verificationSubmitted: () => undefined,
  tripPosted: () => undefined,
};

export class MockContext {
  db: Db = emptyDb();
  /** Signed-in user of this device. */
  userId: ID | null = null;
  readonly rng: Rng;
  readonly seed: number;
  readonly bus = new EventBus();
  readonly scheduler: Scheduler;
  readonly limits = {
    reports: createRateLimiter([
      { limit: 1, windowMs: 30_000 },
      { limit: 10, windowMs: 3_600_000 },
    ]),
    messages: createRateLimiter([{ limit: 20, windowMs: 60_000 }]),
    /** 1 code request / 60 s per number (a one-off switch to the other channel is allowed). */
    codeResend: createRateLimiter([{ limit: 1, windowMs: 60_000 }]),
    /** 5 code requests / hour per number. */
    codeHourly: createRateLimiter([{ limit: 5, windowMs: 3_600_000 }]),
    userReports: createRateLimiter([{ limit: 10, windowMs: 3_600_000 }]),
  };
  hooks: SimulationHooks = NO_HOOKS;
  /** Live trip-day state per trip (simulated drives). In memory only. */
  readonly live = new Map<ID, LiveTripState>();
  /** Seeds the world around a point (installed by `createMockBackend`). */
  seedWorld: (center: LatLng) => void = () => undefined;
  /** Runs after a stored database was loaded (top up trips…). */
  onLoaded: () => void = () => undefined;

  readonly storage: KeyValueStorage | null;
  readonly storageKey: string;
  readonly tokenStore: TokenStore;
  readonly defaultCenter: LatLng;
  readonly ambient: boolean;
  readonly routing?: RoutingService;
  private readonly latency: readonly [number, number];
  private readonly translateFn: Translate;
  private readonly languageFn: () => LanguageCode;
  readonly isGhost: () => boolean;
  private readonly appState: AppStateLike | null;
  private appStateSub: { remove(): void } | null = null;
  private readyPromise: Promise<void> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: MockOptions = {}) {
    this.seed = opts.seed ?? (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    this.rng = createRng(this.seed);
    this.scheduler = new Scheduler(() => this.now());
    this.storage = opts.storage === undefined ? AsyncStorage : opts.storage;
    this.storageKey = opts.storageKey ?? DB_STORAGE_KEY;
    this.tokenStore = opts.tokenStore ?? defaultTokenStore();
    this.defaultCenter = opts.defaultCenter ?? DEFAULT_CENTER;
    this.ambient = opts.ambient ?? true;
    this.routing = opts.routing;
    const latency = opts.latencyMs ?? [120, 450];
    this.latency = typeof latency === 'number' ? [latency, latency] : latency;
    this.translateFn = opts.translate ?? defaultTranslate;
    this.languageFn = opts.language ?? (() => toLanguage(i18n.language));
    this.isGhost = opts.isGhost ?? (() => useSettingsStore.getState().privacy.visibility === 'ghost');
    this.appState = opts.appState === undefined ? AppState : opts.appState;
  }

  // --- time & language -------------------------------------------------------------------------

  now(): number {
    return Date.now();
  }

  nowIso(offsetMs = 0): string {
    return new Date(this.now() + offsetMs).toISOString();
  }

  today(): LocalDate {
    return todayInBaghdad(new Date(this.now()));
  }

  lang(): LanguageCode {
    return this.languageFn();
  }

  t(key: SystemKey, params: Record<string, string | number> = {}, language: LanguageCode = this.lang()): string {
    try {
      return this.translateFn(key, params, language);
    } catch {
      return key;
    }
  }

  /** Resolves a stored text in the reader's language. */
  text(value: LocalString, language?: LanguageCode): string;
  text(value: LocalString | undefined, language?: LanguageCode): string | undefined;
  text(value: LocalString | undefined, language: LanguageCode = this.lang()): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value === 'string') return value;
    if ('l' in value) return value.l[language] ?? value.l.en;
    const params: Record<string, string | number> = {};
    for (const [name, param] of Object.entries(value.p ?? {})) params[name] = this.param(param, language);
    return this.t(value.k, params, language);
  }

  private param(param: LocalParam, language: LanguageCode): string | number {
    return typeof param === 'object' ? (param.l[language] ?? param.l.en) : param;
  }

  /** Name of a person in the reader's script when we know it. */
  nameOf(user: Pick<UserRecord, 'displayName' | 'altNames'>, language: LanguageCode = this.lang()): string {
    return user.altNames?.[language] ?? user.displayName;
  }

  // --- session ----------------------------------------------------------------------------------

  user(id: ID | null | undefined): UserRecord | undefined {
    return id ? this.db.users[id] : undefined;
  }

  requireUser(): UserRecord {
    const user = this.user(this.userId);
    if (!user) throw new ServiceError('unauthorized', 'Sign in first');
    return user;
  }

  /** The valid session of a token (null when unknown, expired or its user is gone). */
  sessionRecord(token: string): SessionRecord | null {
    const session = this.db.sessions[digest(token)];
    if (!session || Date.parse(session.expiresAt) <= this.now() || !this.db.users[session.userId]) return null;
    return session;
  }

  /** User whose session token this is (null when unknown or expired). */
  sessionUser(token: string): ID | null {
    return this.sessionRecord(token)?.userId ?? null;
  }

  /** Records a new session and remembers its token on the device. */
  async startSession(userId: ID, token: string, ttlMs = 30 * 86_400_000): Promise<{ userId: ID; token: string; expiresAt: string }> {
    const expiresAt = this.nowIso(ttlMs);
    for (const [key, s] of Object.entries(this.db.sessions)) {
      if (Date.parse(s.expiresAt) <= this.now()) delete this.db.sessions[key];
    }
    this.db.sessions[digest(token)] = { userId, expiresAt };
    this.userId = userId;
    this.persist();
    await this.tokenStore.set(token);
    return { userId, token, expiresAt };
  }

  async endSession(): Promise<void> {
    const token = await this.tokenStore.get().catch(() => null);
    if (token) delete this.db.sessions[digest(token)];
    this.userId = null;
    this.persist();
    await this.tokenStore.clear().catch(() => undefined);
  }

  // --- persistence -------------------------------------------------------------------------------

  ready(): Promise<void> {
    if (!this.readyPromise) {
      this.readyPromise = this.init().catch((e: unknown) => {
        logger.error('demo backend: start-up failed', e);
        this.db = emptyDb();
      });
    }
    return this.readyPromise;
  }

  private async init(): Promise<void> {
    if (this.storage) {
      try {
        const loaded = await loadDb(this.storage, this.storageKey);
        if (loaded) this.db = loaded;
      } catch (e) {
        logger.warn('demo backend: could not read saved demo data', e);
      }
    }
    if (this.db.seed) this.onLoaded();
    try {
      const token = await this.tokenStore.get();
      this.userId = token ? this.sessionUser(token) : null;
      if (token && !this.userId) await this.tokenStore.clear();
    } catch {
      this.userId = null;
    }
    this.listenAppState();
  }

  /** Marks the database changed; it is saved (debounced 1 s). */
  persist(): void {
    if (!this.storage || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flush();
    }, 1000);
  }

  /** A signed-in user did something: the demo world is theirs now and is never re-seeded elsewhere. */
  touch(): void {
    if (this.db.seed) this.db.seed.touched = true;
    this.persist();
  }

  /** Like `touch`, for content the user made (a booking, chat message, report, trip): the world is then never moved. */
  touchContent(): void {
    if (this.db.seed) this.db.seed.used = true;
    this.touch();
  }

  async flush(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.storage) return;
    try {
      await this.storage.setItem(this.storageKey, serializeDb(this.db, this.now()));
    } catch (e) {
      logger.warn('demo backend: could not save demo data', e);
    }
  }

  async wipeStorage(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.storage) await this.storage.removeItem(this.storageKey).catch(() => undefined);
  }

  private listenAppState(): void {
    if (!this.appState || this.appStateSub) return;
    try {
      this.appStateSub = this.appState.addEventListener('change', (state) => {
        if (state === 'active') this.scheduler.resume();
        else if (state === 'background') {
          this.scheduler.pause();
          void this.flush();
        }
      });
    } catch {
      this.appStateSub = null;
    }
  }

  dispose(): void {
    this.scheduler.clear();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.appStateSub?.remove();
    this.appStateSub = null;
  }

  // --- calls & events ---------------------------------------------------------------------------

  private async delay(): Promise<void> {
    const [min, max] = this.latency;
    if (max <= 0) return;
    await new Promise<void>((resolve) => setTimeout(resolve, min + Math.random() * (max - min)));
  }

  /**
   * Runs one service method: waits for the database (seeding it on first use), simulates latency,
   * returns a deep copy (callers can never mutate the database) and hides unexpected errors.
   */
  async call<T>(name: string, fn: () => T | Promise<T>, opts: { latency?: boolean; seed?: boolean } = {}): Promise<T> {
    await this.ready();
    if (!this.db.seed && opts.seed !== false) this.seedWorld(this.defaultCenter);
    if (opts.latency !== false) await this.delay();
    try {
      const result = await fn();
      return result === undefined ? result : (JSON.parse(JSON.stringify(result)) as T);
    } catch (e) {
      if (isServiceError(e)) throw e;
      logger.error(`demo backend: ${name} failed`, e);
      throw new ServiceError('unknown');
    }
  }

  emit(event: ServiceEvent): void {
    this.bus.emit(event);
  }
}
