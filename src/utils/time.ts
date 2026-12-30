/**
 * Calendar helpers in Iraq time. CONTRACT FILE (shared by services, stores and screens).
 *
 * Iraq has used UTC+3 all year since 2008 (no daylight saving), so Baghdad wall time = UTC + 3 h.
 * Compute dates with these helpers, never with the device time zone: a phone set to another zone
 * must still see "tomorrow" in Baghdad terms.
 */
import type { LocalDate, LocalTime, TimeOfDay } from '@/services/types';

export const BAGHDAD_OFFSET_MIN = 180;
const OFFSET_MS = BAGHDAD_OFFSET_MIN * 60_000;
const DAY_MS = 86_400_000;

/** Weekday order for pickers: the Iraqi week starts on Saturday (0 = Sunday … 6 = Saturday). */
export const WEEKDAYS_SAT_FIRST = [6, 0, 1, 2, 3, 4, 5] as const;
/** Default working days for repeating trips: Sunday–Thursday. */
export const DEFAULT_WORK_WEEKDAYS = [0, 1, 2, 3, 4] as const;

const pad = (n: number) => String(n).padStart(2, '0');

export interface BaghdadParts {
  date: LocalDate;
  time: LocalTime;
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
  /** Minutes since local midnight. */
  minutes: number;
}

/** Wall-clock parts of an instant in Baghdad. */
export function baghdadParts(instant: Date = new Date()): BaghdadParts {
  const shifted = new Date(instant.getTime() + OFFSET_MS);
  const date = `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
  const h = shifted.getUTCHours();
  const m = shifted.getUTCMinutes();
  return { date, time: `${pad(h)}:${pad(m)}`, weekday: shifted.getUTCDay(), minutes: h * 60 + m };
}

export function todayInBaghdad(now: Date = new Date()): LocalDate {
  return baghdadParts(now).date;
}

export function tomorrowInBaghdad(now: Date = new Date()): LocalDate {
  return addDays(todayInBaghdad(now), 1);
}

function dateToUtcMidnight(date: LocalDate): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDays(date: LocalDate, days: number): LocalDate {
  const t = new Date(dateToUtcMidnight(date) + days * DAY_MS);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Whole days from `a` to `b` (b − a). */
export function daysBetween(a: LocalDate, b: LocalDate): number {
  return Math.round((dateToUtcMidnight(b) - dateToUtcMidnight(a)) / DAY_MS);
}

/** 0 = Sunday … 6 = Saturday */
export function weekdayOf(date: LocalDate): number {
  return new Date(dateToUtcMidnight(date)).getUTCDay();
}

export function parseLocalTime(time: LocalTime): { h: number; m: number } {
  const [h, m] = time.split(':').map(Number);
  return { h, m };
}

export function minutesOfDay(time: LocalTime): number {
  const { h, m } = parseLocalTime(time);
  return h * 60 + m;
}

export function formatLocalTime(minutes: number): LocalTime {
  const wrapped = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(wrapped / 60))}:${pad(wrapped % 60)}`;
}

/** The instant (UTC Date) of a Baghdad wall-clock date + time. */
export function toInstant(date: LocalDate, time: LocalTime = '00:00'): Date {
  return new Date(dateToUtcMidnight(date) + minutesOfDay(time) * 60_000 - OFFSET_MS);
}

/** Days from today (Baghdad) to `date`: 0 = today, 1 = tomorrow, −1 = yesterday. */
export function dayOffset(date: LocalDate, now: Date = new Date()): number {
  return daysBetween(todayInBaghdad(now), date);
}

/** Today plus the next `count − 1` days (Baghdad). */
export function upcomingDates(count: number, now: Date = new Date()): LocalDate[] {
  const today = todayInBaghdad(now);
  return Array.from({ length: count }, (_, i) => addDays(today, i));
}

/** morning 04:00–11:59, afternoon 12:00–16:59, evening 17:00–03:59. */
export function timeOfDayOf(time: LocalTime): Exclude<TimeOfDay, 'any'> {
  const min = minutesOfDay(time);
  if (min >= 4 * 60 && min < 12 * 60) return 'morning';
  if (min >= 12 * 60 && min < 17 * 60) return 'afternoon';
  return 'evening';
}

/** Rounds minutes-of-day up to the next multiple of `step` (e.g. 15-minute pickers). */
export function roundUpToStep(minutes: number, step: number): number {
  return Math.ceil(minutes / step) * step;
}
