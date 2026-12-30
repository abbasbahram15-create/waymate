-- Trips: a partial index for the trips that are on the road. The clean-up (backend/src/core/cleanup.ts) looks for
-- started trips nobody ended (`status = 'in_progress' and started_at < …`, oldest first) every 10 minutes, and
-- the table keeps every past trip; only a handful are in progress at any time, so this index stays tiny
-- however long the history grows. Additive only.
create index if not exists trips_in_progress_idx
  on app.trips (started_at)
  where status = 'in_progress';
