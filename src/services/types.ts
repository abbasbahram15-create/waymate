/**
 * Domain model shared by every part of the app.
 *
 * CONTRACT FILE: screens, stores and services all depend on these shapes.
 * Changes must be additive (new optional fields / new union members) unless
 * every user of the type is updated in the same change.
 *
 * The same shapes will be returned by the real backend later (see docs/ARCHITECTURE.md).
 */

export type ID = string;
/** ISO-8601 timestamp in UTC, e.g. "2026-12-05T08:30:00.000Z". */
export type ISODateTime = string;
/** Calendar date in the user's local time zone (Iraq: Asia/Baghdad, UTC+3), "YYYY-MM-DD". */
export type LocalDate = string;
/** Wall-clock time in local time, 24h "HH:mm". */
export type LocalTime = string;

/** UI languages. `ckb` = Central Kurdish (Sorani), written right-to-left in Arabic script. */
export type LanguageCode = 'en' | 'ar' | 'ckb';
/** Text that may exist in several languages (curated places, demo data). `en` is always present. */
export type LocalizedText = { en: string } & Partial<Record<Exclude<LanguageCode, 'en'>, string>>;

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface Bounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

/** What any other user may see about a person. Never contains phone numbers or exact locations. */
export interface PublicProfile {
  id: ID;
  /** Name as the person typed it (any script). */
  displayName: string;
  /** Optional spellings in other scripts, used when the UI language matches. */
  altNames?: Partial<Record<LanguageCode, string>>;
  /** Hex colour from the avatar palette, used for initials avatars. */
  avatarColor: string;
  avatarUrl?: string;
  /** Average 1..5, or null when there are no ratings yet. */
  rating: number | null;
  ratingCount: number;
  isDriver: boolean;
  /** True only after the driver's documents were checked. */
  driverVerified: boolean;
  memberSince: ISODateTime;
  languages: LanguageCode[];
  /** Community points earned from useful road reports. */
  reputation: number;
}

/** The signed-in user. Private fields are only ever returned to their owner. */
export interface Me extends PublicProfile {
  /** E.164, e.g. "+9647701234567". Private. */
  phone: string;
  homePlace?: Place;
  workPlace?: Place;
  /** Whether the user finished driver setup (driver mode can be switched on). */
  hasDriverProfile: boolean;
}

/** Settings → Privacy. visible = shown to nearby users; anonymous = shown without profile; ghost = not shared at all. */
export type PresenceVisibility = 'visible' | 'anonymous' | 'ghost';

export interface UpdateMeInput {
  displayName?: string;
  altNames?: Partial<Record<LanguageCode, string>>;
  avatarUrl?: string | null;
  languages?: LanguageCode[];
  homePlace?: Place | null;
  workPlace?: Place | null;
  /** Privacy settings the server applies. The device keeps the user's choice and sends it when it changes. */
  visibility?: PresenceVisibility;
  /** Drivers: show my approximate home/work area to riders (and find me by it). */
  shareDriverArea?: boolean;
}

export interface Session {
  userId: ID;
  /** Opaque bearer token. Stored only in secure storage. */
  token: string;
  expiresAt: ISODateTime;
}

/**
 * How the one-time login code is delivered. WhatsApp first (far cheaper in Iraq), SMS as the fallback
 * (docs/COSTS.md §4). Added by the lead after the cost research (additive).
 */
export type OtpChannel = 'whatsapp' | 'sms';

export type ReportUserReason =
  | 'harassment'
  | 'unsafe_driving'
  | 'no_show'
  | 'scam'
  | 'inappropriate'
  | 'fake_profile'
  | 'other';

export interface Review {
  id: ID;
  bookingId: ID;
  author: PublicProfile;
  /** 1..5 */
  stars: number;
  comment?: string;
  createdAt: ISODateTime;
}

// ---------------------------------------------------------------------------
// Places, search and routing
// ---------------------------------------------------------------------------

export type PlaceKind = 'home' | 'work' | 'saved' | 'recent' | 'search' | 'poi' | 'pin' | 'current';

export interface Place {
  id: ID;
  name: string;
  nameLocalized?: Partial<Record<LanguageCode, string>>;
  /** Street / district / city line for display. */
  address?: string;
  location: LatLng;
  kind?: PlaceKind;
  /** e.g. "university", "mall", "hospital", "airport", "neighbourhood". */
  category?: string;
  city?: string;
}

