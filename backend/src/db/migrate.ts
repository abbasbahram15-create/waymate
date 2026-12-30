/**
 * Applies `backend/db/migrations/*.sql` in name order, once each, recording them in
 * `public.axiaway_migrations`. Used for local development, tests and self-hosting; on Supabase the same files
 * can be applied by the Supabase CLI instead (see backend/README.md).
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Db } from './client';

export const MIGRATIONS_DIR = new URL('../../db/migrations/', import.meta.url);

export async function listMigrations(dir: URL = MIGRATIONS_DIR): Promise<{ name: string; sql: string }[]> {
  const names = (await readdir(dir)).filter((n) => /^\d{4}_[a-z0-9_]+\.sql$/.test(n)).sort();
  return Promise.all(names.map(async (name) => ({ name, sql: await readFile(join(dir.pathname, name), 'utf8') })));
}

/** Returns the names it applied. */
export async function migrate(db: Db, dir: URL = MIGRATIONS_DIR): Promise<string[]> {
  await db`create table if not exists public.axiaway_migrations (name text primary key, applied_at timestamptz not null default now())`;
  const done = new Set((await db<{ name: string }[]>`select name from public.axiaway_migrations`).map((r) => r.name));
  const applied: string[] = [];
  for (const m of await listMigrations(dir)) {
    if (done.has(m.name)) continue;
    await db.begin(async (tx) => {
      await tx.unsafe(m.sql);
      await tx`insert into public.axiaway_migrations (name) values (${m.name})`;
    });
    applied.push(m.name);
  }
  return applied;
}
