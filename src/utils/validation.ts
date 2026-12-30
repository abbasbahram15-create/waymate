/**
 * Input validation for every service call (SPEC §7.3). The mock backend parses each input with these
 * schemas exactly as the real server will; the UI may reuse them for form validation.
 *
 * - Numbers typed with Arabic-Indic (٠١٢) or Extended Arabic-Indic (۰۱۲) digits are accepted.
 * - Free text is sanitised (NFC, control / bidi-override / invisible characters removed, length capped).
 * - Unknown keys are stripped; failures throw `ServiceError('invalid_input', …, { details: { field } })`.
 */
import { z } from 'zod';

import { REPORT_SUBTYPES } from '@/services/rules/reports';
import { ServiceError } from '@/services/contracts';
import type { LocalDate } from '@/services/types';

import { normalizeDigits, parseIntLoose } from './digits';

// ---------------------------------------------------------------------------
// Phone numbers
// ---------------------------------------------------------------------------

/** Direction marks and isolates that keyboards and copy/paste wrap around numbers. */
const INVISIBLE_IN_NUMBERS = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\u061C\uFEFF]/g;

/**
 * Normalises an Iraqi mobile number to E.164 ("+9647XXXXXXXXX") or returns null.
 * Accepts local ("0770 123 4567"), international ("+964 770…", "00964…", "964…"), "(0)" after the
 * country code, separators (spaces, dashes, dots, brackets) and Arabic-Indic digits.
 */