/** OSRM-compatible maneuver vocabulary (https://project-osrm.org/docs/v5.24.0/api/#stepmaneuver-object). */
export type ManeuverType =
  | 'depart'
  | 'arrive'
  | 'turn'
  | 'new name'
  | 'continue'
  | 'merge'
  | 'on ramp'
  | 'off ramp'
  | 'fork'
  | 'end of road'
  | 'use lane'
  | 'roundabout'
  | 'rotary'
  | 'roundabout turn'
  | 'exit roundabout'
  | 'exit rotary'
  | 'notification';

export type ManeuverModifier =
  | 'uturn'
  | 'sharp right'
  | 'right'
  | 'slight right'
  | 'straight'
  | 'slight left'
  | 'left'
  | 'sharp left';

export interface Maneuver {
  type: ManeuverType;
  modifier?: ManeuverModifier;
  location: LatLng;
  /** Degrees clockwise from north, 0..359. */
  bearingBefore: number;
  bearingAfter: number;
  /** Roundabout exit number, when relevant. */
  exit?: number;
}

export interface Lane {
  /** e.g. ["left"], ["straight", "right"] */
  indications: string[];
  /** Whether this lane can be used for the maneuver. */
  valid: boolean;
}

export interface RouteStep {
  id: string;
  maneuver: Maneuver;
  /** Street name the step travels on (may be empty). */
  name: string;
  /** Road reference, e.g. "1" or "Highway 1". */
  ref?: string;
  /** Signposted destinations, if any. */
  destinations?: string;
  distanceM: number;
  durationS: number;
  geometry: LatLng[];
  /** Lanes at the maneuver point, when known. */
  lanes?: Lane[];
}

export interface Route {
  id: ID;
  geometry: LatLng[];
  distanceM: number;
  durationS: number;
  steps: RouteStep[];
  /** Main road names, e.g. "Palestine St, Mohammed Al-Qasim Hwy". */
  summary: string;
  /** Where the route came from. `fallback` = offline straight-line estimate. */
  source: 'osrm' | 'fallback' | 'mock';
}

export interface RouteRequest {
  origin: LatLng;
  destination: LatLng;
  /** Intermediate stops, e.g. rider pickups for a driver. */
  waypoints?: LatLng[];
  alternatives?: boolean;
  /** Current heading in degrees, helps pick the right side of the road at the start. */
  heading?: number;
}

// ---------------------------------------------------------------------------
// Community: road reports, traffic, nearby users
// ---------------------------------------------------------------------------

export type ReportType = 'traffic' | 'police' | 'accident' | 'hazard' | 'checkpoint' | 'closure';

export type ReportSubtype =
  | 'traffic_moderate'
  | 'traffic_heavy'
  | 'traffic_standstill'
  | 'police_visible'
  | 'police_hidden'
  | 'accident_minor'
  | 'accident_major'
  | 'hazard_object'
  | 'hazard_pothole'
  | 'hazard_stopped_vehicle'
  | 'hazard_flood'
  | 'hazard_dust'
  | 'hazard_fog'
  | 'hazard_construction'
  | 'checkpoint_normal'
  | 'checkpoint_slow'
  | 'checkpoint_closed'
  | 'closure_full'
  | 'closure_lane';

export type ReportVote = 'still_there' | 'not_there';

export interface HazardReport {
  id: ID;
  type: ReportType;
  subtype?: ReportSubtype;
  location: LatLng;
  /** Direction of travel of the reporter, degrees. Used to show the report only to the affected side. */
  heading?: number;
  roadName?: string;
  /** Optional short note (sanitised, max 140 chars). */
  note?: string;
  createdAt: ISODateTime;
  expiresAt: ISODateTime;
  lastConfirmedAt?: ISODateTime;
  /** Public alias only. `id` is the viewer's own id on their reports, else an opaque per-report handle (accepted by block and reportUser). */
  reporter: { id: ID; alias: string; reputation: number; avatarColor: string };
  stillThereCount: number;
  notThereCount: number;
  thanksCount: number;
  myVote?: ReportVote;
  iThanked?: boolean;
  mine?: boolean;
}

export interface NewReportInput {
  type: ReportType;
  subtype?: ReportSubtype;
  location: LatLng;
  heading?: number;
  note?: string;
}

export type TrafficSeverity = 'moderate' | 'heavy' | 'standstill';

/** A stretch of road with slow traffic, built from reports and (later) speed data. */
export interface TrafficSegment {
  id: ID;
  severity: TrafficSeverity;
  geometry: LatLng[];
  speedKmh?: number;
  /** Estimated extra time to pass the segment. */
  delayS?: number;
  updatedAt: ISODateTime;
}

/** Another app user near you. Location is approximate and the id rotates, so people cannot be followed. */
export interface NearbyUser {
  id: ID;
  location: LatLng;
  heading?: number;
  /** `taxi` = verified taxi driver who is currently visible to riders. */
  kind: 'driver' | 'taxi';
  avatarColor: string;
  lastSeenAt: ISODateTime;
}

