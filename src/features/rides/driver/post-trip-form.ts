/** Pure rules for the "Post a trip" form: validation, 15-minute departure options and the two templates. */
import { MAX_BOOKING_DAYS_AHEAD } from "@/config/app";
import type {
  DriverProfile,
  LocalDate,
  LocalTime,
  NewTripInput,
  TripEndpoint,
} from "@/services/types";
import {
  addDays,
  baghdadParts,
  DEFAULT_WORK_WEEKDAYS,
  daysBetween,
  formatLocalTime,
  minutesOfDay,
  roundUpToStep,
  toInstant,
  tomorrowInBaghdad,
  todayInBaghdad,
} from "@/utils/time";

export const TIME_STEP_MIN = 15;
export const FLEX_OPTIONS = [0, 10, 15, 30] as const;
export const NOTE_MAX = 140;

export interface TripForm {
  date: LocalDate;
  departureTime: LocalTime | null;
  flexMinutes: number;
  from: TripEndpoint | null;
  to: TripEndpoint | null;
  seatsTotal: number;
  note: string;
  repeatWeekdays: number[];
}

export type TripFormField = "date" | "time" | "from" | "to" | "seats" | "note";
export type TripFormErrorKey =
  | "driver.postTrip.errors.date"
  | "driver.postTrip.errors.past"
  | "driver.postTrip.errors.time"
  | "driver.postTrip.errors.from"
  | "driver.postTrip.errors.to"
  | "driver.postTrip.errors.sameplace"
  | "driver.postTrip.errors.seats"
  | "driver.postTrip.errors.note";
export type TripFormErrors = Partial<Record<TripFormField, TripFormErrorKey>>;

export function validateTripForm(
  form: TripForm,
  vehicleSeats: number,
  now: Date,
): TripFormErrors {
  const errors: TripFormErrors = {};
  const today = todayInBaghdad(now);
  const ahead = daysBetween(today, form.date);
  if (ahead < 0 || ahead > MAX_BOOKING_DAYS_AHEAD)
    errors.date = "driver.postTrip.errors.date";

  if (!form.departureTime) errors.time = "driver.postTrip.errors.time";
  else if (
    !errors.date &&
    toInstant(form.date, form.departureTime).getTime() <= now.getTime()
  ) {
    errors.time = "driver.postTrip.errors.past";
  }

  if (!form.from) errors.from = "driver.postTrip.errors.from";
  if (!form.to) errors.to = "driver.postTrip.errors.to";
  else if (form.from && sameSpot(form.from, form.to))
    errors.to = "driver.postTrip.errors.sameplace";

  const seats = form.seatsTotal;
  if (
    !Number.isInteger(seats) ||
    seats < 1 ||
    seats > Math.min(6, vehicleSeats)
  )
    errors.seats = "driver.postTrip.errors.seats";
  if (form.note.length > NOTE_MAX) errors.note = "driver.postTrip.errors.note";
  return errors;
}

function sameSpot(a: TripEndpoint, b: TripEndpoint): boolean {
  return (
    Math.abs(a.location.latitude - b.location.latitude) < 0.0005 &&
    Math.abs(a.location.longitude - b.location.longitude) < 0.0005
  );
}

/** Every 15 minutes of the day; for today only the quarter hours after `now` (07:07 → 07:15, 07:15 → 07:30). */
export function departureOptions(date: LocalDate, now: Date): LocalTime[] {
  const parts = baghdadParts(now);
  const first =
    date === parts.date ? roundUpToStep(parts.minutes + 1, TIME_STEP_MIN) : 0;
  const options: LocalTime[] = [];
  for (let minutes = first; minutes < 1440; minutes += TIME_STEP_MIN)
    options.push(formatLocalTime(minutes));
  return options;
}

/** The closest option at or after `time`, so a template time still fits today's list. */
export function nearestOption(
  options: readonly LocalTime[],
  time: LocalTime,
): LocalTime | null {
  const target = minutesOfDay(time);
  return (
    options.find((o) => minutesOfDay(o) >= target) ??
    options[options.length - 1] ??
    null
  );
}

export function emptyTripForm(now: Date, seats: number): TripForm {
  return {
    date: tomorrowInBaghdad(now),
    departureTime: null,
    flexMinutes: 10,
    from: null,
    to: null,
    seatsTotal: seats,
    note: "",
    repeatWeekdays: [],
  };
}

function endpointFor(
  profile: Pick<DriverProfile, "bases">,
  kind: "home" | "work",
): TripEndpoint | null {
  const base = profile.bases.find((b) => b.kind === kind);
  return base
    ? { label: base.areaName, location: base.approxCenter, baseKind: kind }
    : null;
}

type TemplateProfile = Pick<DriverProfile, "bases" | "vehicle">;

function template(
  profile: TemplateProfile,
  now: Date,
  time: LocalTime,
  fromKind: "home" | "work",
): TripForm | null {
  const from = endpointFor(profile, fromKind);
  const to = endpointFor(profile, fromKind === "home" ? "work" : "home");
  if (!from || !to) return null;
  return {
    ...emptyTripForm(now, Math.min(profile.vehicle.seats, 4)),
    departureTime: time,
    from,
    to,
    repeatWeekdays: [...DEFAULT_WORK_WEEKDAYS],
  };
}

/** Tomorrow 07:30, home → work, Sunday to Thursday. Null without both bases. */
export const templates = {
  morningFromHome: (profile: TemplateProfile, now: Date): TripForm | null =>
    template(profile, now, "07:30", "home"),
  eveningFromWork: (profile: TemplateProfile, now: Date): TripForm | null =>
    template(profile, now, "16:30", "work"),
};

/** Backend input for a valid form. */
export function toNewTrip(form: TripForm): NewTripInput | null {
  if (!form.departureTime || !form.from || !form.to) return null;
  const note = form.note.trim();
  return {
    date: form.date,
    departureTime: form.departureTime,
    flexMinutes: form.flexMinutes,
    from: form.from,
    to: form.to,
    seatsTotal: form.seatsTotal,
    note: note || undefined,
    repeatWeekdays:
      form.repeatWeekdays.length > 0 ? [...form.repeatWeekdays] : undefined,
  };
}

export { addDays };
