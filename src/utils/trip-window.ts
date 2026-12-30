/**
 * When a driver may start a trip (`rides.startTrip`). The app (Start button), the demo backend and the server
 * all use this one rule, so they agree.
 *
 * A trip can be started at any time on its own day in Baghdad, and also
 * - from `START_EARLY_MS` before its departure, even on the evening before (a 00:30 trip started at 23:45), and
 * - until `START_LATE_MS` after the latest moment it may leave (departure + flexibility), even after midnight
 *   (a 23:50 trip started at 00:10).
 * Outside this window the server answers `conflict` with `details.reason` 'too_early' or 'too_late'. A trip
 * whose window has closed without a start is cancelled by the server's cleanup job.
 */
import type { LocalDate, LocalTime } from '@/services/types';

import { addDays, toInstant } from './time';

/** How long before departure a trip may be started when that is earlier than its day. */
export const START_EARLY_MS = 2 * 3_600_000;
/** How long after departure + flexibility a trip may still be started when that is later than its day. */
export const START_LATE_MS = 3 * 3_600_000;

export interface TripTimes {
  date: LocalDate;
  /** 'HH:mm' (a database 'HH:mm:ss' works too). */
  departureTime: LocalTime;
  flexMinutes: number;
}

export type StartWindowState = 'too_early' | 'open' | 'too_late';

const departureMs = (trip: TripTimes) => toInstant(trip.date, trip.departureTime.slice(0, 5)).getTime();

/** Latest moment the driver may still leave: departure + flexibility (ms since epoch). */
export function leavesByMs(trip: TripTimes): number {
  return departureMs(trip) + trip.flexMinutes * 60_000;
}

/** The start window in ms since epoch: open from `opensAt` (inclusive) until `closesAt` (exclusive). */
export function tripStartWindow(trip: TripTimes): { opensAt: number; closesAt: number } {
  const dayStart = toInstant(trip.date).getTime();
  const dayEnd = toInstant(addDays(trip.date, 1)).getTime();
  return {
    opensAt: Math.min(dayStart, departureMs(trip) - START_EARLY_MS),
    closesAt: Math.max(dayEnd, leavesByMs(trip) + START_LATE_MS),
  };
}

/** Whether a trip can be started at `nowMs`, or why not. */
export function startWindowState(trip: TripTimes, nowMs: number): StartWindowState {
  const { opensAt, closesAt } = tripStartWindow(trip);
  if (nowMs < opensAt) return 'too_early';
  if (nowMs >= closesAt) return 'too_late';
  return 'open';
}
