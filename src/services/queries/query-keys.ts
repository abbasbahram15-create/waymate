/**
 * TanStack Query keys (`qk.*`). Every key starts with a scope word so groups can be invalidated at once
 * (`qk.reports()` matches every reports query).
 *
 * Location-based keys use the centre of a 200 m grid cell (rounded to 5 decimals), and the query asks
 * the server for that same cell centre: moving around inside a cell reuses the cache, the data is a pure
 * function of the key, and realtime-sync can tell from the key which area a cached list covers.
 */
import type { QueryKey } from '@tanstack/react-query';

import { gridCell } from '@/utils/geo';

import type { ID, LanguageCode, LatLng, NearbyDriversQuery, RouteRequest } from '../types';

/** Grid size for location keys (ARCHITECTURE §4). */
export const LOCATION_CELL_M = 200;

const round = (n: number, decimals: number) => Number(n.toFixed(decimals));

/** The centre of the 200 m cell containing `p`. */
export function cellCenter(p: LatLng, cellM = LOCATION_CELL_M): LatLng {
  const { center } = gridCell(p, cellM);
  return { latitude: round(center.latitude, 5), longitude: round(center.longitude, 5) };
}

/** A key part for a cell centre: `[lat, lng]`. */
const cellPart = (p: LatLng, cellM = LOCATION_CELL_M) => {
  const c = cellCenter(p, cellM);
  return [c.latitude, c.longitude] as const;
};

const pointPart = (p: LatLng) => [round(p.latitude, 5), round(p.longitude, 5)] as const;

export const qk = {
  // --- profile -------------------------------------------------------------------------------------
  me: () => ['me'] as const,
  profile: (userId: ID) => ['profile', userId] as const,
  blocked: () => ['blocked'] as const,

  // --- community -----------------------------------------------------------------------------------
  reports: () => ['reports'] as const,
  /** `['reports', 'near', lat, lng, radiusM]` */
  reportsNear: (center: LatLng, radiusM: number) => ['reports', 'near', ...cellPart(center), radiusM] as const,
  traffic: () => ['traffic'] as const,
  /** `['traffic', 'near', lat, lng, radiusM]` */
  trafficNear: (center: LatLng, radiusM: number) => ['traffic', 'near', ...cellPart(center), radiusM] as const,
  presence: () => ['presence'] as const,
  /** `['presence', 'near', lat, lng, radiusM]` */
  nearbyUsers: (center: LatLng, radiusM: number) => ['presence', 'near', ...cellPart(center), radiusM] as const,

  // --- rider side ----------------------------------------------------------------------------------
  drivers: () => ['drivers'] as const,
  nearbyDrivers: (q: NearbyDriversQuery) =>
    [
      'drivers',
      'near',
      ...cellPart(q.center),
      q.radiusM,
      { date: q.date ?? null, timeOfDay: q.timeOfDay ?? null, minSeats: q.minSeats ?? null, verifiedOnly: q.verifiedOnly ?? false },
    ] as const,
  driver: (driverId: ID) => ['driver', driverId] as const,
  driverTrips: (driverId: ID) => ['driver', driverId, 'trips'] as const,
  driverReviews: (driverId: ID) => ['driver', driverId, 'reviews'] as const,
  trip: (tripId: ID) => ['trip', tripId] as const,
  bookings: () => ['bookings'] as const,
  myBookings: () => ['bookings', 'mine'] as const,
  booking: (bookingId: ID) => ['bookings', 'one', bookingId] as const,

  // --- driver side ---------------------------------------------------------------------------------
  myDriver: () => ['myDriver'] as const,
  myDriverProfile: () => ['myDriver', 'profile'] as const,
  myTrips: () => ['myDriver', 'trips'] as const,
  tripBookingsAll: () => ['myDriver', 'tripBookings'] as const,
  tripBookings: (tripId: ID) => ['myDriver', 'tripBookings', tripId] as const,
  liveTrip: (tripId: ID) => ['live', tripId] as const,

  // --- chat ----------------------------------------------------------------------------------------
  chat: () => ['chat'] as const,
  threads: () => ['chat', 'threads'] as const,
  thread: (threadId: ID) => ['chat', 'thread', threadId] as const,
  messagesAll: () => ['chat', 'messages'] as const,
  messages: (threadId: ID) => ['chat', 'messages', threadId] as const,

  // --- places & routes -----------------------------------------------------------------------------
  places: () => ['places'] as const,
  /** Search bias uses a 1 km cell: results barely change within it. */
  placeSearch: (normalizedQuery: string, near: LatLng | undefined, lang: LanguageCode) =>
    ['places', 'search', lang, normalizedQuery, near ? cellPart(near, 1000) : null] as const,
  reverseGeocode: (location: LatLng, lang: LanguageCode) => ['places', 'reverse', lang, ...pointPart(location)] as const,
  routes: (r: RouteRequest) =>
    [
      'routes',
      pointPart(r.origin),
      pointPart(r.destination),
      (r.waypoints ?? []).map(pointPart),
      r.alternatives ?? false,
      typeof r.heading === 'number' ? Math.round(r.heading / 10) * 10 : null,
    ] as const,
};

/** Scopes answered by OpenStreetMap services: the same whoever is signed in, and in any demo world. */
const OSM_SCOPES: ReadonlySet<unknown> = new Set(['routes', 'places']);

/**
 * True for queries answered by the app's backend (everything but routes and place search, whose keys
 * already carry the language): dropped when the user changes, refetched when the demo world moves.
 */
export function isBackendQuery(query: { queryKey: QueryKey }): boolean {
  return !OSM_SCOPES.has(query.queryKey[0]);
}

/** Reads `[scope, 'near', lat, lng, radiusM, ...]` back (realtime-sync uses it to filter by area). */
export function areaOfKey(key: readonly unknown[]): { center: LatLng; radiusM: number } | null {
  const [, kind, latitude, longitude, radiusM] = key;
  if (kind !== 'near' || typeof latitude !== 'number' || typeof longitude !== 'number' || typeof radiusM !== 'number') {
    return null;
  }
  return { center: { latitude, longitude }, radiusM };
}
