/**
 * Server log: one JSON line per entry. Values go through the app's redaction (`src/utils/logger.ts`):
 * phone numbers, tokens and coordinates never reach the log (docs/BACKEND_PLAN.md §12). Request bodies are
 * never logged.
 */
import { redact } from '@/utils/logger';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Logger {
  debug(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
}

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function describe(data: unknown): unknown {
  if (data instanceof Error) return { name: data.name, message: redact(data.message), stack: redact(data.stack ?? '') };
  if (data === undefined) return undefined;
  try {
    return JSON.parse(redact(JSON.stringify(data)));
  } catch {
    return redact(String(data));
  }
}

export function createLogger(opts: { level?: LogLevel; write?: (line: string) => void } = {}): Logger {
  const min = ORDER[opts.level ?? 'info'];
  const write = opts.write ?? ((line: string) => process.stdout.write(`${line}\n`));
  const log = (level: LogLevel) => (message: string, data?: unknown) => {
    if (ORDER[level] < min) return;
    write(JSON.stringify({ t: new Date().toISOString(), level, msg: redact(message), data: describe(data) }));
  };
  return { debug: log('debug'), info: log('info'), warn: log('warn'), error: log('error') };
}

/** Discards everything (tests). */
export const silentLogger: Logger = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };
