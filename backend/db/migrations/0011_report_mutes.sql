-- Report mutes (docs/BACKEND_PLAN.md §4 ProfileService, privacy).
--
-- A block made through the opaque handle of a road report (`reporter:<reportId>`) must not reveal who the
-- reporter is: a normal block would make every other screen answer "not found" for exactly that person, which
-- links the report (an exact place and time) to a known person. So such a block becomes a mute: it hides only
-- that person's road reports from the muter and changes nothing else (profiles, chats, bookings).
-- `via_report_id` is the report the muter pressed "block" on; it is the id of the entry in their blocked list
-- (`reporter:<via_report_id>`) and has no foreign key, so the entry stays even after the report is removed.
-- Additive only.

create table if not exists app.report_mutes (
  user_id uuid not null references app.users(id) on delete cascade,
  muted_id uuid not null references app.users(id) on delete cascade,
  via_report_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, muted_id)
);

-- Account deletion and "who muted this person" cleanups look up by the muted side.
create index if not exists report_mutes_muted_idx on app.report_mutes (muted_id);

-- Same lock-down as every table (0001_init.sql): only the API server reaches it.
alter table app.report_mutes enable row level security;

revoke all on app.report_mutes from public;

do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on app.report_mutes from %I', r);
    end if;
  end loop;
end $$;
