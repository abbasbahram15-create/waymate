/**
 * Names for approximate places, in the viewer's language, from the curated list of Iraqi neighbourhoods,
 * cities and roads that the demo backend uses too (`src/services/mock/areas.ts`, plain data).
 *
 * - `areaNameAt`: never more precise than a neighbourhood ("Karrada"), used for driver bases and pickups
 *   that are not yet confirmed;
 * - `roadNameAt`: the road a report is on, when a known road passes within 150 m.
 */
import { CITIES } from '@/services/mock/areas';
import type { LanguageCode, LatLng, LocalizedText } from '@/services/types';
import { distanceM, nearestOnLine } from '@/utils/geo';

import { localized, serverText } from './texts';

interface Named {
  name: LocalizedText;
  location: LatLng;
}

const AREAS: readonly Named[] = CITIES.flatMap((city) => city.areas.map((a) => ({ name: a.name, location: a.location })));
const CITY_CENTERS: readonly Named[] = CITIES.map((c) => ({ name: c.name, location: c.center }));
const ROADS: readonly { name: LocalizedText; line: LatLng[] }[] = CITIES.flatMap((city) =>
  (city.roads ?? []).filter((r) => r.line.length >= 2).map((r) => ({ name: r.name, line: r.line })),
);

/** A known neighbourhood within this distance names the area (same as the demo backend). */
export const KNOWN_AREA_RADIUS_M = 6000;
/** Otherwise a city within this distance does. */
export const CITY_RADIUS_M = 30_000;

function nearest(list: readonly Named[], p: LatLng): { item: Named; d: number } | null {
  let best: Named | null = null;
  let bestD = Infinity;
  for (const item of list) {
    const d = distanceM(p, item.location);
    if (d < bestD) {
      best = item;
      bestD = d;
    }
  }
  return best ? { item: best, d: bestD } : null;
}

/** Neighbourhood (or city) around `p` in `lang`; "Nearby area" when nothing known is close. */
export function areaNameAt(p: LatLng, lang: LanguageCode): string {
  const area = nearest(AREAS, p);
  if (area && area.d <= KNOWN_AREA_RADIUS_M) return localized(area.item.name, lang);
  const city = nearest(CITY_CENTERS, p);
  if (city && city.d <= CITY_RADIUS_M) return localized(city.item.name, lang);
  return serverText('nearbyArea', lang);
}

/** Name of the known road within `maxM` of `p`, in `lang`. */
export function roadNameAt(p: LatLng, lang: LanguageCode, maxM = 150): string | undefined {
  let best: LocalizedText | undefined;
  let bestD = maxM;
  for (const road of ROADS) {
    const d = nearestOnLine(road.line, p).offsetM;
    if (d <= bestD) {
      best = road.name;
      bestD = d;
    }
  }
  return best ? localized(best, lang) : undefined;
}
