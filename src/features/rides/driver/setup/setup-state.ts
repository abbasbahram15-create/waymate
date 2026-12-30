/** Pure state for the 4-step driver setup: car, bases, documents, review. */
import type {
  DriverProfileInput,
  LatLng,
  VerificationDocKind,
} from "@/services/types";
import type { CarColorName } from "@/theme/tokens";
import { carColors } from "@/theme/tokens";
import { normalizeDigits, parseIntLoose } from "@/utils/digits";

export type SetupStep = 0 | 1 | 2 | 3;
export const SETUP_STEP_COUNT = 4;
export const REQUIRED_DOCS: readonly VerificationDocKind[] = [
  "driving_license",
  "taxi_permit",
  "vehicle_registration",
];
export const OPTIONAL_DOCS: readonly VerificationDocKind[] = ["national_id"];
export const MIN_CAR_YEAR = 1995;

export interface SetupState {
  step: SetupStep;
  make: string;
  model: string;
  color: CarColorName | null;
  year: string;
  /** Printed province name, e.g. "بغداد". */
  province: string;
  plateNumber: string;
  seats: number;
  airConditioning: boolean;
  home: LatLng | null;
  work: LatLng | null;
  /** Picked image per document kind (a uri; the demo keeps no images). */
  docs: Partial<Record<VerificationDocKind, string>>;
}

export type SetupError =
  | "make"
  | "model"
  | "color"
  | "year"
  | "province"
  | "plate"
  | "seats"
  | "home"
  | "docs";

export function initialSetup(): SetupState {
  return {
    step: 0,
    make: "",
    model: "",
    color: null,
    year: "",
    province: "",
    plateNumber: "",
    seats: 4,
    airConditioning: true,
    home: null,
    work: null,
    docs: {},
  };
}

/** "بغداد 12345": Arabic-Indic digits normalised, everything but digits dropped from the number. */
export function normalizePlate(province: string, number: string): string {
  const digits = normalizeDigits(number).replace(/[^0-9]/g, "");
  return `${province.trim()} ${digits}`.trim();
}

export function parseYear(text: string): number | null {
  return parseIntLoose(text);
}

/** What is wrong on the car step (empty when valid). `now` decides the newest allowed model year. */
export function carErrors(
  state: SetupState,
  now: Date = new Date(),
): SetupError[] {
  const errors: SetupError[] = [];
  if (state.make.trim().length < 2) errors.push("make");
  if (state.model.trim().length < 1) errors.push("model");
  if (!state.color) errors.push("color");
  const year = parseYear(state.year);
  if (year === null || year < MIN_CAR_YEAR || year > now.getUTCFullYear() + 1)
    errors.push("year");
  if (!state.province) errors.push("province");
  const digits = normalizeDigits(state.plateNumber).replace(/[^0-9]/g, "");
  if (digits.length < 1 || digits.length > 7) errors.push("plate");
  if (!Number.isInteger(state.seats) || state.seats < 1 || state.seats > 6)
    errors.push("seats");
  return errors;
}

export function baseErrors(state: SetupState): SetupError[] {
  return state.home ? [] : ["home"];
}

export function docErrors(state: SetupState): SetupError[] {
  return REQUIRED_DOCS.every((kind) => !!state.docs[kind]) ? [] : ["docs"];
}

export function stepErrors(
  step: SetupStep,
  state: SetupState,
  now: Date = new Date(),
): SetupError[] {
  if (step === 0) return carErrors(state, now);
  if (step === 1) return baseErrors(state);
  if (step === 2) return docErrors(state);
  return [...carErrors(state, now), ...baseErrors(state), ...docErrors(state)];
}

export function isStepValid(
  step: SetupStep,
  state: SetupState,
  now: Date = new Date(),
): boolean {
  return stepErrors(step, state, now).length === 0;
}

/** Moves to the next step only when the current one is valid (the review step is the last). */
export function advance(state: SetupState, now: Date = new Date()): SetupState {
  if (state.step >= 3 || !isStepValid(state.step, state, now)) return state;
  return { ...state, step: (state.step + 1) as SetupStep };
}

export function goBack(state: SetupState): SetupState {
  return state.step === 0
    ? state
    : { ...state, step: (state.step - 1) as SetupStep };
}

/** The input for `upsertDriverProfile`, or null while the car or the home base is incomplete. */
export function toProfileInput(
  state: SetupState,
  now: Date = new Date(),
): DriverProfileInput | null {
  if (carErrors(state, now).length > 0 || !state.home || !state.color)
    return null;
  const year = parseYear(state.year);
  const bases: DriverProfileInput["bases"] = [
    { kind: "home", exact: state.home },
  ];
  if (state.work) bases.push({ kind: "work", exact: state.work });
  return {
    vehicle: {
      make: state.make.trim(),
      model: state.model.trim(),
      color: state.color,
      colorHex: carColors[state.color],
      year: year ?? undefined,
      plate: normalizePlate(state.province, state.plateNumber),
      seats: state.seats,
      hasAirConditioning: state.airConditioning,
    },
    bases,
    preferences: { smokingAllowed: false, luggageOk: true },
  };
}

export function docList(
  state: SetupState,
): { kind: VerificationDocKind; uri: string }[] {
  const kinds = [...REQUIRED_DOCS, ...OPTIONAL_DOCS];
  return kinds.flatMap((kind) => {
    const uri = state.docs[kind];
    return uri ? [{ kind, uri }] : [];
  });
}
