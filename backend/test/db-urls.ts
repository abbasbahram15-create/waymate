/** Where the tests find Postgres (with PostGIS). Default: the local development cluster (scripts/dev-db.sh). */
export const ADMIN_URL = process.env.TEST_DATABASE_URL ?? 'postgres://axiaway:axiaway@127.0.0.1:5432/postgres';

/**
 * Databases of one test run: a migrated template and one clone per test file. Names carry the run's start
 * time, so runs at the same time (several developers or agents) never touch each other's databases, and
 * leftovers of crashed runs can be recognised and dropped later.
 */
export interface TestDbNames {
  template: string;
  filePrefix: string;
}

export const TEST_DB_PATTERN = /^axiaway_t[tf]_([0-9a-z]+)_/;

export function testDbNames(startedAtMs: number, random: string): TestDbNames {
  const run = `${startedAtMs.toString(36)}_${random}`;
  return { template: `axiaway_tt_${run}`, filePrefix: `axiaway_tf_${run}_` };
}

/** The same server and credentials, another database. */
export function urlFor(database: string): string {
  const url = new URL(ADMIN_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

declare module 'vitest' {
  export interface ProvidedContext {
    testDb: TestDbNames;
  }
}
