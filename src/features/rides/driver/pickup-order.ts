import { distanceM } from "@/utils/geo";
import type { LatLng } from "@/services/types";

export interface PickupPoint {
  id: string;
  location: LatLng;
}

/** Nearest-neighbour order of pickups starting from `base`: always go to the closest rider not yet collected. */
export function pickupOrder(
  base: LatLng,
  pickups: readonly PickupPoint[],
): string[] {
  const left = [...pickups];
  const order: string[] = [];
  let here = base;
  while (left.length > 0) {
    let best = 0;
    let bestDistance = Infinity;
    left.forEach((p, i) => {
      const d = distanceM(here, p.location);
      if (d < bestDistance) {
        best = i;
        bestDistance = d;
      }
    });
    const [next] = left.splice(best, 1);
    order.push(next.id);
    here = next.location;
  }
  return order;
}

/** Moves one id up (-1) or down (+1); out of range returns the same list. */
export function moveInOrder(
  order: readonly string[],
  id: string,
  delta: -1 | 1,
): string[] {
  const from = order.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= order.length) return [...order];
  const next = [...order];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/**
 * Applies a saved (manual) order to the current ids: known ids keep their place, new ids are appended in
 * `fallback` order and ids that disappeared are dropped.
 */
export function reconcileOrder(
  saved: readonly string[],
  fallback: readonly string[],
): string[] {
  const keep = saved.filter((id) => fallback.includes(id));
  return [...keep, ...fallback.filter((id) => !keep.includes(id))];
}
