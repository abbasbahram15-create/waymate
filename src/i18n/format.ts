/**
 * Locale-aware formatting for numbers, distances, durations, times, days, money, phone numbers and
 * plates. Screens never format these by hand: they call `useFormat()`.
 *
 * - Numbers go through `Intl.NumberFormat('en-US')` and are then converted for Arabic-Indic display
 *   (digits → ٠–٩, `.` → `٫`, `,` → `٬`), so the output is identical on Hermes, V8 and JSC.
 * - Digits are Arabic-Indic when the setting is `arab`, or `auto` with Arabic or Kurdish.
 * - Clock times are Baghdad wall-clock time (UTC+3), whatever the device time zone.
 * - Words (units, AM/PM, Today, weekday and month names) are `common:*` translation keys.
 */
import type {
  Currency,
  ISODateTime,
  LanguageCode,
  LocalDate,
  LocalTime,
} from "@/services/types";
import {
  useSettingsStore,
  type DigitsPreference,
} from "@/stores/settings-store";
import { normalizeDigits, toArabicIndicDigits } from "@/utils/digits";
import {
  baghdadParts,
  dayOffset,
  parseLocalTime,
  weekdayOf,
} from "@/utils/time";

import { i18n } from "./index";

/** U+2066 LEFT-TO-RIGHT ISOLATE … U+2069 POP DIRECTIONAL ISOLATE. */
const LRI = "⁦";
/** U+2068 FIRST STRONG ISOLATE: direction follows the first strong character. */
const FSI = "⁨";
const PDI = "⁩";
/**
 * U+00A0 NO-BREAK SPACE. Its bidi class is "common separator", so between two Arabic-Indic digit groups
 * it keeps them one number. With a plain space the groups of "٠٧٧٠ ١٢٣ ٤٥٦٧" would be shown in reverse
 * order, even inside a left-to-right isolate (Arabic-Indic digits pull neutral characters to the right).
 */
const NBSP = "\u00A0";

/** Keeps phone numbers, codes and other left-to-right runs in order inside right-to-left text. */
export function isolateLTR(text: string): string {
  return LRI + text + PDI;
}

/** Isolates a run whose direction should follow its own first letter (e.g. a plate in Latin or Arabic script). */
export function isolateAuto(text: string): string {
  return FSI + text + PDI;
}

const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const MONTH_KEYS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
] as const;

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export interface Formatters {
  /** The language these formatters were built for. */
  language: LanguageCode;
  /** True when digits are shown as ٠–٩. */
  arabicDigits: boolean;
  number(n: number, opts?: Intl.NumberFormatOptions): string;
  /** Metres → "40 m", "250 m", "1.2 km", "15 km". `approximate` rounds up to 100 m steps (privacy). */
  distance(meters: number, opts?: { approximate?: boolean }): string;
  /** Seconds → "8 min", "1 h 5 min" (never below 1 min). */
  duration(seconds: number): string;
  /** An instant as Baghdad clock time: "7:30 AM". */
  clock(at: Date | ISODateTime): string;
  /** A local "HH:mm" trip time: "7:05 PM". */
  tripTime(time: LocalTime): string;
  /** "Today", "Tomorrow", "Yesterday", a weekday this week, or "Tue 15 Dec". */
  dayLabel(date: LocalDate, now?: Date): string;
  /** "Just now", "5 min ago", "3 h ago", "Yesterday", "2 days ago", "in 10 min". */
  relativeTime(iso: ISODateTime, now?: Date): string;
  /** Whole dinars ("3,000 IQD") or dollars with up to 2 decimals. */
  currency(amount: number, currency?: Currency): string;
  /** E.164 → Iraqi national format "0770 123 4567", isolated left-to-right (groups never swap in Arabic). */
  phone(e164: string): string;
  /** A licence plate with localized digits, isolated so it reads correctly in any direction. */
  plate(plate: string): string;
  /** Converts the digits inside a short app-generated text ("2 / 4"). */
  digits(text: string): string;
  /** 0 = Sunday … 6 = Saturday → "Saturday" / "Sat". */
  weekday(weekday: number, opts?: { short?: boolean }): string;
  /** A calendar date as "Tue 15 Dec", without relative words. */
  date(date: LocalDate): string;
  /** A calendar date as month and year only: "December 2026". */
  monthYear(date: LocalDate): string;
  /** km/h → "60 km/h". */
  speed(kmh: number): string;
  /**
   * Joins short facts on one line: "Tomorrow · 7:30 AM". Arabic and Kurdish use "، " (a middle dot next
   * to Arabic-Indic digits reads as a zero). Empty parts are skipped.
   */
  join(parts: readonly (string | null | undefined | false)[]): string;
}

