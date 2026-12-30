/**
 * Small spherical-geometry helpers used by <AppMap> (circles drawn as polygons, bounds for camera fits).
 * Plain math on a sphere with the mean Earth radius — the same model as turf — and no allocations beyond
 * the returned values, because circles are rebuilt whenever their props change.
 */
import type { Bounds, LatLng } from '@/services/types';

/** Mean Earth radius (IUGG), as used by turf and haversine distances elsewhere in the app. */
export const EARTH_RADIUS_M = 6_371_008.8;

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
const toDegrees = (radians: number) => (radians * 180) / Math.PI;

/** Great-circle distance in metres. */
export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The point `distanceM` away from `origin` along the initial bearing `bearingDeg` (clockwise from north). */
export function destinationPoint(origin: LatLng, distanceM: number, bearingDeg: number): LatLng {
  const angular = distanceM / EARTH_RADIUS_M;
  const bearing = toRadians(bearingDeg);
  const lat1 = toRadians(origin.latitude);
  const lng1 = toRadians(origin.longitude);
  const sinLat2 = Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing);
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
  const lng2 =
    lng1 +
    Math.atan2(Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1), Math.cos(angular) - Math.sin(lat1) * sinLat2);
  return { latitude: toDegrees(lat2), longitude: ((toDegrees(lng2) + 540) % 360) - 180 };
}

/**
 * A closed ring approximating a circle on the ground: `steps` points clockwise from due north, plus the
 * first point repeated at the end (GeoJSON polygon rings and native polygons both accept that).
 */
export function circlePolygon(center: LatLng, radiusM: number, steps = 64): LatLng[] {
  const count = Math.max(3, Math.round(steps));
  const ring: LatLng[] = [];
  for (let i = 0; i < count; i++) {
    ring.push(destinationPoint(center, radiusM, (360 * i) / count));
  }
  ring.push({ ...ring[0] });
  return ring;
}

/** Smallest box containing every coordinate. Throws on an empty list (there is nothing to frame). */
export function boundsOf(coords: readonly LatLng[]): Bounds {
  if (coords.length === 0) throw new RangeError('boundsOf needs at least one coordinate');
  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;
  for (const { latitude, longitude } of coords) {
    if (latitude > north) north = latitude;
    if (latitude < south) south = latitude;
    if (longitude > east) east = longitude;
    if (longitude < west) west = longitude;
  }
  return { north, south, east, west };
}

export function boundsCenter(bounds: Bounds): LatLng {
  return { latitude: (bounds.north + bounds.south) / 2, longitude: (bounds.east + bounds.west) / 2 };
}
