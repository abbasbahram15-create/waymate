/** Phone input helpers for the sign-in screen. The "+964" chip is fixed, so the field holds the national part. */
import { normalizeIraqiPhone } from '@/utils/validation';
import { normalizeDigits } from '@/utils/digits';

/** Longest national number: "07XX XXX XXXX" is 11 digits with the trunk 0, 10 without. */
const MAX_WITH_ZERO = 11;
const MAX_WITHOUT_ZERO = 10;

/**
 * Formats what the user typed or pasted as Iraqi national format, as you type:
 * "٠٧٧٠١٢٣٤٥٦٧" -> "0770 123 4567", "770123" -> "770 123", "+964 770 123 4567" -> "770 123 4567".
 * Arabic-Indic digits, spaces, dashes and a pasted country code are all accepted. Always ASCII digits.
 */
export function formatPhoneInput(raw: string): string {
  const text = normalizeDigits(raw).trim();
  const hadPlus = text.startsWith('+') || text.startsWith('00');
  let digits = text.replace(/[^0-9]/g, '');
  if (hadPlus && digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('964') && (hadPlus || digits.length >= 12)) digits = digits.slice(3);
  // "+964 (0) 770…" keeps a stray trunk zero after the country code.
  const zero = digits.startsWith('0');
  digits = digits.slice(0, zero ? MAX_WITH_ZERO : MAX_WITHOUT_ZERO);
  const first = zero ? 4 : 3;
  const parts = [digits.slice(0, first), digits.slice(first, first + 3), digits.slice(first + 3)];
  return parts.filter(Boolean).join(' ');
}

/** "+9647701234567" for a valid Iraqi mobile number in any common spelling, else null. */
export function toE164(raw: string): string | null {
  return normalizeIraqiPhone(raw);
}

/** The field only holds the national part; this is what the chip + field mean together. */
export function isValidPhoneInput(raw: string): boolean {
  return toE164(raw) !== null;
}