const numberFormats = new Map<string, Intl.NumberFormat>();

function numberFormat(
  opts: Intl.NumberFormatOptions | undefined,
): Intl.NumberFormat {
  const key = opts ? JSON.stringify(opts) : "";
  let nf = numberFormats.get(key);
  if (!nf) {
    nf = new Intl.NumberFormat("en-US", opts);
    numberFormats.set(key, nf);
  }
  return nf;
}

const ARABIC_SEPARATORS: Record<string, string> = {
  ".": "٫",
  ",": "٬",
  "%": "٪",
};

/** "1,234.5" → "١٬٢٣٤٫٥" */
function toArabicNumber(latin: string): string {
  return toArabicIndicDigits(latin).replace(
    /[.,%]/g,
    (ch) => ARABIC_SEPARATORS[ch] ?? ch,
  );
}

export function usesArabicDigits(
  language: LanguageCode,
  digits: DigitsPreference,
): boolean {
  return digits === "arab" || (digits === "auto" && language !== "en");
}

function toDate(at: Date | ISODateTime): Date {
  return at instanceof Date ? at : new Date(at);
}

function monthIndexOf(date: LocalDate): number {
  return Number(date.slice(5, 7)) - 1;
}

function dayOfMonth(date: LocalDate): number {
  return Number(date.slice(8, 10));
}

