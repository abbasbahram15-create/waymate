/**
 * Database connection (postgres.js). Values come back in the contract's shapes:
 * - `timestamptz` → ISO string in UTC ("2026-12-10T09:00:00.000Z"), like `ISODateTime`;
 * - `date` → "YYYY-MM-DD" (`LocalDate`), `time` → "HH:mm" (`LocalTime`);
 * - `bigint` (counts, identity ids) → number.
 *
 * Every query names its tables with the schema (`app.users`) and PostGIS lives in schema `extensions`
 * (as on Supabase); the request runner also sets `search_path` per transaction.
 */
import postgres, { type Sql, type TransactionSql } from 'postgres';

export type Db = Sql;
export type Tx = TransactionSql;

/** "2026-12-10 09:00:00.123+00" (Postgres text output in UTC) → "2026-12-10T09:00:00.123Z". */
export function pgTimestampToIso(text: string): string {
  if (text === 'infinity' || text === '-infinity') return text;
  const iso = text.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00');
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? text : new Date(ms).toISOString();
}

export interface DbOptions {
  max?: number;
  prepare?: boolean;
  /** Close idle connections after this many seconds (tests use a short value). */
  idleTimeoutS?: number;
}

export function createDb(url: string, opts: DbOptions = {}): Db {
  return postgres(url, {
    max: opts.max ?? 10,
    prepare: opts.prepare ?? true,
    idle_timeout: opts.idleTimeoutS ?? 60,
    connect_timeout: 10,
    onnotice: () => undefined,
    connection: {
      application_name: 'axiaway-api',
      search_path: 'app,extensions,public',
      TimeZone: 'UTC',
    },
    types: {
      timestamptz: {
        to: 1184,
        from: [1184],
        serialize: (x: string | Date) => (x instanceof Date ? x.toISOString() : x),
        parse: pgTimestampToIso,
      },
      localDate: {
        to: 1082,
        from: [1082],
        serialize: (x: string) => x,
        parse: (x: string) => x,
      },
      localTime: {
        to: 1083,
        from: [1083],
        serialize: (x: string) => x,
        parse: (x: string) => x.slice(0, 5),
      },
      int8: {
        to: 20,
        from: [20],
        serialize: (x: number | bigint | string) => String(x),
        parse: (x: string) => Number(x),
      },
    },
  });
}
