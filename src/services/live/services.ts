/**
 * The live backend: every service of `contracts.ts` over HTTP to the Axiaway API server (`backend/`).
 * Routing and geocoding stay on the OpenStreetMap clients the caller passes in.
 *
 * What this layer adds on top of a plain call (the server does the rest):
 * - the session: kept on the device (`SessionKeeper`), sent as a bearer token, dropped when the server
 *   refuses it; an offline start-up keeps the saved session (internet shutdowns), the server decides later;
 * - safe retries: reads and de-duplicated writes repeat after a network failure; `reports.create`,
 *   `rides.requestBooking` and `rides.postTrip` carry an `Idempotency-Key`, chat messages their `clientId`;
 * - files: verification documents are uploaded first (`POST /v1/upload`) and sent as `upload:<id>`; a new
 *   profile photo is sent as a small data URI (`prepareImage`, resized on phones by ./native.ts);
 * - presence: at most one position per 4 s (the server's limit), and none in ghost mode, except while I am
 *   driving a started trip: its riders still follow me (the server keeps nothing else of a ghost's position);
 * - typing: fire-and-forget, "typing" at most every 3 s per chat.
 *
 * Pure TypeScript (no React Native import): `backend/test/live-adapter.test.ts` runs it against the real server.
 */
import { logger } from '@/utils/logger';
import { LIMITS } from '@/utils/validation';

import { isServiceError, ServiceError, type GeocodingService, type RoutingService, type Services } from '../contracts';
import type { LanguageCode, Session, Trip, VerificationDocKind } from '../types';
import { createPollingRealtime, type AppStateSource, type PollingRealtime } from './realtime';
import { SessionKeeper, type SessionStorage } from './session';
import { createTransport, type CallOptions, type FetchLike, type Transport } from './transport';

export interface LiveOptions {
  /** API server root, e.g. "https://api.example.com" (EXPO_PUBLIC_API_URL). */
  baseUrl: string;
  language: () => LanguageCode;
  sessionStorage: SessionStorage;
  routing: RoutingService;
  geocoding: GeocodingService;
  fetch?: FetchLike;
  /** React Native AppState: realtime polling pauses in the background. null/absent: always foreground. */
  appState?: AppStateSource | null;
  /** Ghost mode (settings): my position is not shared. Default: never. */
  isGhost?: () => boolean;
  /** The server no longer accepts this device's session (expired, revoked, account deleted). */
  onSessionEnded?: () => void;
  /** Reads a picked file (file:, content:, blob:, data:). Default: `fetch(uri).blob()`. */
  readFile?: (uri: string) => Promise<Blob>;
  /** A picked profile photo → what the server stores (data URI ≤ 300 KB). Default: sent as is if small enough. */
  prepareImage?: (uri: string) => Promise<string>;
  /** Unique request keys (`Idempotency-Key`). Default: time + randomness. */
  newKey?: () => string;
  pollIntervalMs?: number;
  /** Transport tuning (tests). */
  timeoutMs?: number;
  retryDelayMs?: (retry: number) => number;
  headers?: () => Record<string, string>;
}

export interface LiveBackend {
  services: Services;
  session: SessionKeeper;
  realtime: PollingRealtime;
  transport: Transport;
  dispose(): void;
}

/** The server keeps at most one position per user per 4 s. */
export const LOCATION_MIN_INTERVAL_MS = 4000;
/** In ghost mode, how often the adapter asks the server whether I am driving a started trip. */
export const GHOST_TRIP_CHECK_MS = 5 * 60_000;
/** "Is typing" is repeated at most this often per chat while the user keeps typing. */
export const TYPING_REPEAT_MS = 3000;
/** Server limit for a document upload. */
export const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
/** A profile photo data URI may be 300 000 characters: about 220 KB of image. */
export const AVATAR_MAX_BYTES = 220_000;
/** The server's limit for a profile photo data URI, in characters. */
export const AVATAR_MAX_CHARS = 300_000;
const SESSION_CHECK_TIMEOUT_MS = 5000;

const LOCAL_URI = /^(file:|content:|ph:|assets-library:|blob:)/i;

function defaultNewKey(): string {
  const bytes = new Uint8Array(12);
  const webCrypto = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (webCrypto?.getRandomValues) webCrypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  let out = `${Date.now().toString(36)}-`;
  for (const b of bytes) out += (b % 36).toString(36);
  return out;
}