// ---------------------------------------------------------------------------
// Rides: drivers, trips, bookings
// ---------------------------------------------------------------------------

export type BaseKind = 'home' | 'work';

/** Where a driver usually starts. Public version: neighbourhood name + approximate area only. */
export interface DriverBase {
  kind: BaseKind;
  /** Neighbourhood / area name, e.g. "Karrada". */
  areaName: string;
  /** Grid-snapped centre of the area (never the exact address). */
  approxCenter: LatLng;
  approxRadiusM: number;
}

/** Owner-only version with the exact point. */
export interface DriverBasePrivate extends DriverBase {
  exact: LatLng;
}

export interface Vehicle {
  make: string;
  model: string;
  /** Colour name for display, e.g. "White". */
  color: string;
  colorHex?: string;
  year?: number;
  /** Public, masked plate, e.g. "Baghdad ••••23". */
  plateMasked: string;
  /** Full plate. Only present for the driver themself and for riders with a confirmed booking. */
  plate?: string;
  /** Passenger seats offered (1..6). */
  seats: number;
  hasAirConditioning: boolean;
}

export type VerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';

export type VerificationDocKind = 'driving_license' | 'taxi_permit' | 'vehicle_registration' | 'national_id';

export interface DriverProfile {
  userId: ID;
  profile: PublicProfile;
  vehicle: Vehicle;
  bases: DriverBase[];
  verification: VerificationStatus;
  bio?: string;
  completedTrips: number;
  /** 0..1 share of accepted bookings the driver did not cancel. */
  reliability: number;
  /** Typical time to reply in chat, minutes. */
  responseMinutes?: number;
  preferences: {
    smokingAllowed: boolean;
    /** Driver accepts riders with large luggage. */
    luggageOk: boolean;
    /** Free text the driver adds, e.g. "Quiet ride, Quran radio in the morning". */
    note?: string;
  };
}

export interface DriverProfileInput {
  vehicle: Omit<Vehicle, 'plateMasked'> & { plate: string };
  bases: { kind: BaseKind; exact: LatLng; areaName?: string }[];
  bio?: string;
  preferences: DriverProfile['preferences'];
}

/** Result row for "drivers near me". */
export interface DriverSummary {
  driver: DriverProfile;
  /** Distance from the search centre to the nearest base's approximate centre, rounded to 100 m. */
  distanceM: number;
  nearestBase: BaseKind;
  /** Upcoming trips with free seats, soonest first (max 3). */
  nextTrips: Trip[];
}

export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'any';

export interface NearbyDriversQuery {
  center: LatLng;
  radiusM: number;
  /** Only drivers with a trip on this date (default: any upcoming). */
  date?: LocalDate;
  timeOfDay?: TimeOfDay;
  minSeats?: number;
  verifiedOnly?: boolean;
}

export type TripStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled';

export interface TripEndpoint {
  label: string;
  /** For a trip's start at a driver base this is the APPROXIMATE centre. */
  location: LatLng;
  baseKind?: BaseKind;
}

/**
 * A ride the driver offers, e.g. "Tomorrow 07:30 from home (Karrada) to Mansour, 4 seats".
 * There is no price: rider and driver agree on it in chat.
 */
export interface Trip {
  id: ID;
  driverId: ID;
  date: LocalDate;
  departureTime: LocalTime;
  /** Driver may leave up to this many minutes earlier/later. */
  flexMinutes: number;
  from: TripEndpoint;
  to: TripEndpoint;
  seatsTotal: number;
  /** Seats held by confirmed bookings. */
  seatsBooked: number;
  status: TripStatus;
  note?: string;
  /** Repeat on these weekdays (0 = Sunday .. 6 = Saturday). */
  repeatWeekdays?: number[];
  createdAt: ISODateTime;
  /** Confirmed riders. Only returned to the driver and to riders on the trip. */
  riders?: PublicProfile[];
  /** Group chat for the driver and confirmed riders. */
  groupThreadId?: ID;
}

export interface NewTripInput {
  date: LocalDate;
  departureTime: LocalTime;
  flexMinutes: number;
  from: TripEndpoint;
  to: TripEndpoint;
  seatsTotal: number;
  note?: string;
  repeatWeekdays?: number[];
}

export type BookingStatus = 'requested' | 'confirmed' | 'declined' | 'cancelled' | 'completed' | 'no_show';

export type Currency = 'IQD' | 'USD';

/** What rider and driver agreed in chat. Recorded for clarity only: the app never handles money. */
export interface AgreedPrice {
  amount: number;
  currency: Currency;
  per: 'seat' | 'trip';
  agreedAt: ISODateTime;
}

