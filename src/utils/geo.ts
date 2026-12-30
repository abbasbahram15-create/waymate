/**
 * Geo math on WGS84 coordinates (haversine distances, local planar projections for nearest-point
 * math). Pure functions, no dependencies: they run on every location tick while navigating.
 */
import { IRAQ_BOUNDS } from '@/config/app';
import type { Bounds, LatLng } from '@/services/types';

/** Mean Earth radius (m), the same value turf uses. */
export const EARTH_RADIUS_M = 6_371_008.8;
/** Metres per degree of latitude (and of longitude at the equator) used for grids. */
const M_PER_DEG = 111_320;

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Great-circle distance in metres. */
export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Initial bearing from a to b, degrees clockwise from north, 0 ≤ result < 360. */
export function bearingDeg(a: LatLng, b: LatLng): number {
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** The point `distance` metres from `p` along `bearing` (degrees). */
export function destinationPoint(p: LatLng, distance: number, bearing: number): LatLng {
  const angular = distance / EARTH_RADIUS_M;
  const theta = toRad(bearing);
  const lat1 = toRad(p.latitude);
  const lng1 = toRad(p.longitude);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(theta));
  const lng2 =
    lng1 +
    Math.atan2(Math.sin(theta) * Math.sin(angular) * Math.cos(lat1), Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2));
  return { latitude: toDeg(lat2), longitude: ((toDeg(lng2) + 540) % 360) - 180 };
}

/** Linear interpolation between two close points (t in 0..1). */
export function interpolate(a: LatLng, b: LatLng, t: number): LatLng {
  return {
    latitude: a.latitude + (b.latitude - a.latitude) * t,
    longitude: a.longitude + (b.longitude - a.longitude) * t,
  };
}

export function lineLengthM(line: readonly LatLng[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += distanceM(line[i - 1], line[i]);
  return total;
}

/** The point `m` metres along the line (clamped to its ends). */
export function pointAlong(line: readonly LatLng[], m: number): LatLng {
  if (line.length === 0) throw new RangeError('pointAlong: empty line');
  if (m <= 0 || line.length === 1) return line[0];
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const seg = distanceM(line[i - 1], line[i]);
    if (walked + seg >= m) return interpolate(line[i - 1], line[i], seg === 0 ? 0 : (m - walked) / seg);
    walked += seg;
  }
  return line[line.length - 1];
}

export interface NearestOnLine {
  /** Closest point on the line. */
  point: LatLng;
  /** Distance from the start of the line to `point`, metres. */
  alongM: number;
  /** Distance from the query point to `point`, metres. */
  offsetM: number;
  /** Index of the segment (line[i] → line[i + 1]) that holds `point`. */
  segmentIndex: number;
}

/**
 * Closest point on a polyline. Each segment is projected in a local equirectangular frame centred on
 * the query point (exact enough for road segments), distances are haversine.
 */
export function nearestOnLine(line: readonly LatLng[], p: LatLng): NearestOnLine {
  if (line.length === 0) throw new RangeError('nearestOnLine: empty line');
  if (line.length === 1) return { point: line[0], alongM: 0, offsetM: distanceM(p, line[0]), segmentIndex: 0 };
  const kx = Math.cos(toRad(p.latitude));
  let best: NearestOnLine | null = null;
  let walked = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const ax = (a.longitude - p.longitude) * kx;
    const ay = a.latitude - p.latitude;
    const dx = (b.longitude - a.longitude) * kx;
    const dy = b.latitude - a.latitude;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const point = interpolate(a, b, t);
    const offsetM = distanceM(p, point);
    const seg = distanceM(a, b);
    if (!best || offsetM < best.offsetM) best = { point, alongM: walked + seg * t, offsetM, segmentIndex: i };
    walked += seg;
  }
  return best as NearestOnLine;
}

/** The part of the line between `fromM` and `toM` metres along it. */
export function sliceLine(line: readonly LatLng[], fromM: number, toM: number): LatLng[] {
  if (line.length < 2) return [...line];
  const start = Math.max(0, Math.min(fromM, toM));
  const end = Math.max(fromM, toM);
  const out: LatLng[] = [pointAlong(line, start)];
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    walked += distanceM(line[i - 1], line[i]);
    if (walked > start && walked < end) out.push(line[i]);
    if (walked >= end) break;
  }
  out.push(pointAlong(line, end));
  return out;
}

/** Adds points so that no segment is longer than `stepM` (smooth simulated movement, mock routes). */
export function densifyLine(line: readonly LatLng[], stepM: number): LatLng[] {
  if (line.length < 2) return [...line];
  const out: LatLng[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const pieces = Math.max(1, Math.ceil(distanceM(a, b) / stepM));
    for (let k = 1; k <= pieces; k++) out.push(interpolate(a, b, k / pieces));
  }
  return out;
}

