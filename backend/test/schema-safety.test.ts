/**
 * Database lock-down, for every migration (later ones included): only the API server reads and writes `app.*`.
 * On Supabase the client roles (`anon`, `authenticated`) would otherwise reach tables through PostgREST, so every
 * table must have row level security on with no policy, and nothing may be granted to PUBLIC or to those roles.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestBackend, type TestBackend } from './harness';

let api: TestBackend;

beforeAll(async () => {
  api = await createTestBackend();
});
afterAll(async () => {
  await api?.close();
});

describe('database lock-down', () => {
  it('has row level security on every table of the app schema', async () => {
    const tables = await api.db<{ name: string; rls: boolean }[]>`
      select c.relname as name, c.relrowsecurity as rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'app' and c.relkind in ('r', 'p')
      order by 1`;
    expect(tables.length).toBeGreaterThan(25);
    expect(tables.filter((t) => !t.rls).map((t) => t.name)).toEqual([]);
  });

  it('has no row level security policy (no client may read or write anything)', async () => {
    const policies = await api.db<{ name: string }[]>`
      select tablename || '.' || policyname as name from pg_policies where schemaname = 'app'`;
    expect(policies.map((p) => p.name)).toEqual([]);
  });

  it('grants nothing to PUBLIC or to client roles', async () => {
    const schemaUsage = await api.db<{ ok: boolean }[]>`select has_schema_privilege('public', 'app', 'usage') as ok`;
    expect(schemaUsage[0]?.ok).toBe(false);

    const clientRoles = ['anon', 'authenticated'];
    const grants = await api.db<{ item: string; grantee: string }[]>`
      select c.relname as item, coalesce(r.rolname, 'PUBLIC') as grantee
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join lateral aclexplode(c.relacl) a
      left join pg_roles r on r.oid = a.grantee
      where n.nspname = 'app' and (a.grantee = 0 or r.rolname = any(${clientRoles}::text[]))`;
    expect(grants).toEqual([]);

    const functions = await api.db<{ item: string; grantee: string }[]>`
      select p.proname as item, coalesce(r.rolname, 'PUBLIC') as grantee
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      left join pg_roles r on r.oid = a.grantee
      where n.nspname = 'app' and p.prosecdef and (a.grantee = 0 or r.rolname = any(${clientRoles}::text[]))`;
    // A SECURITY DEFINER function anyone may run would bypass all of the above.
    expect(functions).toEqual([]);
  });
});
