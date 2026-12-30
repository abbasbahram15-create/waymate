/**
 * Driver verification documents arrive as raw bytes on `POST /v1/upload` (not inside JSON), are kept in the
 * private document store, and are then referred to as `upload:<id>` in `rides.submitVerification`.
 * Only the uploader can use an upload, and only once.
 */
import { ServiceError } from '@/services/contracts';

import type { RequestContext } from './context';
import { newUuid } from './crypto';
import { isUuid } from './ids';
import { RATE_LIMITS, rateLimit } from './rate-limit';

export const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
export const UPLOAD_URI_PREFIX = 'upload:';

export type UploadType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic' | 'application/pdf';

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

/** The real type of the bytes (the declared Content-Type is not trusted), or null. */
export function sniffUploadType(bytes: Uint8Array): UploadType | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && ascii(bytes, 1, 4) === 'PNG') return 'image/png';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp';
  if (ascii(bytes, 0, 5) === '%PDF-') return 'application/pdf';
  if (ascii(bytes, 4, 8) === 'ftyp' && ['heic', 'heix', 'mif1', 'msf1', 'hevc'].includes(ascii(bytes, 8, 12))) {
    return 'image/heic';
  }
  return null;
}

/** Stores one verification document for the signed-in user; returns its `upload:<id>` URI. */
export async function createUpload(ctx: RequestContext, bytes: Uint8Array): Promise<{ uri: string }> {
  const userId = ctx.requireViewer();
  if (bytes.length === 0 || bytes.length > UPLOAD_MAX_BYTES) throw new ServiceError('invalid_input', 'File too large');
  const contentType = sniffUploadType(bytes);
  if (!contentType) throw new ServiceError('invalid_input', 'Unsupported file type');
  await rateLimit(ctx, `upload:${userId}`, RATE_LIMITS.uploads, 'Too many uploads');
  const id = newUuid();
  const path = `verification/${userId}/${id}`;
  await ctx.tx`
    insert into app.uploads (id, user_id, purpose, storage_path, content_type, size_bytes, created_at)
    values (${id}, ${userId}, 'verification', ${path}, ${contentType}, ${bytes.length}, ${ctx.nowIso()}::timestamptz)`;
  // Inside the transaction: if storing fails, the row is rolled back too.
  await ctx.deps.documents.put(path, { bytes, contentType });
  return { uri: `${UPLOAD_URI_PREFIX}${id}` };
}

/**
 * Marks the viewer's unused upload as used and returns its storage path; `invalid_input` for anything else
 * (another user's upload, a used one, an unknown id, or a URI that is not an upload).
 */
export async function claimUpload(ctx: RequestContext, uri: string): Promise<{ id: string; path: string }> {
  const userId = ctx.requireViewer();
  const id = uri.startsWith(UPLOAD_URI_PREFIX) ? uri.slice(UPLOAD_URI_PREFIX.length) : '';
  if (!isUuid(id)) throw new ServiceError('invalid_input', 'Upload the document first');
  const [row] = await ctx.tx<{ storage_path: string }[]>`
    update app.uploads set used_at = ${ctx.nowIso()}::timestamptz
    where id = ${id} and user_id = ${userId} and used_at is null
    returning storage_path`;
  if (!row) throw new ServiceError('invalid_input', 'Upload not found');
  return { id, path: row.storage_path };
}
