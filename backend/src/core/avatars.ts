/**
 * Profile photos kept by the server (docs/BACKEND_PLAN.md §4).
 *
 * The app sends a JPEG it resized on the phone as a data URI. The server never stores what the client sent:
 * it checks that the bytes really are a JPEG or PNG of a sane size, removes everything that is not needed to draw the picture
 * (EXIF can hold the GPS position of the person's home, text chunks hold names and software), and keeps the
 * result in `app.avatars`. `users.avatar_url` then holds `avatar:<id>`, which people see as
 * `<PUBLIC_URL>/v1/avatars/<id>`. Nothing the client typed ever becomes a URL other phones load.
 *
 * The strippers are allow-lists of structure, not parsers of pictures: they copy whole segments or chunks and
 * never decode pixels, so a hostile image cannot reach a decoder here.
 */
import { ServiceError } from '@/services/contracts';

import type { ServerConfig } from '../config';
import { isUuid } from './ids';
import { sniffUploadType } from './uploads';

/** Largest picture after decoding. Base64 of this is 300000 characters, the app's `LIMITS.dataUriMax`. */
export const AVATAR_MAX_BYTES = 225_000;

export const AVATAR_STORED_PREFIX = 'avatar:';

export type AvatarMime = 'image/jpeg' | 'image/png';

export interface ParsedAvatar {
  mime: AvatarMime;
  /** The picture without metadata, ready to store. */
  bytes: Uint8Array;
}

const DATA_URI = /^data:image\/(jpeg|jpg|png);base64,(.*)$/is;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Is this string shaped like a picture the server could accept (the rest is checked by `parseAvatarDataUri`)? */
export function isAvatarDataUri(value: string): boolean {
  return DATA_URI.test(value);
}

function unsupported(): ServiceError {
  return new ServiceError('invalid_input', 'Unsupported photo', { details: { field: 'avatarUrl', issues: ['unsupported'] } });
}

function tooBig(): ServiceError {
  return new ServiceError('invalid_input', 'Photo too large', { details: { field: 'avatarUrl', issues: ['too_big'] } });
}

/** Decodes strict base64 (padding required, no stray characters). The size is checked before anything is allocated. */
function decodeBase64(text: string): Uint8Array {
  if (text.length % 4 !== 0 || !BASE64.test(text)) throw unsupported();
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  if ((text.length / 4) * 3 - padding > AVATAR_MAX_BYTES) throw tooBig();
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

// --- JPEG ----------------------------------------------------------------------------------------

const JPEG_SOS = 0xda;
const JPEG_EOI = 0xd9;

/** Largest width or height accepted. The app sends at most 512 pixels; this stops a tiny file declaring a huge picture. */
export const AVATAR_MAX_DIMENSION = 2048;

/** Refuses a size of 0 or above the limit: every phone that sees the person would otherwise have to decode it. */
function checkDimensions(width: number, height: number): void {
  if (width < 1 || height < 1 || width > AVATAR_MAX_DIMENSION || height > AVATAR_MAX_DIMENSION) throw unsupported();
}

/** SOF0-SOF15 carry the picture size; 0xC4 (DHT), 0xC8 (JPG) and 0xCC (DAC) sit in the same range but are not frames. */
function isJpegFrameMarker(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

/** APP1-APP13 (EXIF, XMP, ICC, Photoshop, ...), APP15 and comments. Kept in the header: APP0 (JFIF), APP14 (Adobe) and the rest. */
function isDroppedJpegMarker(marker: number): boolean {
  return (marker >= 0xe1 && marker <= 0xed) || marker === 0xef || marker === 0xfe;
}

/** Between two scans there is no reason for any APPn or comment: all of them go (an Adobe or JFIF segment belongs in the header). */
function isDroppedBetweenScans(marker: number): boolean {
  return (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
}

/** Tables and scans that may follow a scan; the next scan's header (SOS) is one of them. */
function isKeptBetweenScans(marker: number): boolean {
  return marker === 0xc4 || marker === 0xdb || marker === 0xdd || marker === JPEG_SOS;
}

/**
 * Where the entropy-coded data that starts at `from` ends: the position of the 0xFF of the next real marker.
 * FF 00 is a stuffed data byte and FF D0-D7 a restart marker, both part of the scan; FF FF is fill before a marker.
 * A file that ends inside the data has no EOI and is refused.
 */
function scanEnd(bytes: Uint8Array, from: number): number {
  let i = from;
  while (i + 1 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const next = bytes[i + 1];
    if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) i += 2;
    else if (next === 0xff) i += 1;
    else return i;
  }
  throw unsupported();
}

/**
 * Copies the JPEG segment by segment, leaving out metadata, and ends it at the first EOI: bytes after it (secondary
 * pictures with their own EXIF, phone trailers) are dropped, and so are APPn/COM segments between progressive
 * scans. Scan data itself is copied unchanged. The size in the frame header must be within `AVATAR_MAX_DIMENSION`.
 */
export function stripJpeg(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw unsupported();
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let pos = 2;
  let scans = 0;
  let sizeKnown = false;
  for (;;) {
    if (pos + 1 >= bytes.length || bytes[pos] !== 0xff) throw unsupported();
    const marker = bytes[pos + 1];
    if (marker === 0xff) {
      pos += 1; // fill byte before a marker
      continue;
    }
    if (marker === JPEG_EOI) {
      if (scans === 0) throw unsupported();
      parts.push(bytes.subarray(pos, pos + 2));
      return concat(parts);
    }
    if (marker === 0x00 || marker === 0xd8) throw unsupported();
    // Only tables and the next scan may follow a scan; anything else is not a picture this server understands.
    if (scans > 0 && !isKeptBetweenScans(marker) && !isDroppedBetweenScans(marker)) throw unsupported();
    if (scans === 0 && (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7))) {
      parts.push(bytes.subarray(pos, pos + 2)); // TEM and RST0-7 carry no length
      pos += 2;
      continue;
    }
    if (pos + 4 > bytes.length) throw unsupported();
    const length = (bytes[pos + 2] << 8) | bytes[pos + 3]; // counts its own two bytes
    const end = pos + 2 + length;
    if (length < 2 || end > bytes.length) throw unsupported();
    if (isJpegFrameMarker(marker)) {
      if (length < 8) throw unsupported();
      checkDimensions((bytes[pos + 7] << 8) | bytes[pos + 8], (bytes[pos + 5] << 8) | bytes[pos + 6]);
      sizeKnown = true;
    }
    const dropped = scans === 0 ? isDroppedJpegMarker(marker) : isDroppedBetweenScans(marker);
    if (!dropped) parts.push(bytes.subarray(pos, end));
    if (marker === JPEG_SOS) {
      if (!sizeKnown) throw unsupported();
      const next = scanEnd(bytes, end);
      parts.push(bytes.subarray(end, next));
      scans += 1;
      pos = next;
    } else {
      pos = end;
    }
  }
}

// --- PNG -----------------------------------------------------------------------------------------

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** Chunks needed to draw the picture and to show its colours right; everything else (text, EXIF, time, ...) goes. */
const PNG_KEPT = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'pHYs']);

