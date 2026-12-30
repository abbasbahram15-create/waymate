/**
 * Driving routes from OSRM (`route/v1/driving`), mapped to the app's `Route` type.
 *
 * Development uses the public demo server (`OSM_SERVICES.osrmBaseUrl`); production points the same client
 * at a self-hosted OSRM (docs/COSTS.md). When OSRM cannot be reached (offline, timeout, rate limit) the
 * client returns a straight-line estimate with `source: 'fallback'` so navigation can still start; the UI
 * says it is an estimate. OSRM's `NoRoute` / `NoSegment` become `ServiceError('not_found')`.
 */
import { OSM_SERVICES } from '@/config/app';
import { bearingDeg, densifyLine, lineLengthM } from '@/utils/geo';
import { newId } from '@/utils/id';
import { logger } from '@/utils/logger';
import { parseInput, schemas } from '@/utils/validation';

import { isServiceError, ServiceError, type RoutingService } from '../contracts';
import type { Lane, LatLng, Maneuver, ManeuverModifier, ManeuverType, Route, RouteRequest, RouteStep } from '../types';
import type { HttpClient } from './http';

// --- OSRM response shapes (only the fields we read) ------------------------------------------------

type LngLat = [number, number] | number[];

export interface OsrmManeuver {
  type: string;
  modifier?: string;
  location: LngLat;
  bearing_before: number;
  bearing_after: number;
  exit?: number;
}

export interface OsrmStep {
  maneuver: OsrmManeuver;
  name?: string;
  ref?: string;
  destinations?: string;
  distance: number;
  duration: number;
  geometry: { coordinates: LngLat[] };
  intersections?: { lanes?: { indications: string[]; valid: boolean }[] }[];
}

export interface OsrmRoute {
  distance: number;
  duration: number;
  geometry: { coordinates: LngLat[] };
  legs: { summary?: string; steps: OsrmStep[] }[];
}

export interface OsrmResponse {
  code: string;
  message?: string;
  routes?: OsrmRoute[];
}

// --- Mapping ---------------------------------------------------------------------------------------

const MANEUVER_TYPES: ReadonlySet<string> = new Set<ManeuverType>([
  'depart',
  'arrive',
  'turn',
  'new name',
  'continue',
  'merge',
  'on ramp',
  'off ramp',
  'fork',
  'end of road',
  'use lane',
  'roundabout',
  'rotary',
  'roundabout turn',
  'exit roundabout',
  'exit rotary',
  'notification',
]);

const MODIFIERS: ReadonlySet<string> = new Set<ManeuverModifier>([
  'uturn',
  'sharp right',
  'right',
  'slight right',
  'straight',
  'slight left',
  'left',
  'sharp left',
]);

const isManeuverType = (t: string): t is ManeuverType => MANEUVER_TYPES.has(t);
const isModifier = (m: string): m is ManeuverModifier => MODIFIERS.has(m);

const toLatLng = (c: LngLat): LatLng => ({ latitude: c[1], longitude: c[0] });
const toBearing = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;
const nonEmpty = (s: string | undefined) => (s && s.trim() ? s : undefined);

function mapManeuver(m: OsrmManeuver): Maneuver {
  const maneuver: Maneuver = {
    // Newer OSRM versions may add types; "turn" is the safest generic instruction.
    type: isManeuverType(m.type) ? m.type : 'turn',
    location: toLatLng(m.location),
    bearingBefore: toBearing(m.bearing_before),
    bearingAfter: toBearing(m.bearing_after),
  };
  if (m.modifier && isModifier(m.modifier)) maneuver.modifier = m.modifier;
  if (typeof m.exit === 'number') maneuver.exit = m.exit;
  return maneuver;
}

function mapStep(s: OsrmStep): RouteStep {
  const step: RouteStep = {
    id: newId('st'),
    maneuver: mapManeuver(s.maneuver),
    name: s.name ?? '',
    distanceM: Math.round(s.distance),
    durationS: Math.round(s.duration),
    geometry: s.geometry.coordinates.map(toLatLng),
  };
  const ref = nonEmpty(s.ref);
  if (ref) step.ref = ref;
  const destinations = nonEmpty(s.destinations);
  if (destinations) step.destinations = destinations;
  const lanes = s.intersections?.[0]?.lanes;
  if (lanes?.length) step.lanes = lanes.map((l): Lane => ({ indications: [...l.indications], valid: l.valid }));
  return step;
}

/** Leg summaries are "Road A, Road B"; joins the legs and drops repeats. */
function summaryOf(route: OsrmRoute): string {
  const names: string[] = [];
  for (const leg of route.legs) {
    for (const name of (leg.summary ?? '').split(', ')) {
      if (name.trim() && !names.includes(name)) names.push(name);
    }
  }
  return names.join(', ');
}

