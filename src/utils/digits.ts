/**
 * Digit helpers. CONTRACT FILE.
 *
 * Iraqi keyboards often type Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩, U+0660–0669) or Extended Arabic-Indic
 * digits (۰۱۲۳۴۵۶۷۸۹, U+06F0–06F9, common on Kurdish/Persian layouts). Every numeric input
 * (phone, verification code, seats, price, plate number) must pass through `normalizeDigits` first.
 */

const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_INDIC_ZERO = 0x06f0;

/** Converts Arabic-Indic and Extended Arabic-Indic digits to ASCII 0–9. Other characters are kept. */
export function normalizeDigits(input: string): string {
  let out = '';
  for (const ch of input) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      out += String(code - ARABIC_INDIC_ZERO);
    } else if (code >= EXTENDED_ARABIC_INDIC_ZERO && code <= EXTENDED_ARABIC_INDIC_ZERO + 9) {
      out += String(code - EXTENDED_ARABIC_INDIC_ZERO);
    } else {
      out += ch;
    }
  }
  return out;
}

/** Keeps only ASCII digits (after normalising Arabic-Indic digits). */
export function onlyDigits(input: string): string {
  return normalizeDigits(input).replace(/[^0-9]/g, '');
}

/** ASCII 0–9 → Arabic-Indic digits (used for Arabic and Kurdish display). */
export function toArabicIndicDigits(input: string): string {
  return input.replace(/[0-9]/g, (d) => String.fromCharCode(ARABIC_INDIC_ZERO + Number(d)));
}

/** Parses a user-typed integer in any of the three digit systems; returns null if there are no digits. */
export function parseIntLoose(input: string): number | null {
  const digits = onlyDigits(input);
  if (!digits) return null;
  const n = Number.parseInt(digits, 10);
  return Number.isFinite(n) ? n : null;
}
