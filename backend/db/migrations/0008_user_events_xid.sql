-- Realtime events in commit order. `id` comes from a sequence and is taken at insert, not at commit, so a
-- poll that cursors on `id` can pass an event whose transaction commits later. `xid` is the id of the
-- transaction that wrote the row: a poll only returns rows whose xid is below the oldest transaction still
-- running (pg_snapshot_xmin), ordered by (xid, id), so every row it returns is final and none can appear
-- behind its cursor (backend/src/services/realtime.ts).
-- Existing rows all get the xid of this migration: they keep their order by id and sort before new events.
alter table app.user_events add column xid xid8 not null default pg_current_xact_id();

-- Replaces user_events_user_idx (user_id, id): the poll was its only user, and account deletion's
-- "where user_id = ..." is served by the leading column of the new index.
create index user_events_user_xid_idx on app.user_events (user_id, xid, id);
drop index if exists app.user_events_user_idx;
