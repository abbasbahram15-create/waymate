/**
 * The demo backend's database: plain JSON records ("server side" shapes, not the contract types),
 * persisted to AsyncStorage so demo state survives reloads (debounced, kept under 1 MB).
 *
 * Records keep texts as `LocalString`s and resolve them when read, in the reader's current language
 * (seeded names, canned replies, area labels), so switching language updates demo content too.
 */
import type { resources } from '@/i18n';

import type {
  AgreedPrice,
  BaseKind,
  BookingStatus,
  ID,
  ISODateTime,
  LanguageCode,
  LatLng,
  LocalDate,
  LocalizedText,
  LocalTime,
  MessageKind,
  Place,
  PriceOffer,
  ReportSubtype,
  ReportType,
  ReportUserReason,
  ReportVote,
  ThreadKind,
  TrafficSeverity,
  TripStatus,
  VerificationStatus,
} from '../types';

// ---------------------------------------------------------------------------
// Localised texts
// ---------------------------------------------------------------------------

type Leaves<T, P extends string = ''> = T extends string
  ? P
  : { [K in keyof T & string]: Leaves<T[K], P extends '' ? K : `${P}.${K}`> }[keyof T & string];

/** Every key of the `system` namespace, e.g. "demo.reply.greeting". */
export type SystemKey = Leaves<(typeof resources)['en']['system']>;

export type LocalParam = string | number | { l: LocalizedText };

/** Plain text (typed by a user), a text per language, or a `system` key resolved when read. */
export type LocalString = string | { l: LocalizedText } | { k: SystemKey; p?: Record<string, LocalParam> };

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

/** Who a record belongs to in the demo: the signed-in demo user, a simulated driver/rider, or a real sign-up. */
export type Persona = 'me' | 'driver' | 'rider' | 'account';

export interface UserRecord {
  id: ID;
  persona: Persona;
  /** E.164. Private. Simulated people have none. */
  phone?: string;
  displayName: string;
  altNames?: Partial<Record<LanguageCode, string>>;
  avatarColor: string;
  avatarUrl?: string;
  languages: LanguageCode[];
  memberSince: ISODateTime;
  reputation: number;
  ratingSum: number;
  ratingCount: number;
  homePlace?: Place;
  workPlace?: Place;
  /** Users this user blocked. */
  blocked: ID[];
}

export interface BaseRecord {
  kind: BaseKind;
  /** Exact point: owner only. Public views use the 500 m grid cell centre. */
  exact: LatLng;
  areaName: LocalString;
}

export interface DriverRecord {
  userId: ID;
  vehicle: {
    make: string;
    model: string;
    /** `carColors` key (translated by the UI as `rides:colors.<key>`) or free text. */
    color: string;
    colorHex?: string;
    year?: number;
    /** Full plate: owner and riders with a confirmed booking only. */
    plate: string;
    seats: number;
    hasAirConditioning: boolean;
  };
  bases: BaseRecord[];
  verification: VerificationStatus;
  bio?: LocalString;
  completedTrips: number;
  reliability: number;
  responseMinutes?: number;
  preferences: { smokingAllowed: boolean; luggageOk: boolean; note?: LocalString };
  /** Morning / evening departure times of a simulated driver (used to top up future trips). */
  schedule?: { morning: LocalTime; evening: LocalTime; weekends: boolean };
  createdAt: ISODateTime;
}

export interface EndpointRecord {
  label: LocalString;
  location: LatLng;
  baseKind?: BaseKind;
}

export interface TripRecord {
  id: ID;
  driverId: ID;
  date: LocalDate;
  departureTime: LocalTime;
  flexMinutes: number;
  from: EndpointRecord;
  to: EndpointRecord;
  seatsTotal: number;
  status: TripStatus;
  note?: LocalString;
  repeatWeekdays?: number[];
  seriesId?: ID;
  groupThreadId?: ID;
  createdAt: ISODateTime;
  startedAt?: ISODateTime;
  completedAt?: ISODateTime;
  cancelReason?: string;
}

export interface BookingRecord {
  id: ID;
  tripId: ID;
  driverId: ID;
  riderId: ID;
  seats: number;
  pickup: { label: LocalString; location: LatLng };
  dropoff?: { label: LocalString; location?: LatLng };
  note?: LocalString;
  status: BookingStatus;
  cancelledBy?: 'rider' | 'driver';
  cancelReason?: string;
  agreedPrice?: AgreedPrice;
  threadId?: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  pickedUpAt?: ISODateTime;
  ratingByRider?: number;
  ratingByDriver?: number;
  /** When a simulated driver will answer the request. */
  decisionDueAt?: ISODateTime;
}

export interface ThreadRecord {
  id: ID;
  kind: ThreadKind;
  participantIds: ID[];
  tripId?: ID;
  bookingId?: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** Per participant: everything up to this instant was read. */
  lastReadAt: Record<ID, ISODateTime>;
}

export interface MessageRecord {
  id: ID;
  threadId: ID;
  senderId: ID | 'system';
  kind: MessageKind;
  text?: LocalString;
  priceOffer?: PriceOffer;
  location?: { label?: LocalString; location: LatLng };
  systemKey?: string;
  systemParams?: Record<string, string | number>;
  /** System params that name a person: resolved to their name in the reader's language. */
  systemUserParams?: Record<string, ID>;
  createdAt: ISODateTime;
  clientId?: string;
}

export interface ReportRecord {
  id: ID;
  type: ReportType;
  subtype?: ReportSubtype;
  location: LatLng;
  heading?: number;
  roadName?: LocalString;
  note?: LocalString;
  createdAt: ISODateTime;
  expiresAt: ISODateTime;
  lastConfirmedAt?: ISODateTime;
  reporterId: ID;
  stillThereCount: number;
  notThereCount: number;
  thanksCount: number;
  votes: Record<ID, ReportVote>;
  /** People whose "still there" extended the report (each extends it once). Missing in older data. */
  confirmedBy?: ID[];
  thankedBy: ID[];
}

