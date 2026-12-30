/**
 * Random ids and tokens. Uses the platform CSPRNG (expo-crypto) when it is available; ids are not
 * secrets, but session tokens and verification codes must not be guessable.
 */
import { getRandomBytes } from 'expo-crypto';

function randomBytes(count: number): Uint8Array {
  try {
    const bytes = getRandomBytes(count);
    if (bytes && bytes.length === count) return bytes;
  } catch {
    // Fall through: some test and web environments have no native module.
  }
  const out = new Uint8Array(count);
  const webCrypto = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (webCrypto?.getRandomValues) return webCrypto.getRandomValues(out);
  for (let i = 0; i < count; i++) out[i] = Math.floor(Math.random() * 256);
  return out;
}

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
let counter = 0;

/** Unique, sortable-enough id such as "bk_m4x2k9a1q7c3f0": time + counter + randomness. */
export function newId(prefix: string): string {
  counter = (counter + 1) % 1296;
  const time = Date.now().toString(36);
  const seq = counter.toString(36).padStart(2, '0');
  let rand = '';
  for (const b of randomBytes(6)) rand += ALPHABET[b % 36];
  return `${prefix}_${time}${seq}${rand}`;
}

/** Opaque bearer token: "wm_" + 64 hex characters (256 bits). */
export function newToken(): string {
  let hex = '';
  for (const b of randomBytes(32)) hex += b.toString(16).padStart(2, '0');
  return `wm_${hex}`;
}

/** `count` random decimal digits (verification codes). Rejection sampling keeps them uniform. */
export function randomDigits(count: number): string {
  let out = '';
  while (out.length < count) {
    for (const b of randomBytes(count)) {
      if (b < 250 && out.length < count) out += String(b % 10);
    }
  }
  return out;
}
