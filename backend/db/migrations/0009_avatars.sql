-- Profile photos kept by the server (docs/BACKEND_PLAN.md §4 ProfileService).
--
-- The app sends a small JPEG; the server checks it, strips its metadata (EXIF can hold the GPS position of the
-- person's home) and keeps the bytes here. `users.avatar_url` then holds `avatar:<id>`, and other people's
-- phones load the photo from `GET /v1/avatars/<id>` (random ids, no sign-in: image tags cannot send tokens).
-- A new photo gets a new row and the old rows of the person are deleted, so cached copies never go stale.
-- Additive only.

create table if not exists app.avatars (
  id uuid primary key,
  user_id uuid not null references app.users(id) on delete cascade,
  mime text not null check (mime in ('image/jpeg', 'image/png')),
  bytes bytea not null check (octet_length(bytes) <= 230000),
  created_at timestamptz not null default now()
);

create index if not exists avatars_user_idx on app.avatars (user_id);

-- Same lock-down as every table (0001_init.sql): only the API server reaches it.
alter table app.avatars enable row level security;

revoke all on app.avatars from public;

do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on app.avatars from %I', r);
    end if;
  end loop;
end $$;
