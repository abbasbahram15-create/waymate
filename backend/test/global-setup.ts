/**
 * Once per test run: builds a migrated template database. Each test file then clones it (fast) into a
 * database of its own (test/harness.ts), so files run in parallel without seeing each other's data.
 */
import postgres from 'postgres';
import type { TestProject } from 'vitest/node';

import { randomToken } from '../src/core/crypto';
import { createDb } from '../src/db/client';
import { migrate } from '../src/db/migrate';
import { ADMIN_URL, TEST_DB_PATTERN, testDbNames, urlFor } from './db-urls';

const STALE_AFTER_MS = 2 * 3_600_000;

async function admin<T>(fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(ADMIN_URL, { max: 1, onnotice: () => undefined });
  try {
    return await fn(sql);
  } finally {
    await sql.end();
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const startedAt = Date.now();
  const names = testDbNames(startedAt, randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, 'x'));
  await admin(async (sql) => {
    // Leftovers of runs that crashed more than two hours ago.
    const all = await sql<{ datname: string }[]>`select datname from pg_database where datname like 'axiaway_t%'`;
    for (const { datname } of all) {
      const m = TEST_DB_PATTERN.exec(datname);
      if (m && startedAt - Number.parseInt(m[1], 36) > STALE_AFTER_MS) {
        await sql.unsafe(`drop database if exists "${datname}" with (force)`);
      }
    }
    await sql.unsafe(`create database "${names.template}"`);
  });
  const db = createDb(urlFor(names.template), { max: 1 });
  try {
    await migrate(db);
  } finally {
    await db.end();
  }
  project.provide('testDb', names);

  return async () => {
    await admin(async (sql) => {
      const mine = await sql<{ datname: string }[]>`
        select datname from pg_database where datname = ${names.template} or datname like ${`${names.filePrefix}%`}`;
      for (const { datname } of mine) await sql.unsafe(`drop database if exists "${datname}" with (force)`);
    });
  };
}
