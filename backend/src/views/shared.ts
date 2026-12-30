/**
 * Small helpers shared by the view builders and the operations.
 */
import type { BookingStatus, ID, LatLng } from '@/services/types';

import { isUuid } from '../core/ids';

/** Bookings whose seats are held (same as `SEAT_HOLDING` in src/services/mock/views.ts). */
export const SEAT_HOLDING: readonly BookingStatus[] = ['confirmed', 'completed', 'no_show'];

/** Bookings still waiting for the trip: a request, or an accepted seat. */
export const ACTIVE_BOOKING: readonly BookingStatus[] = ['requested', 'confirmed'];

export function isSeatHolding(status: string): boolean {
  return (SEAT_HOLDING as readonly string[]).includes(status);
}

/** Drops `undefined` fields, so JSON answers carry no empty keys (the mock does the same). */
export function definedOnly<T extends object>(value: T): T {
  for (const key of Object.keys(value) as (keyof T)[]) if (value[key] === undefined) delete value[key];
  return value;
}

export function point(latitude: number, longitude: number): LatLng {
  return { latitude, longitude };
}

/** Distinct, lower-cased uuids (anything else can never match a row). */
export function uniqueIds(ids: Iterable<ID | null | undefined>): ID[] {
  const out = new Set<ID>();
  for (const id of ids) if (isUuid(id)) out.add(id.toLowerCase());
  return [...out];
}

export function msOf(iso: string | null | undefined): number {
  if (!iso) return Number.NEGATIVE_INFINITY;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
}

/** `map.get(key)` grouped into arrays. */
export function groupBy<T, K>(rows: readonly T[], key: (row: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = map.get(k);
    if (list) list.push(row);
    else map.set(k, [row]);
  }
  return map;
}
