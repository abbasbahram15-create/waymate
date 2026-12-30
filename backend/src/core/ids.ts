/**
 * Ids from clients are untrusted strings. Database ids are uuids: anything else can never match a row, so it
 * is answered as `not_found` before it reaches SQL (where it would be a type error).
 */
import { ServiceError } from './errors';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/** The id lower-cased, or throws `not_found` (default) when it cannot be an id of ours. */
export function requireUuid(value: unknown, what = 'Item', code: 'not_found' | 'invalid_input' = 'not_found'): string {
  if (!isUuid(value)) throw new ServiceError(code, `${what} not found`);
  return value.toLowerCase();
}

/** Prefix of the opaque reporter handle in report views (`reporter:<reportId>`, src/services/mock/views.ts). */
export const REPORTER_HANDLE_PREFIX = 'reporter:';

/** Sorted pair key of a direct thread. */
export function directKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}