const u32At = (bytes: Uint8Array, at: number): number => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;

/** Copies the PNG chunk by chunk, leaving out the ones that are not needed; anything after IEND is dropped. Width and height (IHDR) must be within `AVATAR_MAX_DIMENSION`. */
export function stripPng(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) throw unsupported();
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let pos = 8;
  let first = true;
  for (;;) {
    if (pos + 12 > bytes.length) throw unsupported(); // length + type + CRC at least
    const length = u32At(bytes, pos);
    const end = pos + 12 + length;
    if (length > 0x7fffffff || end > bytes.length) throw unsupported();
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    if (first) {
      if (type !== 'IHDR' || length !== 13) throw unsupported();
      checkDimensions(u32At(bytes, pos + 8), u32At(bytes, pos + 12));
    }
    first = false;
    if (PNG_KEPT.has(type)) parts.push(bytes.subarray(pos, end));
    pos = end;
    if (type === 'IEND') break;
  }
  return concat(parts);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/**
 * A `data:image/jpeg|jpg|png;base64,…` string as clean picture bytes. `invalid_input` with
 * `details { field: 'avatarUrl', issues: ['too_big' | 'unsupported'] }` for everything else: another type, bytes
 * that are not that type, broken structure.
 */
export function parseAvatarDataUri(uri: string): ParsedAvatar {
  const match = DATA_URI.exec(uri.trim());
  if (!match) throw unsupported();
  const declared: AvatarMime = match[1].toLowerCase() === 'png' ? 'image/png' : 'image/jpeg';
  const bytes = decodeBase64(match[2].replace(/[ \t\n\f\r]+/g, ''));
  // The bytes decide, not the label.
  if (sniffUploadType(bytes) !== declared) throw unsupported();
  return { mime: declared, bytes: declared === 'image/png' ? stripPng(bytes) : stripJpeg(bytes) };
}

/** `avatar:<id>` as stored → the URL other phones load; anything else (null, an old value) → none. */
export function avatarPublicUrl(config: Pick<ServerConfig, 'publicUrl'>, stored: string | null | undefined): string | undefined {
  if (!stored?.startsWith(AVATAR_STORED_PREFIX)) return undefined;
  const id = stored.slice(AVATAR_STORED_PREFIX.length);
  return isUuid(id) ? `${config.publicUrl}/v1/avatars/${id.toLowerCase()}` : undefined;
}