async function defaultReadFile(uri: string): Promise<Blob> {
  const response = await fetch(uri);
  return response.blob();
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const n = (a << 16) | (b << 8) | c;
    out += BASE64[(n >> 18) & 63] + BASE64[(n >> 12) & 63];
    out += i + 1 < bytes.length ? BASE64[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? BASE64[n & 63] : '=';
  }
  return out;
}

const IMAGE_TYPES = /^image\/(png|jpe?g|webp|gif|heic)$/i;

/** A small picked image as a data URI; anything else is refused like a bad input. */
export async function blobToDataUri(blob: Blob): Promise<string> {
  const type = IMAGE_TYPES.test(blob.type) ? blob.type.toLowerCase() : 'image/jpeg';
  if (typeof blob.arrayBuffer === 'function') return `data:${type};base64,${base64(new Uint8Array(await blob.arrayBuffer()))}`;
  // React Native's Blob has no arrayBuffer(); its FileReader makes data URIs.
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read failed')));
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

function fileError(field: string, message: string, issue: string): ServiceError {
  return new ServiceError('invalid_input', message, { details: { field, issues: [issue] } });
}

export function createLiveBackend(opts: LiveOptions): LiveBackend {
  const session = new SessionKeeper(opts.sessionStorage);
  const newKey = opts.newKey ?? defaultNewKey;
  const readFile = opts.readFile ?? defaultReadFile;
  const isGhost = opts.isGhost ?? (() => false);

  const transport = createTransport({
    baseUrl: opts.baseUrl,
    fetch: opts.fetch,
    language: opts.language,
    timeoutMs: opts.timeoutMs,
    retryDelayMs: opts.retryDelayMs,
    headers: opts.headers,
    onUnauthorized: (token) => {
      void session.clearIf(token).then((ended) => {
        if (ended) opts.onSessionEnded?.();
      });
    },
  });

  /** A call that needs the signed-in user: no session on the device means no request at all. */
  async function user<T>(method: string, args: readonly unknown[], call: Omit<CallOptions, 'token'> = {}): Promise<T> {
    const token = await session.token();
    if (!token) throw new ServiceError('unauthorized', 'Sign in first');
    return transport.call<T>(method, args, { ...call, token });
  }
  /** Reads (and writes that give the same result when repeated): repeated after a network failure. */
  const read = <T>(method: string, ...args: unknown[]) => user<T>(method, args, { retry: true });
  /** Writes the server cannot de-duplicate: sent once; a failure is the caller's to show. */
  const write = <T>(method: string, ...args: unknown[]) => user<T>(method, args);
  /** Writes the server de-duplicates by `Idempotency-Key`: one key per user action, reused by the retries. */
  const keyed = <T>(method: string, ...args: unknown[]) => user<T>(method, args, { retry: true, idempotencyKey: newKey() });

  async function readLocalFile(uri: string, field: string): Promise<Blob> {
    try {
      return await readFile(uri);
    } catch (e) {
      logger.warn('could not read a picked file', e);
      throw fileError(field, 'Cannot read file', 'unreadable');
    }
  }

  async function prepareImage(uri: string): Promise<string> {
    if (!LOCAL_URI.test(uri)) return uri;
    if (opts.prepareImage) {
      let prepared: string;
      try {
        prepared = await opts.prepareImage(uri);
      } catch (e) {
        if (isServiceError(e)) throw e;
        logger.warn('could not prepare a picked photo', e);
        throw fileError('avatarUrl', 'Cannot read file', 'unreadable');
      }
      if (prepared.length > AVATAR_MAX_CHARS) throw fileError('avatarUrl', 'Photo too large', 'too_big');
      return prepared;
    }
    const blob = await readLocalFile(uri, 'avatarUrl');
    if (blob.size > AVATAR_MAX_BYTES) throw fileError('avatarUrl', 'Photo too large', 'too_big');
    return blobToDataUri(blob);
  }

  async function uploadDocument(uri: string): Promise<string> {
    if (uri.startsWith('upload:')) return uri;
    const blob = await readLocalFile(uri, 'docs');
    if (blob.size > UPLOAD_MAX_BYTES) throw fileError('docs', 'Document too large', 'too_big');
    const token = await session.token();
    if (!token) throw new ServiceError('unauthorized', 'Sign in first');
    const { uri: uploaded } = await transport.upload(blob, { token, retry: true, timeoutMs: LIMITS.uploadTimeoutMs });
    return uploaded;
  }

  let lastLocationAt = 0;
  const typingSent = new Map<string, { typing: boolean; at: number }>();

  // Trips I am driving that have started. In ghost mode my position still goes to the server while there is
  // one, so the riders on it can follow me. Learned from my own trip calls, and asked again every few minutes
  // while in ghost mode (an app restarted during a trip, a trip ended by the server).
  const drivingTrips = new Set<string>();
  let drivingCheckedAt = Number.NEGATIVE_INFINITY;
  const noteMyTrip = (trip: Trip) => {
    if (trip.status === 'in_progress') drivingTrips.add(trip.id);
    else drivingTrips.delete(trip.id);
  };
  const noteMyTrips = (trips: readonly Trip[]) => {
    drivingTrips.clear();
    for (const trip of trips) noteMyTrip(trip);
    drivingCheckedAt = Date.now();
  };
  const forgetDriving = () => {
    drivingTrips.clear();
    drivingCheckedAt = Number.NEGATIVE_INFINITY;
  };
  async function isDrivingStartedTrip(): Promise<boolean> {
    if (Date.now() - drivingCheckedAt >= GHOST_TRIP_CHECK_MS) {
      drivingCheckedAt = Date.now(); // one check at a time, and no retry storm when it fails
      try {
        noteMyTrips(await read<Trip[]>('rides.listMyTrips'));
      } catch (e) {
        if (!isServiceError(e) || e.code !== 'network') logger.warn('could not check my started trips', e);
      }
    }
    return drivingTrips.size > 0;
  }

  const realtime = createPollingRealtime({ transport, session, appState: opts.appState, intervalMs: opts.pollIntervalMs });

  const services: Services = {
    auth: {
      async getSession() {
        const saved = await session.get();
        if (!saved) return null;
        let fresh: Session | null;
        try {
          fresh = await transport.call<Session | null>('auth.getSession', [], {
            token: saved.token,
            timeoutMs: SESSION_CHECK_TIMEOUT_MS,
          });
        } catch (e) {
          // Offline start-up (internet shutdowns): keep the saved session; the next call that reaches the
          // server decides, and a refusal then signs out (query client + onSessionEnded).
          if (!isServiceError(e) || e.code !== 'network') logger.warn('session check failed', e);
          return session.peek();
        }
        if (!fresh || fresh.token !== saved.token) {
          await session.clearIf(saved.token);
          return null;
        }
        await session.set(fresh); // the server slides the expiry
        return fresh;
      },
      requestCode: (phoneE164, codeOpts) => transport.call('auth.requestCode', [phoneE164, codeOpts]),
      async verifyCode(requestId, code) {
        const result = await transport.call<{ session: Session; isNewUser: boolean }>('auth.verifyCode', [requestId, code]);
        forgetDriving();
        await session.set(result.session);
        return result;
      },
      async signOut() {
        const saved = await session.get();
        if (!saved) return;
        try {
          await transport.call('auth.signOut', [], { token: saved.token, timeoutMs: SESSION_CHECK_TIMEOUT_MS });
        } catch (e) {
          // Signed out on this device all the same; the server session ends at its expiry.
          logger.warn('sign-out did not reach the server', e);
        }
        forgetDriving();
        await session.clearIf(saved.token);
      },
      async deleteAccount() {
        const saved = await session.get();
        await write<void>('auth.deleteAccount');
        forgetDriving();
        if (saved) await session.clearIf(saved.token);
      },
    },

    profile: {
      getMe: () => read('profile.getMe'),
      async updateMe(patch) {
        const avatarUrl = typeof patch.avatarUrl === 'string' ? await prepareImage(patch.avatarUrl) : patch.avatarUrl;
        return read('profile.updateMe', patch.avatarUrl === undefined ? patch : { ...patch, avatarUrl });
      },
      getPublicProfile: (userId) => read('profile.getPublicProfile', userId),
      block: (userId) => read('profile.block', userId),
      unblock: (userId) => read('profile.unblock', userId),
      listBlocked: () => read('profile.listBlocked'),
      reportUser: (userId, reason, details) => write('profile.reportUser', userId, reason, details),
    },

    reports: {
      listNear: (center, radiusM) => read('reports.listNear', center, radiusM),
      listTraffic: (center, radiusM) => read('reports.listTraffic', center, radiusM),
      create: (input) => keyed('reports.create', input),
      vote: (reportId, vote) => read('reports.vote', reportId, vote),
      thank: (reportId) => write('reports.thank', reportId),
      remove: (reportId) => write('reports.remove', reportId),
    },

    presence: {
      listNearby: (center, radiusM) => read('presence.listNearby', center, radiusM),
      async updateMyLocation(location, heading, speedKmh) {
        if (isGhost() && !(await isDrivingStartedTrip())) return;
        const now = Date.now();
        if (now - lastLocationAt < LOCATION_MIN_INTERVAL_MS) return;
        lastLocationAt = now;
        try {
          await write<void>('presence.updateMyLocation', location, heading, speedKmh);
        } catch (e) {
          if (isServiceError(e) && e.code === 'rate_limited') return; // the next position goes through
          throw e;
        }
      },
    },

    rides: {
      listNearbyDrivers: (query) => read('rides.listNearbyDrivers', query),
      getDriver: (driverId) => read('rides.getDriver', driverId),
      listDriverTrips: (driverId, fromDate) => read('rides.listDriverTrips', driverId, fromDate),
      listDriverReviews: (driverId) => read('rides.listDriverReviews', driverId),
      getTrip: (tripId) => read('rides.getTrip', tripId),
      requestBooking: (input) => keyed('rides.requestBooking', input),
      cancelBooking: (bookingId, reason) => write('rides.cancelBooking', bookingId, reason),
      listMyBookings: () => read('rides.listMyBookings'),
      getBooking: (bookingId) => read('rides.getBooking', bookingId),
      rateBooking: (bookingId, stars, comment) => write('rides.rateBooking', bookingId, stars, comment),
      getMyDriverProfile: () => read('rides.getMyDriverProfile'),
      upsertDriverProfile: (input) => read('rides.upsertDriverProfile', input),
      async submitVerification(docs: { kind: VerificationDocKind; uri: string }[]) {
        const uploaded: { kind: VerificationDocKind; uri: string }[] = [];
        for (const doc of docs) uploaded.push({ kind: doc.kind, uri: await uploadDocument(doc.uri) });
        return write('rides.submitVerification', uploaded);
      },
      async listMyTrips() {
        const trips = await read<Trip[]>('rides.listMyTrips');
        noteMyTrips(trips);
        return trips;
      },
      postTrip: (input) => keyed('rides.postTrip', input),
      updateTrip: (tripId, patch) => write('rides.updateTrip', tripId, patch),
      async cancelTrip(tripId, reason) {
        const trip = await write<Trip>('rides.cancelTrip', tripId, reason);
        noteMyTrip(trip);
        return trip;
      },
      listTripBookings: (tripId) => read('rides.listTripBookings', tripId),
      respondToBooking: (bookingId, accept, reason) => write('rides.respondToBooking', bookingId, accept, reason),
      async startTrip(tripId) {
        const trip = await write<Trip>('rides.startTrip', tripId);
        noteMyTrip(trip);
        return trip;
      },
      markPickedUp: (bookingId) => write('rides.markPickedUp', bookingId),
      async completeTrip(tripId) {
        const trip = await write<Trip>('rides.completeTrip', tripId);
        noteMyTrip(trip);
        return trip;
      },
      getLiveTrip: (tripId) => read('rides.getLiveTrip', tripId),
    },

    chat: {
      listThreads: () => read('chat.listThreads'),
      getThread: (threadId) => read('chat.getThread', threadId),
      listMessages: (threadId, listOpts) => read('chat.listMessages', threadId, listOpts),
      // The server keeps one message per `clientId`: a repeat returns the first copy.
      send: (threadId, input) => read('chat.send', threadId, input),
      markRead: (threadId) => read('chat.markRead', threadId),
      openDirectThread: (otherUserId, context) => read('chat.openDirectThread', otherUserId, context),
      respondToPriceOffer: (messageId, accept) => write('chat.respondToPriceOffer', messageId, accept),
      setTyping(threadId, isTyping) {
        const now = Date.now();
        const last = typingSent.get(threadId);
        if (isTyping ? last?.typing && now - last.at < TYPING_REPEAT_MS : !last?.typing) return;
        typingSent.set(threadId, { typing: isTyping, at: now });
        write<void>('chat.setTyping', threadId, isTyping).catch(() => undefined);
      },
    },

    routing: opts.routing,
    geocoding: opts.geocoding,
    realtime,
  };

  return {
    services,
    session,
    realtime,
    transport,
    dispose: () => realtime.dispose(),
  };
}

export function createLiveServices(opts: LiveOptions): Services {
  return createLiveBackend(opts).services;
}
