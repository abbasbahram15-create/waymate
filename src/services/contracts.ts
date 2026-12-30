/**
 * Service interfaces: the only way screens talk to "the server".
 *
 * CONTRACT FILE. Today `src/services/mock/` implements these in memory (demo mode, seeded for Iraq).
 * Later a real backend implementation (e.g. `src/services/supabase/`) implements the same interfaces,
 * so screens do not change. Additive changes only, unless every caller is updated in the same change.
 *
 * Rules for implementations:
 * - Validate every input with the zod schemas in `src/utils/validation.ts` and throw `ServiceError('invalid_input')`.
 * - Never return private fields (phone, exact base location, full plate) to anyone but their owner,
 *   except the exact pickup point / full plate for a CONFIRMED booking's driver / rider.
 * - Throw `ServiceError` (never plain Error) for expected failures.
 */

import type {
  Booking,
  BookingRequestInput,
  BookingWithContext,
  ChatMessage,
  ChatThread,
  DriverBasePrivate,
  DriverProfile,
  DriverProfileInput,
  DriverSummary,
  HazardReport,
  ID,
  ISODateTime,
  LanguageCode,
  LatLng,
  LiveTripState,
  LocalDate,
  Me,
  NearbyDriversQuery,
  NearbyUser,
  NewReportInput,
  NewTripInput,
  OtpChannel,
  Place,
  PublicProfile,
  ReportUserReason,
  ReportVote,
  Review,
  Route,
  RouteRequest,
  SendMessageInput,
  ServiceErrorCode,
  ServiceEvent,
  Session,
  TrafficSegment,
  Trip,
  UpdateMeInput,
  VerificationDocKind,
  VerificationStatus,
} from './types';

export type Unsubscribe = () => void;

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;
  /** Seconds until the action may be retried (rate limits, lockouts). */
  readonly retryAfterS?: number;
  readonly details?: Record<string, unknown>;

  constructor(code: ServiceErrorCode, message?: string, opts?: { retryAfterS?: number; details?: Record<string, unknown> }) {
    super(message ?? code);
    this.name = 'ServiceError';
    this.code = code;
    this.retryAfterS = opts?.retryAfterS;
    this.details = opts?.details;
  }
}

export function isServiceError(e: unknown): e is ServiceError {
  return e instanceof ServiceError || (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'ServiceError');
}

// ---------------------------------------------------------------------------

export interface AuthService {
  /** Restores the session from secure storage. */
  getSession(): Promise<Session | null>;
  /**
   * Sends a one-time code to an Iraqi mobile number (E.164 "+9647XXXXXXXXX"). Rate limited.
   * `opts.channel` asks for a delivery channel (default: WhatsApp first, SMS if WhatsApp is unavailable);
   * the result's `channel` says which one was used (absent = unknown, show neutral wording).
   */
  requestCode(
    phoneE164: string,
    opts?: { channel?: OtpChannel },
  ): Promise<{
    requestId: string;
    expiresInS: number;
    /** Seconds before another code may be requested. */
    resendInS: number;
    channel?: OtpChannel;
    /** DEMO ONLY: the code, so testers can continue. Never present with a real backend. */
    demoCode?: string;
  }>;
  /** 6-digit code. Max 5 wrong attempts per request, then `too_many_attempts`. */
  verifyCode(requestId: string, code: string): Promise<{ session: Session; isNewUser: boolean }>;
  signOut(): Promise<void>;
  /** Permanently deletes the account and its data (App Store requirement). */
  deleteAccount(): Promise<void>;
}

export interface ProfileService {
  getMe(): Promise<Me>;
  updateMe(patch: UpdateMeInput): Promise<Me>;
  getPublicProfile(userId: ID): Promise<PublicProfile>;
  block(userId: ID): Promise<void>;
  unblock(userId: ID): Promise<void>;
  listBlocked(): Promise<PublicProfile[]>;
  reportUser(userId: ID, reason: ReportUserReason, details?: string): Promise<void>;
}

export interface ReportsService {
  listNear(center: LatLng, radiusM: number): Promise<HazardReport[]>;
  listTraffic(center: LatLng, radiusM: number): Promise<TrafficSegment[]>;
  /** Rate limited: 1 report / 30 s and 10 / hour per user. */
  create(input: NewReportInput): Promise<HazardReport>;
  /** One vote per user per report; changing the vote replaces it. */
  vote(reportId: ID, vote: ReportVote): Promise<HazardReport>;
  thank(reportId: ID): Promise<HazardReport>;
  /** Remove one of my own reports. */
  remove(reportId: ID): Promise<void>;
}

export interface PresenceService {
  listNearby(center: LatLng, radiusM: number): Promise<NearbyUser[]>;
  /** Shares my approximate position with others; no-op in ghost mode (see settings store). */
  updateMyLocation(location: LatLng, heading?: number, speedKmh?: number): Promise<void>;
}

export interface MyDriverProfile {
  profile: DriverProfile;
  /** Exact base points: owner only. */
  privateBases: DriverBasePrivate[];
  /** Full plate: owner only. */
  plate: string;
}