export interface GridCell {
  row: number;
  col: number;
  center: LatLng;
}

/**
 * Square-ish grid cells of `cellM` metres. Rows are latitude bands; the column width of a row uses the
 * row's centre latitude, so every point of a row shares one consistent grid.
 */
export function gridCell(p: LatLng, cellM: number): GridCell {
  const latStep = cellM / M_PER_DEG;
  const row = Math.floor(p.latitude / latStep);
  const latitude = (row + 0.5) * latStep;
  const lngStep = cellM / (M_PER_DEG * Math.cos(toRad(latitude)));
  const col = Math.floor(p.longitude / lngStep);
  const longitude = (col + 0.5) * lngStep;
  return { row, col, center: { latitude: round6(latitude), longitude: round6(longitude) } };
}

/** Cache key for location-based queries: points in the same `cellM` cell share a key. */
export function cellKey(p: LatLng, cellM = 200): string {
  const { row, col } = gridCell(p, cellM);
  return `${cellM}:${row}:${col}`;
}

/** Bounding box of a circle (for cheap pre-filtering before exact distances). */
export function boundsAround(center: LatLng, radiusM: number): Bounds {
  const dLat = toDeg(radiusM / EARTH_RADIUS_M);
  const dLng = dLat / Math.max(0.01, Math.cos(toRad(center.latitude)));
  return {
    north: center.latitude + dLat,
    south: center.latitude - dLat,
    east: center.longitude + dLng,
    west: center.longitude - dLng,
  };
}

export function isInBounds(p: LatLng, b: Bounds): boolean {
  return p.latitude <= b.north && p.latitude >= b.south && p.longitude <= b.east && p.longitude >= b.west;
}

/**
 * Simplified outline of Iraq [lat, lng], buffered a few km outward so border towns are kept.
 * Used with IRAQ_BOUNDS to drop search results from neighbouring countries (Kuwait City, Kermanshah,
 * Deir ez-Zor…) that a bounding box alone would let through.
 */
const IRAQ_OUTLINE: readonly (readonly [number, number])[] = [
  [37.45, 43.4], // north (IRAQ_BOUNDS clips at 37.38)
  [37.45, 44.9], // Turkey–Iran–Iraq tripoint
  [36.95, 45.05],
  [36.6, 45.12], // Haji Omaran
  [36.2, 45.4], // Qaladiza
  [35.65, 46.05], // Penjwen
  [35.25, 46.3], // Tawella
  [34.95, 46.05],
  [34.55, 45.52], // Khanaqin
  [34.3, 45.52],
  [33.8, 45.7], // Mandali
  [33.4, 45.9],
  [33.1, 46.12], // Badra
  [32.85, 46.45],
  [32.45, 47.05], // Ali al-Gharbi
  [32.0, 47.4], // Fakkah
  [31.75, 47.8],
  [31.0, 47.8], // Hawizeh marshes
  [30.5, 48.05], // Shalamcheh
  [29.85, 48.65], // Shatt al-Arab mouth (IRAQ_BOUNDS clips at 48.61)
  [29.85, 48.2], // Khor Abdullah
  [29.97, 47.9], // Umm Qasr
  [30.03, 47.7], // Safwan
  [29.85, 47.15],
  [29.0, 46.5], // Iraq–Kuwait–Saudi tripoint
  [29.0, 45.0],
  [29.45, 44.0],
  [29.72, 43.4], // north of Rafha
  [30.2, 42.6],
  [31.0, 41.4], // north of Arar
  [32.1, 39.2], // Iraq–Jordan–Saudi tripoint
  [33.0, 38.75], // Trebil
  [33.42, 38.7], // Iraq–Jordan–Syria tripoint
  [34.45, 40.92], // Al-Qaim
  [35.1, 41.22],
  [35.7, 41.3],
  [36.35, 41.27], // west of Sinjar
  [36.85, 42.05], // Rabia
  [37.12, 42.25], // Faysh Khabur
  [37.22, 42.55], // Ibrahim Khalil
  [37.3, 43.0],
];

function inPolygon(p: LatLng, polygon: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [yi, xi] = polygon[i];
    const [yj, xj] = polygon[j];
    const crosses = yi > p.latitude !== yj > p.latitude;
    if (crosses && p.longitude < ((xj - xi) * (p.latitude - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** True inside Iraq (bounding box + simplified border outline). */
export function isInIraq(p: LatLng): boolean {
  return isInBounds(p, IRAQ_BOUNDS) && inPolygon(p, IRAQ_OUTLINE);
}