export interface Booking {
  id: ID;
  tripId: ID;
  driverId: ID;
  riderId: ID;
  seats: number;
  /** Exact pickup point: visible to the driver only after the booking is confirmed. */
  pickup: { label: string; location: LatLng };
  dropoff?: { label: string; location?: LatLng };
  note?: string;
  status: BookingStatus;
  cancelledBy?: 'rider' | 'driver';
  cancelReason?: string;
  agreedPrice?: AgreedPrice;
  /** Direct chat between this rider and the driver. */
  threadId?: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  pickedUpAt?: ISODateTime;
  ratingByRider?: number;
  ratingByDriver?: number;
}

export interface BookingRequestInput {
  tripId: ID;
  seats: number;
  pickup: { label: string; location: LatLng };
  dropoff?: { label: string; location?: LatLng };
  note?: string;
}

export interface BookingWithContext {
  booking: Booking;
  trip: Trip;
  driver: DriverProfile;
  rider: PublicProfile;
}

export type LivePhase = 'not_started' | 'driver_en_route' | 'arrived_at_pickup' | 'on_board' | 'completed';

/** Live view of a trip on the day of travel. */
export interface LiveTripState {
  tripId: ID;
  phase: LivePhase;
  driverLocation?: LatLng;
  driverHeading?: number;
  /** For the viewing rider: estimated seconds until the driver reaches their pickup. */
  etaToPickupS?: number;
  updatedAt: ISODateTime;
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

export type ThreadKind = 'direct' | 'trip_group';

export interface ChatThread {
  id: ID;
  kind: ThreadKind;
  /** Group title, e.g. "Tomorrow 07:30 · Karrada → Mansour". Direct threads use the other person's name. */
  title?: string;
  participants: PublicProfile[];
  tripId?: ID;
  bookingId?: ID;
  lastMessage?: ChatMessage;
  unreadCount: number;
  updatedAt: ISODateTime;
  /** The other person in a direct thread is blocked by me. */
  blockedByMe?: boolean;
}

export type MessageKind = 'text' | 'price_offer' | 'location' | 'system';

export type MessageStatus = 'sending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface PriceOffer {
  amount: number;
  currency: Currency;
  per: 'seat' | 'trip';
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
  /** Booking the offer applies to, if any. Accepting it sets `Booking.agreedPrice`. */
  bookingId?: ID;
  respondedAt?: ISODateTime;
}

export interface ChatMessage {
  id: ID;
  threadId: ID;
  /** `system` for automatic messages (booking confirmed, rider joined, ...). */
  senderId: ID | 'system';
  kind: MessageKind;
  text?: string;
  priceOffer?: PriceOffer;
  location?: { label?: string; location: LatLng };
  /** For system messages: i18n key in the `chat` namespace plus params, so they show in the reader's language. */
  systemKey?: string;
  systemParams?: Record<string, string | number>;
  createdAt: ISODateTime;
  status: MessageStatus;
  /** Client-generated id for optimistic sends / de-duplication. */
  clientId?: string;
}

export interface SendMessageInput {
  kind: 'text' | 'price_offer' | 'location';
  text?: string;
  priceOffer?: Pick<PriceOffer, 'amount' | 'currency' | 'per' | 'bookingId'>;
  location?: { label?: string; location: LatLng };
  clientId: string;
}

// ---------------------------------------------------------------------------
// Realtime events (mock now, Supabase Realtime / websockets later)
// ---------------------------------------------------------------------------

export type ServiceEvent =
  | { type: 'report.upserted'; report: HazardReport }
  | { type: 'report.removed'; reportId: ID }
  | { type: 'traffic.updated'; segments: TrafficSegment[] }
  | { type: 'presence.updated'; users: NearbyUser[] }
  | { type: 'message.upserted'; message: ChatMessage }
  | { type: 'thread.upserted'; thread: ChatThread }
  | { type: 'typing'; threadId: ID; userId: ID; isTyping: boolean }
  | { type: 'booking.upserted'; booking: Booking }
  | { type: 'trip.upserted'; trip: Trip }
  | { type: 'live.updated'; state: LiveTripState }
  | { type: 'me.updated'; me: Me };

/** Error codes services throw (as `ServiceError`). UI maps them to translated messages (`errors:<code>`). */
export type ServiceErrorCode =
  | 'invalid_input'
  | 'not_found'
  | 'unauthorized'
  | 'forbidden'
  | 'rate_limited'
  | 'conflict'
  | 'seats_unavailable'
  | 'code_invalid'
  | 'code_expired'
  | 'too_many_attempts'
  | 'network'
  | 'blocked'
  | 'unknown';