export interface RidesService {
  // --- rider side ---
  listNearbyDrivers(query: NearbyDriversQuery): Promise<DriverSummary[]>;
  getDriver(driverId: ID): Promise<DriverProfile>;
  listDriverTrips(driverId: ID, fromDate?: LocalDate): Promise<Trip[]>;
  listDriverReviews(driverId: ID): Promise<Review[]>;
  getTrip(tripId: ID): Promise<Trip>;
  /** Creates a booking in `requested` state; the driver accepts or declines. */
  requestBooking(input: BookingRequestInput): Promise<Booking>;
  cancelBooking(bookingId: ID, reason?: string): Promise<Booking>;
  /** Bookings where I am the rider, newest first. */
  listMyBookings(): Promise<BookingWithContext[]>;
  getBooking(bookingId: ID): Promise<BookingWithContext>;
  /** Rider rates driver or driver rates rider (decided by who is signed in). */
  rateBooking(bookingId: ID, stars: number, comment?: string): Promise<void>;

  // --- driver side ---
  getMyDriverProfile(): Promise<MyDriverProfile | null>;
  upsertDriverProfile(input: DriverProfileInput): Promise<MyDriverProfile>;
  submitVerification(docs: { kind: VerificationDocKind; uri: string }[]): Promise<VerificationStatus>;
  /** Trips I offer as a driver, soonest first. */
  listMyTrips(): Promise<Trip[]>;
  postTrip(input: NewTripInput): Promise<Trip>;
  updateTrip(tripId: ID, patch: Partial<NewTripInput>): Promise<Trip>;
  cancelTrip(tripId: ID, reason?: string): Promise<Trip>;
  /** Requests and bookings for one of my trips. */
  listTripBookings(tripId: ID): Promise<BookingWithContext[]>;
  respondToBooking(bookingId: ID, accept: boolean, reason?: string): Promise<Booking>;
  startTrip(tripId: ID): Promise<Trip>;
  markPickedUp(bookingId: ID): Promise<Booking>;
  completeTrip(tripId: ID): Promise<Trip>;

  // --- both ---
  getLiveTrip(tripId: ID): Promise<LiveTripState>;
}

export interface ChatService {
  listThreads(): Promise<ChatThread[]>;
  getThread(threadId: ID): Promise<ChatThread>;
  /** Oldest first. */
  listMessages(threadId: ID, opts?: { before?: ISODateTime; limit?: number }): Promise<ChatMessage[]>;
  /** Rate limited: 20 messages / minute. Text is sanitised and capped at 1000 chars. */
  send(threadId: ID, input: SendMessageInput): Promise<ChatMessage>;
  markRead(threadId: ID): Promise<void>;
  /** Finds or creates the 1:1 thread with another user. */
  openDirectThread(otherUserId: ID, context?: { tripId?: ID; bookingId?: ID }): Promise<ChatThread>;
  /** Accept / decline an offer sent by the other person. Accepting records `Booking.agreedPrice`. */
  respondToPriceOffer(messageId: ID, accept: boolean): Promise<ChatMessage>;
  setTyping(threadId: ID, isTyping: boolean): void;
}

export interface RoutingService {
  /** Best route first; up to 2 alternatives when `alternatives` is true. */
  route(request: RouteRequest): Promise<Route[]>;
}

export interface GeocodingService {
  /** Place search biased to `near` and limited to Iraq. */
  search(query: string, opts?: { near?: LatLng; lang?: LanguageCode; limit?: number }): Promise<Place[]>;
  reverse(location: LatLng, lang?: LanguageCode): Promise<Place | null>;
}

export interface RealtimeService {
  subscribe(listener: (event: ServiceEvent) => void): Unsubscribe;
}

/** Demo-only controls (present only in demo mode). */
export interface DemoControls {
  readonly isDemo: true;
  /** Re-seed demo data (drivers, reports, users, chats) around a point. */
  seedAround(center: LatLng): Promise<void>;
  /** Wipe all demo data and the demo session. */
  reset(): Promise<void>;
  /** Move the trip of a confirmed booking to "today, departing in a few minutes" and start the live simulation. */
  simulateTripDay(bookingId: ID): Promise<void>;
  /**
   * Start-up: builds the demo world around `center` on first launch, or rebuilds a world nobody has used yet
   * when it is more than 20 km away. Resolves true when it (re)seeded. (Added by F2a, additive.)
   */
  ensureSeeded?(center: LatLng): Promise<boolean>;
  /**
   * Start-up: moves a world built on a guess to the user's first GPS fix (over 20 km away), unless the user
   * already made content in it (booking, chat message, report, trip). Resolves true when it moved. (F2 fix pass, additive.)
   */
  relocateUnused?(center: LatLng): Promise<boolean>;
  /**
   * Signs in the seeded demo user (`DEMO_USER_ID`, "Noor Hassan"), used by the web `?wm_demo=1` screenshots.
   * `driver: true` also makes them a verified driver with trips tomorrow and rider requests. (Added by F2a, additive.)
   */
  signInDemoUser?(opts?: { driver?: boolean }): Promise<Session>;
}

export interface Services {
  auth: AuthService;
  profile: ProfileService;
  reports: ReportsService;
  presence: PresenceService;
  rides: RidesService;
  chat: ChatService;
  routing: RoutingService;
  geocoding: GeocodingService;
  realtime: RealtimeService;
  /** Present only in demo mode. */
  demo?: DemoControls;
}
