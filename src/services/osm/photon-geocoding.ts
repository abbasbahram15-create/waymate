/**
 * Place search and reverse geocoding with Photon (https://photon.komoot.io), limited to Iraq.
 *
 * - Search sends `q`, the bias point (`lat`/`lon`, rounded to ~100 m so nearby searches share the cache),
 *   the Iraq bounding box and `lang` (`en` for English, else `default` = the local name, usually Arabic or
 *   Kurdish). Results outside Iraq (the bounding box also covers parts of Iran, Kuwait, Syria…) are
 *   dropped. Curated places that match the query well are put first (Photon is weak at Arabic/Kurdish
 *   spellings), and Photon results right on top of them are dropped.
 * - Reverse labels a point with the nearest OSM object; the returned place keeps the point itself.
 * - Offline: with `fallback: 'curated'` (default) search answers from the curated places and reverse
 *   uses the nearest curated place; with `'none'` the `network` error reaches the caller (the query hooks
 *   use that to show an "offline" hint next to curated results).
 */
import { IRAQ_BOUNDS, OSM_SERVICES } from '@/config/app';
import { distanceM, isInIraq } from '@/utils/geo';
import { logger } from '@/utils/logger';
import { parseInput, schemas } from '@/utils/validation';

import { isServiceError, type GeocodingService } from '../contracts';
import type { LanguageCode, LatLng, Place } from '../types';
import {
  CURATED_CITIES,
  CURATED_PLACES,
  curatedPlaceToPlace,
  nearestCuratedPlace,
  searchCuratedPlaces,
} from './curated-places';
import type { HttpClient } from './http';

// --- Photon response shapes ------------------------------------------------------------------------

export interface PhotonProperties {
  osm_type?: string;
  osm_id?: number;
  osm_key?: string;
  osm_value?: string;
  type?: string;
  name?: string;
  street?: string;
  housenumber?: string;
  locality?: string;
  district?: string;
  city?: string;
  county?: string;
  state?: string;
  country?: string;
  countrycode?: string;
}

export interface PhotonFeature {
  type?: string;
  properties: PhotonProperties;
  geometry: { type?: string; coordinates: number[] };
}

export interface PhotonResponse {
  type?: string;
  features?: PhotonFeature[];
}

// --- Mapping ---------------------------------------------------------------------------------------

const IRAQ_BBOX = [IRAQ_BOUNDS.west, IRAQ_BOUNDS.south, IRAQ_BOUNDS.east, IRAQ_BOUNDS.north].join(',');
/** Curated cities within this distance name the city of a Photon result (Photon's "city" is often a municipality). */
const CITY_RADIUS_M = 30_000;
/** A Photon result this close to a boosted curated place is treated as the same place. */
const DUPLICATE_RADIUS_M = 150;
/** Reverse geocoding falls back to a curated place this close. */
const CURATED_REVERSE_RADIUS_M = 3000;

const CURATED_CITY_POINTS = CURATED_PLACES.filter((p) => p.category === 'city');

function cityNameNear(point: LatLng, language: LanguageCode): string | undefined {
  let best: (typeof CURATED_CITY_POINTS)[number] | undefined;
  let bestD = CITY_RADIUS_M;
  for (const city of CURATED_CITY_POINTS) {
    const d = distanceM(point, city.location);
    if (d < bestD) {
      best = city;
      bestD = d;
    }
  }
  return best ? CURATED_CITIES[best.city][language] : undefined;
}

function categoryOf(props: PhotonProperties): string | undefined {
  const key = props.osm_key;
  const value = props.osm_value;
  if (key === 'place') {
    if (value === 'city') return 'city';
    if (value === 'town' || value === 'village') return 'town';
    return 'neighbourhood';
  }
  if (key === 'aeroway' && (value === 'aerodrome' || value === 'terminal')) return 'airport';
  if (key === 'amenity' && (value === 'university' || value === 'college')) return 'university';
  if (key === 'amenity' && (value === 'hospital' || value === 'clinic')) return 'hospital';
  if (key === 'shop' && value === 'mall') return 'mall';
  if (key === 'highway') return 'street';
  if (key === 'railway' && value === 'station') return 'station';
  if (key === 'leisure' && (value === 'park' || value === 'stadium')) return value;
  return value;
}

/** Comma for English, Arabic comma for Arabic and Kurdish. */
const listSeparator = (language: LanguageCode) => (language === 'en' ? ', ' : '، ');

