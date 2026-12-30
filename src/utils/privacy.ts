/**
 * Privacy helpers shared by the backend (mock now, real server later) and the UI.
 * See SPEC §7: exact locations, phone numbers and plates never reach other users.
 */
import type { LatLng } from '@/services/types';

import { normalizeDigits, onlyDigits } from './digits';
import { gridCell } from './geo';

/** Centre of the `cellM` grid cell that contains `p`. Points in one cell map to the same centre. */
export function snapToGrid(p: LatLng, cellM: number): LatLng {
  return gridCell(p, cellM).center;
}

const MASK = '•';

/**
 * Masks the plate number except its last two digits (or all but the last one for very short numbers),
 * e.g. "Baghdad 123456" → "Baghdad ••••56". Arabic-Indic digits are normalised first.
 */
export function maskPlate(plate: string): string {
  const normalised = normalizeDigits(plate);
  const digitCount = normalised.replace(/[^0-9]/g, '').length;
  const keep = Math.min(2, Math.max(0, digitCount - 1));
  let toMask = digitCount - keep;
  let out = '';
  for (const ch of normalised) {
    if (toMask > 0 && ch >= '0' && ch <= '9') {
      out += MASK;
      toMask--;
    } else {
      out += ch;
    }
  }
  return out;
}

/** "+9647701234567" → "0770 ••• ••67". Anything else keeps only its last two digits. */
export function maskPhone(phone: string): string {
  const digits = onlyDigits(phone);
  if (digits.length === 13 && digits.startsWith('9647')) {
    const national = `0${digits.slice(3)}`;
    return `${national.slice(0, 4)} ${MASK.repeat(3)} ${MASK.repeat(2)}${national.slice(-2)}`;
  }
  return `${MASK.repeat(3)} ${MASK.repeat(2)}${digits.slice(-2)}`;
}

/** Rounds a distance to `step` metres, never below one step (so "0 m away" never reveals a location). */
export function roundDistance(m: number, step = 100): number {
  return Math.max(step, Math.round(m / step) * step);
}

function nameParts(name: string): string[] {
  return name.trim().split(/\s+/u).filter(Boolean);
}

export function firstName(name: string): string {
  return nameParts(name)[0] ?? '';
}

/** Initial of a family name, skipping the Arabic article "ال" and the Latin "Al-"/"El-" prefix. */
function familyInitial(surname: string): string {
  let rest = surname;
  if (rest.startsWith('ال') && [...rest].length > 3) rest = rest.slice(2);
  rest = rest.replace(/^(al|el)[-\s]/iu, '');
  const first = [...rest][0] ?? '';
  return first.toLocaleUpperCase();
}

/** Public alias without the family name: "Noor Hassan" → "Noor H.", "أحمد العبيدي" → "أحمد ع.". */
export function publicAlias(name: string): string {
  const parts = nameParts(name);
  if (parts.length < 2) return parts[0] ?? '';
  const initial = familyInitial(parts[parts.length - 1]);
  return initial ? `${parts[0]} ${initial}.` : parts[0];
}
