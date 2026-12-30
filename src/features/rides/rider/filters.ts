/** Filters of "drivers near you" (SPEC §5.5). Dates are Baghdad dates, so "tomorrow" is right at any hour. */
import type {
  LatLng,
  LocalDate,
  NearbyDriversQuery,
  TimeOfDay,
} from "@/services/types";
import { tomorrowInBaghdad } from "@/utils/time";

export interface RideFilters {
  day: LocalDate;
  timeOfDay: TimeOfDay;
  minSeats: number;
  verifiedOnly: boolean;
  near: "current" | "home";
}

/** Search radius around the chosen centre. */
export const NEARBY_RADIUS_M = 5000;

/** Tomorrow, any time, one seat, verified drivers only, around the current location. */
export function defaultFilters(now: Date = new Date()): RideFilters {
  return {
    day: tomorrowInBaghdad(now),
    timeOfDay: "any",
    minSeats: 1,
    verifiedOnly: true,
    near: "current",
  };
}

export function toNearbyQuery(
  filters: RideFilters,
  center: LatLng,
): NearbyDriversQuery {
  return {
    center,
    radiusM: NEARBY_RADIUS_M,
    date: filters.day,
    timeOfDay: filters.timeOfDay,
    minSeats: filters.minSeats,
    verifiedOnly: filters.verifiedOnly,
  };
}

/** How many filters differ from the defaults (shown on the Filters button). The `near` toggle sits outside the sheet. */
export function activeFilterCount(
  filters: RideFilters,
  now: Date = new Date(),
): number {
  const base = defaultFilters(now);
  return (
    (filters.day !== base.day ? 1 : 0) +
    (filters.timeOfDay !== base.timeOfDay ? 1 : 0) +
    (filters.minSeats !== base.minSeats ? 1 : 0) +
    (filters.verifiedOnly !== base.verifiedOnly ? 1 : 0)
  );
}
