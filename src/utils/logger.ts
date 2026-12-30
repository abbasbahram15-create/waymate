/**
 * The only logger the app uses (never `console.log`). Everything that leaves through it is redacted:
 * phone numbers, tokens and verification codes are removed and coordinates are rounded to 2 decimals
 * (~1 km), so logs never contain personal data or exact locations (SPEC §7.9).
 */
import { normalizeDigits } from './digits';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogSink = (level: LogLevel, message: string, data?: unknown) => void;

const SECRET_KEY = /phone|token|authorization|password|secret|otp|democode|plate|cookie/i;
const COORD_KEY = /^(lat|lng|lon|latitude|longitude)$/i;
const MAX_DEPTH = 6;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Redacts one string. */
function redactString(input: string): string {
  return (
    normalizeDigits(input)
      // JWTs, bearer headers, our session tokens and other long opaque strings.
      .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
      .replace(/(Bearer|Basic)\s+[^\s"']+/gi, '$1 [token]')
      .replace(/wm_[0-9a-f]{8,}/gi, '[token]')
      .replace(/[A-Za-z0-9_-]{32,}/g, '[token]')
      // Coordinates: keep 2 decimals.
      .replace(/(^|[^\d.])(-?\d{1,3}\.\d{3,})(?![\d.])/g, (_m, pre: string, num: string) => `${pre}${round2(Number(num)).toFixed(2)}`)
      // Phone numbers: 9+ digits, optionally with +/00, spaces, dashes or brackets between groups.
      .replace(/(^|[^\d+])((?:\+|00)?\d(?:[\s()-]*\d){8,})/g, (_m, pre: string) => `${pre}[phone]`)
      // Verification codes and other short numeric secrets.
      .replace(/\b\d{5,8}\b/g, '[code]')
  );
}

function redactValue(value: unknown, key: string | undefined, seen: WeakSet<object>, depth: number): unknown {
  if (key !== undefined && SECRET_KEY.test(key) && value !== null && value !== undefined && typeof value !== 'boolean') {
    return '[redacted]';
  }
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'number') return key !== undefined && COORD_KEY.test(key) ? round2(value) : value;
  if (value === null || typeof value !== 'object') {
    return typeof value === 'function' || typeof value === 'symbol' ? `[${typeof value}]` : value;
  }
  if (seen.has(value)) return '[circular]';
  if (depth >= MAX_DEPTH) return '[depth]';
  seen.add(value);
  try {
    if (value instanceof Error) {
      const extra = value as Error & { code?: unknown; retryAfterS?: unknown };
      return {
        name: value.name,
        message: redactString(value.message),
        ...(extra.code !== undefined ? { code: redactValue(extra.code, 'errorCode', seen, depth + 1) } : {}),
        ...(extra.retryAfterS !== undefined ? { retryAfterS: extra.retryAfterS } : {}),
      };
    }
    if (Array.isArray(value)) return value.map((item) => redactValue(item, undefined, seen, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactValue(v, k, seen, depth + 1);
    return out;
  } finally {
    seen.delete(value);
  }
}

/** Returns a copy of `value` that is safe to log. */
export function redact<T>(value: T): T extends string ? string : unknown {
  return redactValue(value, undefined, new WeakSet(), 0) as T extends string ? string : unknown;
}

const consoleSink: LogSink = (level, message, data) => {
  if ((level === 'debug' || level === 'info') && !__DEV__) return;
  const line = `[axiaway] ${message}`;
  const args = data === undefined ? [line] : [line, data];
  if (level === 'debug') console.debug(...args);
  else if (level === 'info') console.info(...args);
  else if (level === 'warn') console.warn(...args);
  else console.error(...args);
};

let sink: LogSink = consoleSink;

/** Replaces the output (tests, crash reporting later). `null` restores the console. */
export function setLogSink(next: LogSink | null): void {
  sink = next ?? consoleSink;
}

function write(level: LogLevel, message: string, data?: unknown): void {
  try {
    sink(level, redactString(message), data === undefined ? undefined : redactValue(data, undefined, new WeakSet(), 0));
  } catch {
    // Logging must never break the app.
  }
}

export const logger = {
  debug: (message: string, data?: unknown) => write('debug', message, data),
  info: (message: string, data?: unknown) => write('info', message, data),
  warn: (message: string, data?: unknown) => write('warn', message, data),
  error: (message: string, data?: unknown) => write('error', message, data),
};