export interface TrafficRecord {
  id: ID;
  severity: TrafficSeverity;
  geometry: LatLng[];
  speedKmh?: number;
  delayS?: number;
  updatedAt: ISODateTime;
}

export interface ReviewRecord {
  id: ID;
  bookingId: ID;
  authorId: ID;
  subjectId: ID;
  stars: number;
  comment?: LocalString;
  createdAt: ISODateTime;
}

export interface SessionRecord {
  userId: ID;
  expiresAt: ISODateTime;
}

export interface UserReportRecord {
  id: ID;
  reporterId: ID;
  userId: ID;
  reason: ReportUserReason;
  details?: string;
  createdAt: ISODateTime;
}

/** A named place of the seeded world (real neighbourhood or generic district). */
export interface SeedArea {
  key: string;
  name: LocalString;
  location: LatLng;
}

export interface SeedRoad {
  key: string;
  name: LocalString;
  line: LatLng[];
}

export interface SeedInfo {
  center: LatLng;
  at: ISODateTime;
  /** Baghdad date the trips were generated for. */
  date: LocalDate;
  cityKey?: string;
  plateProvince: string;
  areas: SeedArea[];
  roads: SeedRoad[];
  /** Becomes true on the first action of a signed-in user; untouched demo data may be re-seeded elsewhere. */
  touched: boolean;
  /** True once the user made content (booking, message, report, trip); a used world is never moved to a new place. */
  used?: boolean;
}

export interface Db {
  version: number;
  seed: SeedInfo | null;
  users: Record<ID, UserRecord>;
  drivers: Record<ID, DriverRecord>;
  trips: Record<ID, TripRecord>;
  bookings: Record<ID, BookingRecord>;
  threads: Record<ID, ThreadRecord>;
  messages: Record<ID, MessageRecord>;
  reports: Record<ID, ReportRecord>;
  traffic: Record<ID, TrafficRecord>;
  reviews: Record<ID, ReviewRecord>;
  /** Keyed by a digest of the token: the token itself is only in the device's secure storage. */
  sessions: Record<string, SessionRecord>;
  userReports: UserReportRecord[];
}

export const DB_VERSION = 1;
export const DB_STORAGE_KEY = 'axiaway.demo-db';
export const MAX_DB_CHARS = 1_000_000;

export function emptyDb(): Db {
  return {
    version: DB_VERSION,
    seed: null,
    users: {},
    drivers: {},
    trips: {},
    bookings: {},
    threads: {},
    messages: {},
    reports: {},
    traffic: {},
    reviews: {},
    sessions: {},
    userReports: [],
  };
}

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** Loads a stored database; null when missing, unreadable or from another version. */
export async function loadDb(storage: KeyValueStorage, key: string = DB_STORAGE_KEY): Promise<Db | null> {
  const raw = await storage.getItem(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Db>;
    if (parsed?.version !== DB_VERSION || typeof parsed.users !== 'object') return null;
    return { ...emptyDb(), ...parsed } as Db;
  } catch {
    return null;
  }
}

const byTime = (a: { createdAt: string }, b: { createdAt: string }) => Date.parse(a.createdAt) - Date.parse(b.createdAt);

/** Keeps the newest `keep` messages of every thread. */
function trimMessages(db: Db, keep: number): void {
  const perThread = new Map<ID, MessageRecord[]>();
  for (const m of Object.values(db.messages)) {
    const list = perThread.get(m.threadId) ?? [];
    list.push(m);
    perThread.set(m.threadId, list);
  }
  for (const list of perThread.values()) {
    if (list.length <= keep) continue;
    list.sort(byTime);
    for (const m of list.slice(0, list.length - keep)) delete db.messages[m.id];
  }
}

/**
 * Drops old data, more aggressively at higher levels:
 * 1 = expired reports, stale traffic, finished trips older than 14 days, messages beyond 200/thread;
 * 2 = messages beyond 50/thread, old user reports; 3 = messages beyond 20/thread, avatar data URIs.
 */
export function pruneDb(db: Db, level: 1 | 2 | 3, now: number): void {
  for (const r of Object.values(db.reports)) if (Date.parse(r.expiresAt) <= now) delete db.reports[r.id];
  for (const t of Object.values(db.traffic)) if (now - Date.parse(t.updatedAt) > 86_400_000) delete db.traffic[t.id];
  const cutoff = now - 14 * 86_400_000;
  for (const trip of Object.values(db.trips)) {
    const finished = trip.status === 'completed' || trip.status === 'cancelled';
    if (finished && Date.parse(`${trip.date}T00:00:00Z`) < cutoff) {
      delete db.trips[trip.id];
      for (const b of Object.values(db.bookings)) if (b.tripId === trip.id) delete db.bookings[b.id];
    }
  }
  trimMessages(db, level === 1 ? 200 : level === 2 ? 50 : 20);
  if (level >= 2) db.userReports = db.userReports.slice(-20);
  if (level >= 3) {
    for (const u of Object.values(db.users)) if (u.avatarUrl?.startsWith('data:')) delete u.avatarUrl;
  }
}

/** JSON for storage, pruned until it fits in `maxChars`. */
export function serializeDb(db: Db, now: number, maxChars: number = MAX_DB_CHARS): string {
  let json = JSON.stringify(db);
  for (const level of [1, 2, 3] as const) {
    if (json.length <= maxChars) break;
    pruneDb(db, level, now);
    json = JSON.stringify(db);
  }
  return json;
}
