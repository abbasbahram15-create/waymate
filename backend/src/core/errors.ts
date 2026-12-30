/**
 * Errors on the wire. Handlers throw the app's own `ServiceError` (src/services/contracts.ts); the HTTP layer
 * turns it into a status and the body `{ code, message, retryAfterS?, details? }` (docs/BACKEND_PLAN.md §4),
 * and the app's live adapter turns that back into the same `ServiceError`.
 */
import { isServiceError, ServiceError } from '@/services/contracts';
import type { ServiceErrorCode } from '@/services/types';

export { isServiceError, ServiceError };

export const HTTP_STATUS: Record<ServiceErrorCode, number> = {
  invalid_input: 400,
  code_invalid: 400,
  unauthorized: 401,
  forbidden: 403,
  blocked: 403,
  not_found: 404,
  conflict: 409,
  seats_unavailable: 409,
  code_expired: 410,
  rate_limited: 429,
  too_many_attempts: 429,
  network: 503,
  unknown: 500,
};

export interface ErrorBody {
  code: ServiceErrorCode;
  message: string;
  retryAfterS?: number;
  details?: Record<string, unknown>;
}

export function errorBody(e: ServiceError): ErrorBody {
  const body: ErrorBody = { code: e.code, message: e.message || e.code };
  if (e.retryAfterS !== undefined) body.retryAfterS = e.retryAfterS;
  if (e.details !== undefined) body.details = e.details;
  return body;
}

/**
 * A `ServiceError` whose request still commits its writes: a wrong login code must count as an attempt,
 * the 5th wrong code must store the lockout. Throw `keepWrites(new ServiceError(...))`; the runner commits
 * the transaction and then sends the error.
 */
export class KeepWritesError extends Error {
  constructor(readonly error: ServiceError) {
    super(error.message);
    this.name = 'KeepWritesError';
  }
}

export function keepWrites(error: ServiceError): KeepWritesError {
  return new KeepWritesError(error);
}

/** Postgres error codes worth a meaning of their own (anything else is `unknown`). */
export function pgErrorCode(e: unknown): string | undefined {
  if (typeof e === 'object' && e !== null && 'code' in e && typeof (e as { code: unknown }).code === 'string') {
    const code = (e as { code: string }).code;
    return /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
  }
  return undefined;
}

/** Serialization failure or deadlock: the whole request can safely run again. */
export function isRetryableDbError(e: unknown): boolean {
  const code = pgErrorCode(e);
  return code === '40001' || code === '40P01';
}

/** Unique violation: a race the handler did not catch (two requests at once) reads as a conflict. */
export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  if (pgErrorCode(e) !== '23505') return false;
  if (!constraint) return true;
  return (e as { constraint_name?: string }).constraint_name === constraint;
}
