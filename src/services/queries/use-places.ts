/** Place search and reverse geocoding (Photon), with the curated places as the offline fallback. */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { services } from '@/services';
import { useSettingsStore } from '@/stores/settings-store';

import { isServiceError } from '../contracts';
import { curatedPlaceToPlace, nearestCuratedPlace, searchCuratedPlaces } from '../osm/curated-places';
import type { LanguageCode, LatLng, Place } from '../types';
import { qk } from './query-keys';

/** Wait this long after the last keystroke before searching. */
export const SEARCH_DEBOUNCE_MS = 250;
/** Shorter queries do not search (the screen shows recent places instead). */
export const SEARCH_MIN_CHARS = 2;
/** Offline: label a point with a curated place this close to it. */
const OFFLINE_REVERSE_MAX_M = 3000;

export interface PlaceSearchResult {
  places: Place[];
  /** True when the search service was unreachable and `places` come from the built-in list. */
  offline: boolean;
}

function useLanguage(): LanguageCode {
  return useSettingsStore((s) => s.language) ?? 'en';
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

const isOffline = (e: unknown) => isServiceError(e) && e.code === 'network';

/** Trimmed, single-spaced, lower-case: equal queries share one cache entry. */
export function cleanQuery(query: string): string {
  return query.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

/**
 * Searches places in Iraq, biased to `near`. Debounced 250 ms; needs at least 2 characters (disabled
 * otherwise). When the search service is unreachable it returns curated places with `offline: true`.
 * The previous results stay visible while the next query loads.
 */
export function usePlaceSearch(query: string, opts: { near?: LatLng; limit?: number } = {}) {
  const language = useLanguage();
  const q = useDebounced(cleanQuery(query), SEARCH_DEBOUNCE_MS);
  const enabled = [...q].length >= SEARCH_MIN_CHARS;
  const { near, limit } = opts;
  return useQuery({
    queryKey: [...qk.placeSearch(q, near, language), limit ?? null],
    queryFn: async (): Promise<PlaceSearchResult> => {
      try {
        return { places: await services.geocoding.search(q, { near, lang: language, limit }), offline: false };
      } catch (e) {
        if (!isOffline(e)) throw e;
        return { places: searchCuratedPlaces(q, { near, lang: language, limit }), offline: true };
      }
    },
    enabled,
    placeholderData: enabled ? keepPreviousData : undefined,
    // Online results barely change; an offline answer is retried as soon as the screen asks again.
    staleTime: (query) => (query.state.data?.offline ? 0 : 10 * 60_000),
  });
}

/**
 * The place at a point (dropped pin, map tap), or null outside Iraq. Pass a fixed point: for the moving
 * GPS position pass `cellCenter(position)` so it does not look up every second. Offline it falls back to
 * the nearest curated place within 3 km.
 */
export function useReverseGeocode(location: LatLng | null | undefined) {
  const language = useLanguage();
  const at = location ? { latitude: Number(location.latitude.toFixed(5)), longitude: Number(location.longitude.toFixed(5)) } : null;
  return useQuery({
    queryKey: at ? qk.reverseGeocode(at, language) : [...qk.places(), 'reverse', 'off'],
    queryFn: async (): Promise<Place | null> => {
      const point = at as LatLng;
      try {
        return await services.geocoding.reverse(point, language);
      } catch (e) {
        if (!isOffline(e)) throw e;
        const nearest = nearestCuratedPlace(point, OFFLINE_REVERSE_MAX_M);
        return nearest ? curatedPlaceToPlace(nearest, language, 'pin', point) : null;
      }
    },
    enabled: !!at,
    staleTime: 30 * 60_000,
  });
}
