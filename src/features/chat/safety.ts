/** Safe-chat helpers (SPEC §7.6): card number detection and links shown as plain text. */
import { normalizeDigits } from '@/utils/digits';

/** Passes the Luhn checksum (the check every payment card number satisfies). */
function luhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/** Digits, optionally split by single spaces or dashes ("4111-1111 1111 1111"). */
const DIGIT_RUN = /\d(?:[ -]?\d){12,18}/g;

/** True when the text holds a 13–19 digit number that passes Luhn (any digit script, spaces/dashes allowed). */
export function detectCardNumber(text: string): boolean {
  const normalized = normalizeDigits(text);
  for (const match of normalized.matchAll(DIGIT_RUN)) {
    const digits = match[0].replace(/[ -]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhn(digits)) return true;
  }
  return false;
}

export interface TextPart {
  type: 'text' | 'link';
  value: string;
}

const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"']+/giu;
/** Punctuation that ends a sentence, not the address. */
const TRAILING = /[.,;:!?)\]}»"'،؛؟]+$/u;

/** Splits text into plain text and link parts (links are never opened automatically). */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(LINK)) {
    const start = match.index ?? 0;
    let value = match[0];
    const trimmed = value.replace(TRAILING, '');
    if (trimmed.length < 4) continue;
    value = trimmed;
    if (start > cursor) parts.push({ type: 'text', value: text.slice(cursor, start) });
    parts.push({ type: 'link', value });
    cursor = start + value.length;
  }
  if (cursor < text.length) parts.push({ type: 'text', value: text.slice(cursor) });
  return parts.length ? parts : [{ type: 'text', value: text }];
}

/** The address to open for a link part: only http(s); "www." gets https. Null for anything else. */
export function openableUrl(link: string): string | null {
  const url = /^www\./iu.test(link) ? `https://${link}` : link;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** The host shown in the "open this link?" question. */
export function linkHost(link: string): string {
  const url = openableUrl(link);
  if (!url) return link;
  return new URL(url).host.replace(/^www\./iu, '');
}