export function photonFeatureToPlace(feature: PhotonFeature, language: LanguageCode, kind: Place['kind']): Place | null {
  const props = feature.properties;
  const [longitude, latitude] = feature.geometry.coordinates;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  const location = { latitude, longitude };
  if (!isInIraq(location) || (props.countrycode && props.countrycode.toUpperCase() !== 'IQ')) return null;
  if (!props.osm_type || props.osm_id === undefined) return null;

  const street = [props.street, props.housenumber].filter(Boolean).join(' ');
  const name = props.name ?? (street || props.locality || props.district || props.city);
  if (!name) return null;
  const city = cityNameNear(location, language) ?? props.city ?? props.county ?? props.state;
  const parts: string[] = [];
  for (const part of [street, props.district ?? props.locality, city]) {
    if (part && part !== name && !parts.includes(part)) parts.push(part);
  }
  const category = categoryOf(props);
  return {
    id: `osm:${props.osm_type}${props.osm_id}`,
    name,
    ...(parts.length ? { address: parts.join(listSeparator(language)) } : {}),
    location,
    kind,
    ...(category ? { category } : {}),
    ...(city ? { city } : {}),
  };
}

// --- Client ----------------------------------------------------------------------------------------

export interface PhotonGeocodingOptions {
  http: HttpClient;
  /** Default `OSM_SERVICES.photonBaseUrl`. */
  baseUrl?: string;
  /** What to do when Photon is unreachable. Default `curated`. */
  fallback?: 'curated' | 'none';
  /** Language used when a call does not pass one. Default English. */
  defaultLanguage?: () => LanguageCode;
}

const round = (n: number, decimals: number) => String(Number(n.toFixed(decimals)));
const photonLang = (language: LanguageCode) => (language === 'en' ? 'en' : 'default');

export function createPhotonGeocoding(options: PhotonGeocodingOptions): GeocodingService {
  const baseUrl = (options.baseUrl ?? OSM_SERVICES.photonBaseUrl).replace(/\/+$/, '');
  const fallback = options.fallback ?? 'curated';
  const defaultLanguage = options.defaultLanguage ?? (() => 'en' as const);

  const isNetwork = (e: unknown) => isServiceError(e) && e.code === 'network';

  return {
    async search(query, opts) {
      const q = parseInput(schemas.searchQuery, query).trim();
      const o = parseInput(schemas.searchOptions, opts) ?? {};
      const language = o.lang ?? defaultLanguage();
      const limit = o.limit ?? 10;
      const params = new URLSearchParams({ q, limit: String(Math.min(limit + 5, 20)), bbox: IRAQ_BBOX, lang: photonLang(language) });
      if (o.near) {
        params.set('lat', round(o.near.latitude, 3));
        params.set('lon', round(o.near.longitude, 3));
      }
      let features: PhotonFeature[];
      try {
        const body = await options.http.getJson<PhotonResponse>(`${baseUrl}/api?${params.toString()}`);
        features = body.features ?? [];
      } catch (e) {
        if (fallback === 'curated' && isNetwork(e)) {
          logger.warn('photon unavailable, searching curated places', { reason: isServiceError(e) ? e.details?.reason : undefined });
          return searchCuratedPlaces(q, { near: o.near, lang: language, limit });
        }
        throw e;
      }

      const boosted = searchCuratedPlaces(q, { near: o.near, lang: language, limit: 3, minScore: 2 });
      const seen = new Set(boosted.map((p) => p.id));
      const results: Place[] = [...boosted];
      for (const feature of features) {
        const place = photonFeatureToPlace(feature, language, 'search');
        if (!place || seen.has(place.id)) continue;
        if (boosted.some((b) => distanceM(b.location, place.location) < DUPLICATE_RADIUS_M)) continue;
        seen.add(place.id);
        results.push(place);
      }
      return results.slice(0, limit);
    },

    async reverse(location, lang) {
      const p = parseInput(schemas.latLng, location);
      const language = lang ? parseInput(schemas.language, lang) : defaultLanguage();
      if (!isInIraq(p)) return null;
      const point = { latitude: p.latitude, longitude: p.longitude };
      const curated = () => {
        const near = nearestCuratedPlace(point, CURATED_REVERSE_RADIUS_M);
        return near ? curatedPlaceToPlace(near, language, 'pin', point) : null;
      };
      const params = new URLSearchParams({
        lat: round(p.latitude, 5),
        lon: round(p.longitude, 5),
        limit: '1',
        lang: photonLang(language),
      });
      let features: PhotonFeature[];
      try {
        const body = await options.http.getJson<PhotonResponse>(`${baseUrl}/reverse?${params.toString()}`);
        features = body.features ?? [];
      } catch (e) {
        if (fallback === 'curated' && isNetwork(e)) return curated();
        throw e;
      }
      for (const feature of features) {
        const place = photonFeatureToPlace(feature, language, 'pin');
        if (place) return { ...place, location: point };
      }
      return curated();
    },
  };
}
