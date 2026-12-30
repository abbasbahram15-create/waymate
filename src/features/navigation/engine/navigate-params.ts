/** `/navigate` route params (docs/ARCHITECTURE.md §10.1): `to`, `toName`, `via`, `viaNames`, `tripId`. */
import type { LatLng } from '@/services/types';

export interface NavigateTarget {
  location: LatLng;
  name?: string;
}

export interface NavigateInput {
  destination: NavigateTarget;
  waypoints?: NavigateTarget[];
  tripId?: string;
}

export interface ParsedNavigateParams {
  destination: NavigateTarget;
  waypoints: NavigateTarget[];
  tripId?: string;
}

export type NavigateParams = Record<string, string>;
type RawParams = Record<string, string | string[] | undefined>;

const MAX_WAYPOINTS = 20;
const NAME_SEPARATOR = '|';

const coord = (n: number) => String(Math.round(n * 1e6) / 1e6);
const pointText = (p: LatLng) => `${coord(p.latitude)},${coord(p.longitude)}`;

export function buildNavigateParams(input: NavigateInput): NavigateParams {
  const params: NavigateParams = { to: pointText(input.destination.location) };
  if (input.destination.name) params.toName = input.destination.name;
  const via = input.waypoints ?? [];
  if (via.length > 0) {
    params.via = via.map((w) => pointText(w.location)).join(';');
    if (via.some((w) => w.name)) params.viaNames = via.map((w) => (w.name ?? '').split(NAME_SEPARATOR).join(' ')).join(NAME_SEPARATOR);
  }
  if (input.tripId) params.tripId = input.tripId;
  return params;
}

function first(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function parsePoint(text: string | undefined): LatLng | null {
  if (!text) return null;
  const parts = text.split(',');
  if (parts.length !== 2) return null;
  const latitude = Number(parts[0]);
  const longitude = Number(parts[1]);
  if (parts[0].trim() === '' || parts[1].trim() === '') return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

/** `null` when `to` is missing or not a coordinate pair, or any `via` point is invalid. */
export function parseNavigateParams(params: RawParams): ParsedNavigateParams | null {
  const to = parsePoint(first(params.to));
  if (!to) return null;
  const toName = first(params.toName)?.trim();
  const destination: NavigateTarget = toName ? { location: to, name: toName } : { location: to };

  const waypoints: NavigateTarget[] = [];
  const viaText = first(params.via);
  if (viaText) {
    const points = viaText.split(';').slice(0, MAX_WAYPOINTS);
    const names = (first(params.viaNames) ?? '').split(NAME_SEPARATOR);
    for (let i = 0; i < points.length; i++) {
      const p = parsePoint(points[i]);
      if (!p) return null;
      const name = names[i]?.trim();
      waypoints.push(name ? { location: p, name } : { location: p });
    }
  }
  const tripId = first(params.tripId);
  return { destination, waypoints, ...(tripId ? { tripId } : {}) };
}