export function createFormat(
  language: LanguageCode,
  digits: DigitsPreference,
): Formatters {
  const t = i18n.getFixedT(language, "common");
  const arabicDigits = usesArabicDigits(language, digits);

  const number = (n: number, opts?: Intl.NumberFormatOptions): string => {
    if (!Number.isFinite(n)) return "—";
    const latin = numberFormat(opts).format(n);
    return arabicDigits ? toArabicNumber(latin) : latin;
  };

  const convertDigits = (text: string): string => {
    const ascii = normalizeDigits(text);
    return arabicDigits ? toArabicIndicDigits(ascii) : ascii;
  };

  const twelveHour = (h: number, m: number): string => {
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    const time = convertDigits(`${hour12}:${String(m).padStart(2, "0")}`);
    return t("time.clock", {
      time,
      period: h < 12 ? t("time.am") : t("time.pm"),
    });
  };

  const weekday = (index: number, opts?: { short?: boolean }): string => {
    const key = WEEKDAY_KEYS[((Math.trunc(index) % 7) + 7) % 7];
    return opts?.short ? t(`weekdaysShort.${key}`) : t(`weekdays.${key}`);
  };

  const date = (d: LocalDate): string =>
    t("time.date", {
      weekday: weekday(weekdayOf(d), { short: true }),
      day: number(dayOfMonth(d)),
      month: t(`monthsShort.${MONTH_KEYS[monthIndexOf(d)] ?? "jan"}`),
    });

  const dayLabel = (d: LocalDate, now: Date = new Date()): string => {
    const offset = dayOffset(d, now);
    if (offset === 0) return t("time.today");
    if (offset === 1) return t("time.tomorrow");
    if (offset === -1) return t("time.yesterday");
    if (offset >= 2 && offset <= 6) return weekday(weekdayOf(d));
    return date(d);
  };

  const formatters: Formatters = {
    language,
    arabicDigits,
    number,

    distance(meters, opts) {
      const m = Number.isFinite(meters) ? Math.max(0, meters) : 0;
      let rounded: number;
      if (opts?.approximate) rounded = Math.max(100, Math.ceil(m / 100) * 100);
      else if (m < 100) rounded = Math.round(m / 10) * 10;
      else if (m < 1000) rounded = Math.round(m / 50) * 50;
      else rounded = m;

      if (rounded < 1000) return t("units.m", { value: number(rounded) });
      const km = rounded / 1000;
      const value =
        km < 10
          ? number(Math.round(km * 10) / 10, { maximumFractionDigits: 1 })
          : number(Math.round(km));
      return t("units.km", { value });
    },

    duration(seconds) {
      const total = Math.max(
        1,
        Math.round((Number.isFinite(seconds) ? seconds : 0) / 60),
      );
      if (total < 60) return t("units.min", { value: number(total) });
      const h = Math.floor(total / 60);
      const m = total % 60;
      return m === 0
        ? t("units.h", { value: number(h) })
        : t("units.hMin", { h: number(h), m: number(m) });
    },

    clock(at) {
      const { minutes } = baghdadParts(toDate(at));
      return twelveHour(Math.floor(minutes / 60), minutes % 60);
    },

    tripTime(time) {
      const { h, m } = parseLocalTime(normalizeDigits(time));
      return twelveHour(h, m);
    },

    dayLabel,

    relativeTime(iso, now = new Date()) {
      const then = toDate(iso);
      const diff = now.getTime() - then.getTime();
      if (diff < 0) {
        const ahead = -diff;
        // A timestamp a moment ahead is clock skew or a stale `now`, not the future.
        if (ahead < 2 * MINUTE_MS) return t("time.justNow");
        if (ahead < HOUR_MS)
          return t("time.inMinutes", {
            value: number(Math.max(1, Math.ceil(ahead / MINUTE_MS))),
          });
        if (ahead < DAY_MS)
          return t("time.inHours", {
            value: number(Math.round(ahead / HOUR_MS)),
          });
        return dayLabel(baghdadParts(then).date, now);
      }
      if (diff < 45_000) return t("time.justNow");
      if (diff < HOUR_MS)
        return t("time.minutesAgo", {
          value: number(Math.max(1, Math.floor(diff / MINUTE_MS))),
        });
      if (diff < DAY_MS)
        return t("time.hoursAgo", {
          value: number(Math.floor(diff / HOUR_MS)),
        });
      const thenDate = baghdadParts(then).date;
      const days = -dayOffset(thenDate, now);
      if (days <= 1) return t("time.yesterday");
      if (days < 7)
        return t("time.daysAgo", { count: days, value: number(days) });
      return date(thenDate);
    },

    currency(amount, currency = "IQD") {
      const value =
        currency === "IQD"
          ? number(Math.round(amount), { maximumFractionDigits: 0 })
          : number(amount, {
              minimumFractionDigits: 0,
              maximumFractionDigits: 2,
            });
      return currency === "IQD"
        ? t("currency.IQD", { amount: value })
        : t("currency.USD", { amount: value });
    },

    phone(e164) {
      const compact = normalizeDigits(e164).replace(/[\s-]/g, "");
      const iraqiMobile = /^\+964(7\d{9})$/.exec(compact);
      if (iraqiMobile) {
        // Phone numbers keep Latin digits in every language: they match the keypad and the input field.
        const national = `0${iraqiMobile[1]}`;
        const gap = arabicDigits ? NBSP : " ";
        return isolateLTR(
          `${national.slice(0, 4)}${gap}${national.slice(4, 7)}${gap}${national.slice(7)}`,
        );
      }
      return isolateLTR(compact);
    },

    plate(plate) {
      return isolateAuto(convertDigits(plate.trim()));
    },

    digits: convertDigits,
    weekday,
    date,

    monthYear(d) {
      return t("time.monthYear", {
        month: t(`months.${MONTH_KEYS[monthIndexOf(d)] ?? "jan"}`),
        year: number(Number(d.slice(0, 4)), { useGrouping: false }),
      });
    },

    speed(kmh) {
      return t("units.kmh", { value: number(Math.max(0, Math.round(kmh))) });
    },

    join(parts) {
      return parts
        .filter(
          (part): part is string => typeof part === "string" && part.length > 0,
        )
        .join(language === "en" ? " · " : "، ");
    },
  };
  return formatters;
}

const cache = new Map<string, Formatters>();

/** Formatters for a language + digits setting (cached: at most 9 combinations). */
export function getFormat(
  language: LanguageCode,
  digits: DigitsPreference,
): Formatters {
  const key = `${language}:${digits}`;
  let f = cache.get(key);
  if (!f) {
    f = createFormat(language, digits);
    cache.set(key, f);
  }
  return f;
}

/** Formatters for the user's language and digits setting. */
export function useFormat(): Formatters {
  const language = useSettingsStore((s) => s.language) ?? "en";
  const digits = useSettingsStore((s) => s.digits);
  return getFormat(language, digits);
}