export function mapOsrmRoute(route: OsrmRoute): Route {
  return {
    id: newId('rt'),
    geometry: route.geometry.coordinates.map(toLatLng),
    distanceM: Math.round(route.distance),
    durationS: Math.round(route.duration),
    steps: route.legs.flatMap((leg) => leg.steps.map(mapStep)),
    summary: summaryOf(route),
    source: 'osrm',
  };
}

// --- Offline fallback ------------------------------------------------------------------------------

/** Average speed assumed for the straight-line estimate, km/h. */
const FALLBACK_SPEED_KMH = 30;
const fallbackDuration = (m: number) => Math.round(m / ((FALLBACK_SPEED_KMH * 1000) / 3600));

/** A straight line per leg (one `depart` and one `arrive` step each), like OSRM's leg structure. */
export function fallbackRoute(points: readonly LatLng[]): Route {
  const steps: RouteStep[] = [];
  const geometry: LatLng[] = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const leg = densifyLine([points[i], points[i + 1]], 250);
    const length = lineLengthM(leg);
    const end = leg[leg.length - 1];
    const heading = toBearing(bearingDeg(points[i], points[i + 1]));
    steps.push(
      {
        id: newId('st'),
        maneuver: { type: 'depart', location: leg[0], bearingBefore: 0, bearingAfter: heading },
        name: '',
        distanceM: Math.round(length),
        durationS: fallbackDuration(length),
        geometry: leg,
      },
      {
        id: newId('st'),
        maneuver: { type: 'arrive', location: end, bearingBefore: heading, bearingAfter: 0 },
        name: '',
        distanceM: 0,
        durationS: 0,
        geometry: [end, end],
      },
    );
    geometry.push(...(i === 0 ? leg : leg.slice(1)));
    total += length;
  }
  return {
    id: newId('rt'),
    geometry,
    distanceM: Math.round(total),
    durationS: fallbackDuration(total),
    steps,
    summary: '',
    source: 'fallback',
  };
}

// --- Client ----------------------------------------------------------------------------------------

export interface OsrmRoutingOptions {
  http: HttpClient;
  /** Default `OSM_SERVICES.osrmBaseUrl`. */
  baseUrl?: string;
  /** `estimate` (default): straight-line route when OSRM is unreachable. `none`: throw `network`. */
  fallback?: 'estimate' | 'none';
}

const coord = (p: LatLng) => `${p.longitude.toFixed(6)},${p.latitude.toFixed(6)}`;

export function buildOsrmUrl(baseUrl: string, request: RouteRequest): string {
  const points = [request.origin, ...(request.waypoints ?? []), request.destination];
  // OSRM computes alternatives only between two points.
  const alternatives = request.alternatives && points.length === 2 ? '2' : 'false';
  const params = new URLSearchParams({
    steps: 'true',
    geometries: 'geojson',
    overview: 'full',
    alternatives,
    annotations: 'false',
  });
  if (typeof request.heading === 'number' && Number.isFinite(request.heading)) {
    // Start in the direction we are driving (±45°); no constraint on the other points.
    params.set('bearings', [`${toBearing(request.heading)},45`, ...points.slice(1).map(() => '')].join(';'));
  }
  return `${baseUrl.replace(/\/+$/, '')}/route/v1/driving/${points.map(coord).join(';')}?${params.toString()}`;
}

export function createOsrmRouting(options: OsrmRoutingOptions): RoutingService {
  const baseUrl = options.baseUrl ?? OSM_SERVICES.osrmBaseUrl;
  const fallback = options.fallback ?? 'estimate';

  return {
    async route(request) {
      const r = parseInput(schemas.routeRequest, request);
      const points = [r.origin, ...(r.waypoints ?? []), r.destination];
      try {
        const body = await options.http.getJson<OsrmResponse>(buildOsrmUrl(baseUrl, r), { acceptStatuses: [400] });
        if (body.code === 'NoRoute' || body.code === 'NoSegment') {
          throw new ServiceError('not_found', body.message ?? body.code, { details: { reason: body.code } });
        }
        if (body.code !== 'Ok' || !body.routes?.length) {
          throw new ServiceError('network', `OSRM ${body.code}`, { details: { reason: 'http', osrm: body.code } });
        }
        return body.routes.slice(0, 3).map(mapOsrmRoute);
      } catch (e) {
        if (fallback === 'estimate' && isServiceError(e) && e.code === 'network') {
          logger.warn('osrm unavailable, using a straight-line estimate', { reason: e.details?.reason });
          return [fallbackRoute(points)];
        }
        throw e;
      }
    },
  };
}
