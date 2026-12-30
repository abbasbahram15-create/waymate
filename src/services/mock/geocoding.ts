/**
 * Offline geocoding for the demo backend and tests: searches the curated places (`osm/curated-places.ts`)
 * plus the demo cities and neighbourhoods of `areas.ts` (all three languages), and labels points with the
 * nearest demo neighbourhood. The app itself serves Photon (`src/services/index.ts`), which falls back to
 * the same curated places when offline.
 */
import { distanceM, isInIraq } from '@/utils/geo';
import { parseInput, schemas } from '@/utils/validation';

import type { GeocodingService } from '../contracts';
import { CURATED_PLACES, curatedPlaceToPlace, matchScore, normalizeForSearch } from '../osm/curated-places';
import type { LanguageCode, LatLng, LocalizedText, Place } from '../types';
import { CITIES, type CityDef } from './areas';
import type { MockContext } from './context';
import { areaNameAt } from './places';

export { normalizeForSearch } from '../osm/curated-places';

interface Entry {
  id: string;
  /** English name, for stable ordering. */
  en: string;
  location: LatLng;
  /** Normalised names in every script. */
  keys: string[];
  toPlace: (language: LanguageCode, kind: Place['kind'], location?: LatLng) => Place;
}

function areaPlace(
  id: string,
  name: LocalizedText & { ar: string; ckb: string },
  category: 'city' | 'neighbourhood',
  city: CityDef,
): Entry['toPlace'] {
  return (language, kind, location) => ({
    id,
    name: name[language] ?? name.en,
    nameLocalized: { en: name.en, ar: name.ar, ckb: name.ckb },
    address: category === 'city' ? undefined : (city.name[language] ?? city.name.en),
    location: { latitude: (location ?? city.center).latitude, longitude: (location ?? city.center).longitude },
    kind,
    category,
    city: city.name[language] ?? city.name.en,
  });
}

const CURATED_ENTRIES: readonly Entry[] = CURATED_PLACES.map((place) => ({
  id: `curated:${place.key}`,
  en: place.name.en,
  location: place.location,
  keys: [place.name.en, place.name.ar, place.name.ckb, ...(place.aliases ?? [])].map(normalizeForSearch),
  toPlace: (language, kind, location) => curatedPlaceToPlace(place, language, kind, location),
}));

const CURATED_NAMES = new Set(CURATED_PLACES.map((p) => normalizeForSearch(p.name.en)));

/** Demo cities and neighbourhoods the curated list does not already have. */
const AREA_ENTRIES: readonly Entry[] = CITIES.flatMap((city) => [
  {
    id: `demo:${city.key}`,
    en: city.name.en,
    location: city.center,
    keys: [city.name.en, city.name.ar, city.name.ckb].map(normalizeForSearch),
    toPlace: (language: LanguageCode, kind: Place['kind'], location?: LatLng) =>
      areaPlace(`demo:${city.key}`, city.name, 'city', city)(language, kind, location ?? city.center),
  },
  ...city.areas.map((a) => ({
    id: `demo:${city.key}:${a.key}`,
    en: a.name.en,
    location: a.location,
    keys: [a.name.en, a.name.ar, a.name.ckb].map(normalizeForSearch),
    toPlace: (language: LanguageCode, kind: Place['kind'], location?: LatLng) =>
      areaPlace(`demo:${city.key}:${a.key}`, a.name, 'neighbourhood', city)(language, kind, location ?? a.location),
  })),
]).filter((entry) => !CURATED_NAMES.has(normalizeForSearch(entry.en)));

/** Curated places first, so equal matches prefer them. */
const SEARCH_ENTRIES: readonly Entry[] = [...CURATED_ENTRIES, ...AREA_ENTRIES];

const NEIGHBOURHOODS = CITIES.flatMap((city) => city.areas.map((area) => ({ city, area })));

export function createMockGeocoding(ctx: MockContext): GeocodingService {
  return {
    search: (query, opts) =>
      ctx.call('geocoding.search', () => {
        const q = normalizeForSearch(parseInput(schemas.searchQuery, query));
        const o = parseInput(schemas.searchOptions, opts) ?? {};
        const language = o.lang ?? ctx.lang();
        if (!q) return [];
        return SEARCH_ENTRIES.map((entry) => ({ entry, s: matchScore(entry.keys, q) }))
          .filter(({ s }) => s > 0)
          .sort(
            (a, b) =>
              b.s - a.s ||
              (o.near ? distanceM(o.near, a.entry.location) - distanceM(o.near, b.entry.location) : 0) ||
              a.entry.en.localeCompare(b.entry.en),
          )
          .slice(0, o.limit ?? 10)
          .map(({ entry }) => entry.toPlace(language, 'search'));
      }),

    reverse: (location, lang) =>
      ctx.call('geocoding.reverse', () => {
        const p = parseInput(schemas.latLng, location);
        const language = lang ? parseInput(schemas.language, lang) : ctx.lang();
        if (!isInIraq(p)) return null;
        const point = { latitude: p.latitude, longitude: p.longitude };
        let best: (typeof NEIGHBOURHOODS)[number] | undefined;
        let bestD = Infinity;
        for (const candidate of NEIGHBOURHOODS) {
          const d = distanceM(point, candidate.area.location);
          if (d < bestD) {
            best = candidate;
            bestD = d;
          }
        }
        if (best && bestD <= 6000) {
          return areaPlace(`demo:${best.city.key}:${best.area.key}`, best.area.name, 'neighbourhood', best.city)(language, 'pin', point);
        }
        return {
          id: `demo:pin:${p.latitude.toFixed(4)},${p.longitude.toFixed(4)}`,
          name: ctx.text(areaNameAt(ctx, point), language),
          location: point,
          kind: 'pin',
          category: 'neighbourhood',
        };
      }),
  };
}
