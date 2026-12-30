-- Account deletion and realtime polling (Task 6).
--
-- 1. Files of a deleted account (driver verification documents) are removed from the private document store
--    after the database transaction commits. The paths are queued here inside the same transaction, so a
--    failed delete is never forgotten: the cleanup job retries `purgeQueuedDocuments`
--    (backend/src/services/account-deletion.ts). Paths only, no user id.
-- 2. Deleting an account removes the location messages the person sent; the index finds them without
--    scanning every message.
-- Additive only.

create table if not exists app.document_deletions (
  storage_path text primary key,
  queued_at timestamptz not null
);

alter table app.document_deletions enable row level security;

create index if not exists messages_location_sender_idx
  on app.messages (sender_id)
  where kind = 'location';