export function normalizeIraqiPhone(input: string): string | null {
  const cleaned = normalizeDigits(input).replace(INVISIBLE_IN_NUMBERS, '').trim();
  if (!cleaned || !/^\+?[0-9\s().-]+$/.test(cleaned)) return null;
  const plus = cleaned.startsWith('+');
  let digits = cleaned.replace(/[^0-9]/g, '');
  if (plus) {
    if (!digits.startsWith('964')) return null;
    digits = digits.slice(3);
  } else if (digits.startsWith('00964')) {
    digits = digits.slice(5);
  } else if (digits.startsWith('964') && digits.length >= 12) {
    digits = digits.slice(3);
  }
  if (digits.startsWith('0')) digits = digits.slice(1);
  return /^7[3-9][0-9]{8}$/.test(digits) ? `+964${digits}` : null;
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

export interface SanitizeOptions {
  /** Keep line breaks (chat messages, bios). At most one empty line in a row. */
  multiline?: boolean;
}

/** C0/C1 controls except tab and line breaks, which are handled separately. */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
/** Bidi overrides/embeddings/isolates and marks (U+202A–202E, U+2066–2069, LRM/RLM/ALM). */
const BIDI = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g;
/** Invisible characters used to hide content. ZWNJ (U+200C) and ZWJ (U+200D) are kept: Kurdish and emoji need them. */
const INVISIBLE = /[\u200B\u2060-\u2064\uFEFF\u00AD\u180E]/g;
/** Unusual spaces → plain space. */
const SPACES = /[\t\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;

/** Cuts to at most `max` UTF-16 code units without splitting a surrogate pair. */
function capLength(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return text.slice(0, end);
}

/**
 * Trim, NFC, strip control / bidi-override / invisible characters, collapse spaces and cap the length.
 * Single-line by default: line breaks become spaces.
 */
export function sanitizeText(text: string, maxLength: number, opts: SanitizeOptions = {}): string {
  let s = text.normalize('NFC').replace(/\r\n?|[\u2028\u2029\u0085]/g, '\n');
  s = s.replace(CONTROL, '').replace(BIDI, '').replace(INVISIBLE, '').replace(SPACES, ' ');
  if (opts.multiline) {
    s = s
      .split('\n')
      .map((line) => line.replace(/ {2,}/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n');
  } else {
    s = s.replace(/\n+/g, ' ').replace(/ {2,}/g, ' ');
  }
  return capLength(s.trim(), maxLength).trim();
}

// ---------------------------------------------------------------------------
// Schema building blocks
// ---------------------------------------------------------------------------

export const LIMITS = {
  nameMin: 2,
  nameMax: 40,
  note: 140,
  message: 1000,
  label: 120,
  bio: 280,
  review: 500,
  reportDetails: 500,
  searchQuery: 200,
  /** Avatar data URIs (web image picker) are kept small: the demo database must stay under 1 MB. */
  dataUriMax: 300_000,
  uriMax: 2048,
  /** How long the app waits for a document upload (up to 5 MB on a weak network); the server allows twice that. */
  uploadTimeoutMs: 60_000,
} as const;

/** Sanitised required text with a minimum length checked after sanitising. */
const text = (min: number, max: number, opts?: SanitizeOptions) =>
  z
    .string()
    .transform((s) => sanitizeText(s, max, opts))
    .pipe(z.string().min(min).max(max));

/** Sanitised optional text; empty after sanitising → undefined. */
const optionalText = (max: number, opts?: SanitizeOptions) =>
  z
    .string()
    .transform((s) => sanitizeText(s, max, opts) || undefined)
    .optional();

/** Whole number typed as a number or as a string in any digit system. */
const intLoose = (min: number, max: number) =>
  z.preprocess((v) => (typeof v === 'string' ? (parseIntLoose(v) ?? v) : v), z.number().int().min(min).max(max));

const id = z.string().trim().min(1).max(128);

const latLng = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

/** GPS reports -1 (or NaN) when the heading is unknown: drop it instead of failing. */
const heading = z
  .number()
  .min(0)
  .max(360)
  .transform((h) => h % 360)
  .optional()
  .catch(undefined);

const language = z.enum(['en', 'ar', 'ckb']);

function isValidLocalDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

const localDate = z
  .string()
  .transform((s) => normalizeDigits(s).trim())
  .pipe(z.string().refine(isValidLocalDate, 'Invalid date'))
  .transform((s) => s as LocalDate);

const localTime = z
  .string()
  .transform((s) => normalizeDigits(s).trim())
  .pipe(z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Invalid time'));

/**
 * A full ISO-8601 date-time with a zone, as `Date.prototype.toISOString` and the server write them. `Date.parse`
 * alone also takes "1" or "2026", which the database refuses.
 */
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
const isoDateTime = z
  .string()
  .refine((s) => ISO_DATE_TIME.test(s) && !Number.isNaN(Date.parse(s)), 'Invalid timestamp');

const SAFE_URI = /^(https:|file:|content:|ph:|assets-library:|blob:)/i;
const DATA_IMAGE_URI = /^data:image\/(png|jpe?g|webp|gif|heic);base64,[a-z0-9+/=\s]+$/i;

/** Image URIs we can display safely: https, local files, or small base64 images. Never javascript:/http:. */
const imageUri = z
  .string()
  .trim()
  .refine(
    (s) => (DATA_IMAGE_URI.test(s) ? s.length <= LIMITS.dataUriMax : SAFE_URI.test(s) && s.length <= LIMITS.uriMax),
    'Unsupported image URI',
  );

const placeKind = z.enum(['home', 'work', 'saved', 'recent', 'search', 'poi', 'pin', 'current']);

const localizedNames = z.partialRecord(language, text(1, LIMITS.label));

const place = z.object({
  id,
  name: text(1, LIMITS.label),
  nameLocalized: localizedNames.optional(),
  address: optionalText(200),
  location: latLng,
  kind: placeKind.optional(),
  category: optionalText(40),
  city: optionalText(80),
});

const reportType = z.enum(['traffic', 'police', 'accident', 'hazard', 'checkpoint', 'closure']);
const reportSubtype = z.enum([
  'traffic_moderate',
  'traffic_heavy',
  'traffic_standstill',
  'police_visible',
  'police_hidden',
  'accident_minor',
  'accident_major',
  'hazard_object',
  'hazard_pothole',
  'hazard_stopped_vehicle',
  'hazard_flood',
  'hazard_dust',
  'hazard_fog',
  'hazard_construction',
  'checkpoint_normal',
  'checkpoint_slow',
  'checkpoint_closed',
  'closure_full',
  'closure_lane',
]);

const baseKind = z.enum(['home', 'work']);

/** Plate: digits normalised, spaces collapsed, 2+ digits. */
const plate = z
  .string()
  .transform((s) => sanitizeText(normalizeDigits(s), 30))
  .pipe(z.string().min(2).max(30).refine((s) => (s.match(/[0-9]/g) ?? []).length >= 2, 'Plate needs a number'));

const tripEndpoint = z.object({
  label: text(1, LIMITS.label),
  location: latLng,
  baseKind: baseKind.optional(),
});

const weekdays = z
  .array(z.number().int().min(0).max(6))
  .max(14)
  .transform((days) => [...new Set(days)].sort((a, b) => a - b));

const tripFields = {
  date: localDate,
  departureTime: localTime,
  flexMinutes: intLoose(0, 60),
  from: tripEndpoint,
  to: tripEndpoint,
  seatsTotal: intLoose(1, 6),
  note: optionalText(LIMITS.note),
  repeatWeekdays: weekdays.optional(),
};

const priceOffer = z.object({
  amount: intLoose(1, 100_000_000),
  currency: z.enum(['IQD', 'USD']),
  per: z.enum(['seat', 'trip']),
  bookingId: id.optional(),
});

const clientId = z.string().trim().min(1).max(100);

// ---------------------------------------------------------------------------
// Schemas per service input
// ---------------------------------------------------------------------------

export const schemas = {
  id,
  latLng,
  heading,
  language,
  localDate,
  localTime,
  isoDateTime,
  /** Search / listing radius in metres. */
  radiusM: z.number().min(1).max(100_000),
  phone: z.string().transform((s, ctx) => {
    const phone = normalizeIraqiPhone(s);
    if (!phone) {
      ctx.addIssue({ code: 'custom', message: 'Invalid Iraqi mobile number' });
      return z.NEVER;
    }
    return phone;
  }),
  otpChannel: z.enum(['whatsapp', 'sms']),
  /** 6-digit verification code, any digit system, spaces allowed. */
  otpCode: z
    .string()
    .transform((s) => normalizeDigits(s).replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^[0-9]{6}$/, 'Invalid code')),
  displayName: text(LIMITS.nameMin, LIMITS.nameMax),
  /** Short free-text reason (cancel / decline). */
  reason: optionalText(LIMITS.note),
  updateMe: z.object({
    displayName: text(LIMITS.nameMin, LIMITS.nameMax).optional(),
    altNames: z.partialRecord(language, text(LIMITS.nameMin, LIMITS.nameMax)).optional(),
    avatarUrl: imageUri.nullable().optional(),
    languages: z
      .array(language)
      .min(1)
      .max(3)
      .transform((l) => [...new Set(l)])
      .optional(),
    homePlace: place.nullable().optional(),
    workPlace: place.nullable().optional(),
    visibility: z.enum(['visible', 'anonymous', 'ghost']).optional(),
    shareDriverArea: z.boolean().optional(),
  }),
  place,
  reportUser: z.object({
    userId: id,
    reason: z.enum(['harassment', 'unsafe_driving', 'no_show', 'scam', 'inappropriate', 'fake_profile', 'other']),
    details: optionalText(LIMITS.reportDetails, { multiline: true }),
  }),
  newReport: z
    .object({
      type: reportType,
      subtype: reportSubtype.optional(),
      location: latLng,
      heading,
      note: optionalText(LIMITS.note),
    })
    .superRefine((r, ctx) => {
      if (r.subtype && !REPORT_SUBTYPES[r.type].includes(r.subtype)) {
        ctx.addIssue({ code: 'custom', path: ['subtype'], message: 'Subtype does not belong to the report type' });
      }
    }),
  reportVote: z.enum(['still_there', 'not_there']),
  myLocation: z.object({
    location: latLng,
    heading,
    speedKmh: z.number().min(0).max(400).optional().catch(undefined),
  }),
  nearbyDriversQuery: z.object({
    center: latLng,
    radiusM: z.number().min(100).max(100_000),
    date: localDate.optional(),
    timeOfDay: z.enum(['morning', 'afternoon', 'evening', 'any']).optional(),
    minSeats: intLoose(1, 6).optional(),
    verifiedOnly: z.boolean().optional(),
  }),
  bookingRequest: z.object({
    tripId: id,
    seats: intLoose(1, 6),
    pickup: z.object({ label: text(1, LIMITS.label), location: latLng }),
    dropoff: z.object({ label: text(1, LIMITS.label), location: latLng.optional() }).optional(),
    note: optionalText(LIMITS.note),
  }),
  rating: z.object({
    stars: intLoose(1, 5),
    comment: optionalText(LIMITS.review, { multiline: true }),
  }),
  driverProfile: z
    .object({
      vehicle: z.object({
        make: text(1, 40),
        model: text(1, 40),
        color: text(1, 30),
        colorHex: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        year: intLoose(1970, 2100).optional(),
        plate,
        seats: intLoose(1, 6),
        hasAirConditioning: z.boolean(),
      }),
      bases: z
        .array(z.object({ kind: baseKind, exact: latLng, areaName: optionalText(60) }))
        .min(1)
        .max(2),
      bio: optionalText(LIMITS.bio, { multiline: true }),
      preferences: z.object({
        smokingAllowed: z.boolean(),
        luggageOk: z.boolean(),
        note: optionalText(LIMITS.note),
      }),
    })
    .superRefine((p, ctx) => {
      if (new Set(p.bases.map((b) => b.kind)).size !== p.bases.length) {
        ctx.addIssue({ code: 'custom', path: ['bases'], message: 'One base per kind' });
      }
    }),
  verificationDocs: z
    .array(
      z.object({
        kind: z.enum(['driving_license', 'taxi_permit', 'vehicle_registration', 'national_id']),
        uri: z.string().min(1).max(20_000_000),
      }),
    )
    .min(1)
    .max(8),
  newTrip: z.object(tripFields),
  tripPatch: z.object(tripFields).partial(),
  listMessages: z
    .object({
      before: isoDateTime.optional(),
      limit: z.number().int().min(1).max(200).optional(),
    })
    .optional(),
  sendMessage: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('text'), text: text(1, LIMITS.message, { multiline: true }), clientId }),
    z.object({ kind: z.literal('price_offer'), priceOffer, clientId }),
    z.object({
      kind: z.literal('location'),
      location: z.object({ label: optionalText(LIMITS.label), location: latLng }),
      clientId,
    }),
  ]),
  directThreadContext: z.object({ tripId: id.optional(), bookingId: id.optional() }).optional(),
  routeRequest: z.object({
    origin: latLng,
    destination: latLng,
    waypoints: z.array(latLng).max(12).optional(),
    alternatives: z.boolean().optional(),
    heading,
  }),
  searchQuery: text(1, LIMITS.searchQuery),
  searchOptions: z
    .object({
      near: latLng.optional(),
      lang: language.optional(),
      limit: z.number().int().min(1).max(50).optional(),
    })
    .optional(),
};

/** Parses `value` or throws `ServiceError('invalid_input')` naming the first failing field. */
export function parseInput<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    code: issue.code,
    message: issue.message,
  }));
  const field = issues[0]?.path || undefined;
  throw new ServiceError('invalid_input', field ? `Invalid ${field}` : 'Invalid input', { details: { field, issues } });
}
