#!/usr/bin/env bash
# Local development database for the Axiaway API: Postgres 16+ with PostGIS, a role "axiaway" (password
# "axiaway" — LOCAL ONLY, never on a server) and the databases axiaway_dev (for `npm run dev`) and postgres
# access for the tests (they create and drop their own databases).
#
# Debian/Ubuntu: sudo apt-get install postgresql-16 postgresql-16-postgis-3
# macOS (Homebrew): brew install postgresql@16 postgis
#
# Run as a user that can administer the local cluster (PSQL_ADMIN overrides the command).
set -euo pipefail
cd "$(dirname "$0")/.."

PSQL_ADMIN="${PSQL_ADMIN:-sudo -u postgres psql}"
$PSQL_ADMIN -v ON_ERROR_STOP=1 -d postgres <<'SQL'
do $$ begin
  if not exists (select from pg_roles where rolname = 'axiaway') then
    create role axiaway login superuser password 'axiaway';
  end if;
end $$;
SQL
if ! $PSQL_ADMIN -d postgres -tAc "select 1 from pg_database where datname = 'axiaway_dev'" | grep -q 1; then
  $PSQL_ADMIN -v ON_ERROR_STOP=1 -d postgres -c "create database axiaway_dev owner axiaway"
fi
DATABASE_URL="postgres://axiaway:axiaway@127.0.0.1:5432/axiaway_dev" npx tsx scripts/migrate.ts
echo "Ready: DATABASE_URL=postgres://axiaway:axiaway@127.0.0.1:5432/axiaway_dev"
